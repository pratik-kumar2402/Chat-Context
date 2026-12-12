import asyncio
import json
import logging
import os
import re
from collections.abc import Awaitable
from dataclasses import dataclass, field
from pathlib import Path
from time import monotonic
from typing import TypeVar

import httpx
from dotenv import load_dotenv
import uvicorn
from langchain_core.documents import Document
from langchain_core.vectorstores import InMemoryVectorStore
from langchain_ollama import OllamaEmbeddings
from starlette.applications import Starlette
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

# Load settings beside this file so startup works from the repository root or model folder.
load_dotenv(dotenv_path=Path(__file__).with_name(".env"))

MODEL_NAME = os.getenv("MODEL_NAME", "qwen3.5:0.8b")
EMBEDDING_MODEL_NAME = os.getenv("EMBEDDING_MODEL_NAME", "qwen3-embedding:0.6b")
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
MODEL_TIMEOUT_SECONDS = int(os.getenv("MODEL_TIMEOUT_SECONDS", "180"))
if MODEL_TIMEOUT_SECONDS <= 0:
    raise ValueError("MODEL_TIMEOUT_SECONDS must be a positive integer.")
USER_SESSION_IDLE_TIMEOUT_SECONDS = int(os.getenv("USER_SESSION_IDLE_TIMEOUT_SECONDS", "3600"))
if USER_SESSION_IDLE_TIMEOUT_SECONDS <= 0:
    raise ValueError("USER_SESSION_IDLE_TIMEOUT_SECONDS must be a positive integer.")
CONVERSATION_IDLE_TIMEOUT_SECONDS = 60 * 60
CHUNK_SIZE = 1200
CHUNK_OVERLAP = 200
MAX_CONVERSATION_TURNS = 5
SESSION_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{43}$")
INSTRUCTIONS_PATH = Path(__file__).with_name("instructions.md")
APP_ENV = os.getenv("APP_ENV", "dev").lower()

logging.basicConfig(
    level=logging.INFO if APP_ENV != "prod" else logging.WARNING,
    format="%(asctime)s %(levelname)s [MODEL] %(message)s",
)
logger = logging.getLogger(__name__)
T = TypeVar("T")

try:
    MODEL_INSTRUCTIONS = INSTRUCTIONS_PATH.read_text(encoding="utf-8").strip()
except OSError:
    MODEL_INSTRUCTIONS = "Answer using only the retrieved context. Say when the context is insufficient."
    logger.warning("Model instructions file could not be loaded: %s", INSTRUCTIONS_PATH)

embeddings = OllamaEmbeddings(model=EMBEDDING_MODEL_NAME, base_url=OLLAMA_BASE_URL)


class ClientDisconnectedError(Exception):
    pass


@dataclass
class UserSession:
    vector_store: InMemoryVectorStore
    conversation_history: list[dict[str, str]] = field(default_factory=list)
    conversation_last_accessed_at: float | None = None
    conversation_expiration_handle: asyncio.TimerHandle | None = None
    last_accessed_at: float = field(default_factory=monotonic)
    conversation_lock: asyncio.Lock = field(default_factory=asyncio.Lock)


user_sessions: dict[str, UserSession] = {}


def get_user_session(session_id: str) -> UserSession:
    if not SESSION_ID_PATTERN.fullmatch(session_id):
        raise ValueError("A valid browser session is required.")

    now = monotonic()
    expired_sessions = [
        stored_session_id
        for stored_session_id, session in user_sessions.items()
        if now - session.last_accessed_at > USER_SESSION_IDLE_TIMEOUT_SECONDS
    ]
    for stored_session_id in expired_sessions:
        expired_session = user_sessions.pop(stored_session_id)
        if expired_session.conversation_expiration_handle is not None:
            expired_session.conversation_expiration_handle.cancel()

    session = user_sessions.get(session_id)
    if session is None:
        session = UserSession(vector_store=InMemoryVectorStore(embeddings))
        user_sessions[session_id] = session
    session.last_accessed_at = now
    return session


def expire_conversation(session: UserSession, last_accessed_at: float) -> None:
    if session.conversation_last_accessed_at != last_accessed_at:
        return
    session.conversation_history.clear()
    session.conversation_last_accessed_at = None
    session.conversation_expiration_handle = None


async def _wait_for_client_disconnect(request: Request) -> None:
    while not await request.is_disconnected():
        await asyncio.sleep(0.1)


async def invoke_ollama(messages: list[dict[str, str]]) -> str:
    async with httpx.AsyncClient(timeout=None) as client:
        async with client.stream(
            "POST",
            f"{OLLAMA_BASE_URL.rstrip('/')}/api/chat",
            json={"model": MODEL_NAME, "messages": messages, "stream": True},
        ) as response:
            response.raise_for_status()
            content_parts: list[str] = []
            async for line in response.aiter_lines():
                if not line:
                    continue
                payload = json.loads(line)
                if not isinstance(payload, dict):
                    raise RuntimeError("Ollama returned an invalid chat response.")
                message = payload.get("message")
                if isinstance(message, dict) and isinstance(message.get("content"), str):
                    content_parts.append(message["content"])
                if payload.get("done") is True:
                    if not content_parts:
                        raise RuntimeError("Ollama returned a chat response without message content.")
                    return "".join(content_parts)

    raise RuntimeError("Ollama ended the chat response before it completed.")


async def run_model_operation(request: Request, operation: Awaitable[T]) -> T:
    operation_task = asyncio.ensure_future(operation)
    disconnect_task = asyncio.create_task(_wait_for_client_disconnect(request))
    try:
        done, _ = await asyncio.wait(
            (operation_task, disconnect_task),
            timeout=MODEL_TIMEOUT_SECONDS,
            return_when=asyncio.FIRST_COMPLETED,
        )
        if operation_task in done or operation_task.done():
            return await operation_task
        if disconnect_task in done:
            await disconnect_task
            logger.info("Model operation cancelled: client disconnected")
            raise ClientDisconnectedError
        raise asyncio.TimeoutError
    finally:
        for task in (operation_task, disconnect_task):
            if not task.done():
                task.cancel()
        done, _ = await asyncio.wait(
            (operation_task, disconnect_task),
            timeout=1,
            return_when=asyncio.ALL_COMPLETED,
        )
        if operation_task not in done:
            logger.warning("Model operation did not stop after cancellation")
        await asyncio.gather(
            *(task for task in (operation_task, disconnect_task) if task.done()),
            return_exceptions=True,
        )


def split_text(text: str) -> list[str]:
    chunks: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + CHUNK_SIZE, len(text))
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end == len(text):
            break
        start = end - CHUNK_OVERLAP
    return chunks


async def health(_: Request) -> JSONResponse:
    logger.info("Health check succeeded")
    return JSONResponse({"status": "ok", "model": MODEL_NAME})


async def ingest(request: Request) -> JSONResponse:
    try:
        try:
            body = await request.json()
        except (json.JSONDecodeError, UnicodeDecodeError):
            logger.warning("Ingestion rejected: request body was not valid JSON")
            return JSONResponse({"error": "Request body must be valid JSON."}, status_code=400)
        if not isinstance(body, dict):
            logger.warning("Ingestion rejected: request body was not an object")
            return JSONResponse({"error": "Request body must be a JSON object."}, status_code=400)

        session_id = body.get("sessionId")
        if not isinstance(session_id, str) or not SESSION_ID_PATTERN.fullmatch(session_id):
            logger.warning("Ingestion rejected: browser session was missing or invalid")
            return JSONResponse({"error": "A valid browser session is required."}, status_code=400)

        content = body.get("content")
        if not isinstance(content, str) or not content.strip():
            logger.warning("Ingestion rejected: content was empty or invalid")
            return JSONResponse({"error": "content must be a non-empty string."}, status_code=400)

        repository = body.get("repositoryFullName", "unknown")
        file_path = body.get("filePath", "unknown")
        chunks = split_text(content)
        documents = [
            Document(page_content=chunk, metadata={"repositoryFullName": repository, "filePath": file_path, "chunkIndex": index})
            for index, chunk in enumerate(chunks)
        ]
        session = get_user_session(session_id)
        await run_model_operation(request, session.vector_store.aadd_documents(documents))
        logger.info("Ingestion succeeded: repository=%s file=%s chunks=%d", repository, file_path, len(documents))
        return JSONResponse({"status": "ingested", "chunks": len(documents), "filePath": file_path})
    except ClientDisconnectedError:
        return JSONResponse({"error": "The client disconnected before ingestion completed."}, status_code=499)
    except asyncio.TimeoutError:
        logger.error("Ingestion failed: embedding timed out")
        return JSONResponse({"error": "The embedding operation exceeded the configured time limit."}, status_code=504)
    except Exception as error:
        logger.exception("Ingestion failed")
        message = str(error) if APP_ENV != "prod" else "The model service could not ingest the file."
        return JSONResponse({"error": message}, status_code=500)


async def chat(request: Request) -> JSONResponse:
    try:
        try:
            body = await request.json()
        except (json.JSONDecodeError, UnicodeDecodeError):
            logger.warning("Chat request rejected: request body was not valid JSON")
            return JSONResponse({"error": "Request body must be valid JSON."}, status_code=400)
        if not isinstance(body, dict):
            logger.warning("Chat request rejected: request body was not an object")
            return JSONResponse({"error": "Request body must be a JSON object."}, status_code=400)

        session_id = body.get("sessionId")
        if not isinstance(session_id, str) or not SESSION_ID_PATTERN.fullmatch(session_id):
            logger.warning("Chat request rejected: browser session was missing or invalid")
            return JSONResponse({"error": "A valid browser session is required."}, status_code=400)

        query = body.get("query")
        if not isinstance(query, str) or not query.strip():
            logger.warning("Chat request rejected: query was empty or invalid")
            return JSONResponse({"error": "query must be a non-empty string."}, status_code=400)

        session = get_user_session(session_id)
        async with session.conversation_lock:
            now = monotonic()
            if (
                session.conversation_last_accessed_at is not None
                and now - session.conversation_last_accessed_at >= CONVERSATION_IDLE_TIMEOUT_SECONDS
            ):
                session.conversation_history.clear()
                session.conversation_last_accessed_at = None
                if session.conversation_expiration_handle is not None:
                    session.conversation_expiration_handle.cancel()
                    session.conversation_expiration_handle = None

            documents = await run_model_operation(request, session.vector_store.asimilarity_search(query, k=4))
            context = "\n\n".join(document.page_content for document in documents)
            messages = [
                {"role": "system", "content": MODEL_INSTRUCTIONS + "\n\nRetrieved context:\n" + (context or "No context has been retrieved yet.")},
                *session.conversation_history,
                {"role": "user", "content": query},
            ]
            assistant_message = await run_model_operation(request, invoke_ollama(messages))
            if not isinstance(assistant_message, str):
                assistant_message = json.dumps(assistant_message, ensure_ascii=False)
            session.conversation_history.extend([
                {"role": "user", "content": query},
                {"role": "assistant", "content": assistant_message},
            ])
            max_history_messages = MAX_CONVERSATION_TURNS * 2
            del session.conversation_history[:-max_history_messages]
            if session.conversation_expiration_handle is not None:
                session.conversation_expiration_handle.cancel()
            session.conversation_last_accessed_at = monotonic()
            session.conversation_expiration_handle = asyncio.get_running_loop().call_later(
                CONVERSATION_IDLE_TIMEOUT_SECONDS,
                expire_conversation,
                session,
                session.conversation_last_accessed_at,
            )
        logger.info("Chat request succeeded: sources=%d", len(documents))
        return JSONResponse({"answer": assistant_message, "sources": [document.metadata for document in documents]})
    except ClientDisconnectedError:
        return JSONResponse({"error": "The client disconnected before the response was generated."}, status_code=499)
    except asyncio.TimeoutError:
        logger.error("Chat request failed: model timed out")
        return JSONResponse(
            {"error": f"The local model exceeded the {MODEL_TIMEOUT_SECONDS}-second processing limit."},
            status_code=504,
        )
    except Exception as error:
        logger.exception("Chat request failed")
        message = str(error) if APP_ENV != "prod" else "The model service could not complete the chat request."
        return JSONResponse({"error": message}, status_code=500)


app = Starlette(routes=[
    Route("/health", health, methods=["GET"]),
    Route("/ingest", ingest, methods=["POST"]),
    Route("/chat", chat, methods=["POST"]),
])
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("UI_ORIGIN", "http://localhost:5173")],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)

if __name__ == "__main__":
    uvicorn.run(app, host=os.getenv("MODEL_HOST", "127.0.0.1"), port=int(os.getenv("MODEL_PORT", "8000")))
