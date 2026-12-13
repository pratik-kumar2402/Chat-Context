# Local Model Service

The `model` service provides Context Chat's retrieval and answer-generation API. It:

- receives text from the MCP service;
- splits text into overlapping chunks;
- embeds chunks with Ollama;
- stores each browser session's vector index in memory;
- retrieves relevant chunks for a question;
- sends the retrieved context, recent conversation history, and the question to Ollama;
- returns an answer plus source metadata.

The service is an internal API for the MCP service. It does not authenticate callers and should not be exposed directly to the public internet.

## Architecture

```text
MCP service
  -> POST /ingest -> embed text -> session vector store
  -> POST /chat   -> retrieve chunks -> Ollama chat -> answer + sources
                                  |
                                  -> Ollama embedding and chat APIs
```

The model service owns the vector stores and conversation history. The MCP service owns OAuth state and tokens. These state stores are independent and both are process-local.

The service uses:

- Starlette for HTTP routes;
- Uvicorn as the ASGI server;
- LangChain's `InMemoryVectorStore` for retrieval;
- `langchain-ollama` for embeddings;
- `httpx` for streaming Ollama chat responses;
- `python-dotenv` for `model/.env`.

## Requirements

- Python 3.10 or newer
- pip
- A running Ollama server
- The configured embedding model and chat model installed in Ollama

The Dockerfile uses Python 3.10. The local setup should use the same major/minor version where possible.

The default models are:

```text
Chat: qwen3.5:0.8b
Embedding: qwen3-embedding:0.6b
```

The model service does not download Ollama models. Install them in the Ollama instance first.

## Configuration

Create the environment file:

```powershell
cd model
Copy-Item .env.example .env
```

The application loads `model/.env` relative to `app.py`, so it can be started from the repository root or the `model` directory.

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_ENV` | `dev` | Use `dev` for routine logs or `prod` for warnings and errors only. |
| `MODEL_NAME` | `qwen3.5:0.8b` | Ollama chat model. |
| `EMBEDDING_MODEL_NAME` | `qwen3-embedding:0.6b` | Ollama embedding model. |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama API base URL. |
| `MODEL_TIMEOUT_SECONDS` | `180` | Positive timeout applied separately to embedding, retrieval, and generation operations. |
| `USER_SESSION_IDLE_TIMEOUT_SECONDS` | `3600` | Positive inactivity period before an unused session is removed. |
| `MAX_INGEST_CHARS` | `100000` | Maximum text characters accepted by one ingestion request. |
| `MAX_QUERY_CHARS` | `4000` | Maximum characters accepted in one chat query. |
| `MAX_CONTEXT_CHARS` | `12000` | Maximum retrieved-context characters sent to Ollama. |
| `MAX_RESPONSE_CHARS` | `4096` | Maximum streamed response characters accepted from Ollama. |
| `MAX_RESPONSE_TOKENS` | `512` | Ollama output-token limit. |
| `OLLAMA_CONTEXT_WINDOW` | `4096` | Ollama context-window size. |
| `MAX_CONCURRENT_OPERATIONS` | `1` | Maximum model operations allowed concurrently. |
| `CAPACITY_WAIT_SECONDS` | `1` | Capacity queue wait before a request receives `429`. |
| `MODEL_HOST` | `127.0.0.1` | Uvicorn bind host. |
| `MODEL_PORT` | `8000` | Uvicorn port. |
| `UI_ORIGIN` | `http://localhost:5173` | CORS origin for browser callers. |

The guardrail settings must be positive integers or positive numbers as shown above. Invalid values fail during startup.

The model service also has a fixed one-hour conversation-history idle timeout. `USER_SESSION_IDLE_TIMEOUT_SECONDS` controls removal of the complete session, including its vector store.

## Run locally

Start Ollama and install the configured models:

```powershell
ollama serve
```

In another terminal:

```powershell
ollama pull qwen3.5:0.8b
ollama pull qwen3-embedding:0.6b
```

Create and activate the Python environment:

```powershell
cd model
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
python app.py
```

The local API defaults to:

```text
http://localhost:8000
```

It binds to `127.0.0.1`, so it is reachable only from the local machine by default.

Check readiness:

```powershell
Invoke-RestMethod http://localhost:8000/health
```

Expected response:

```json
{
  "status": "ok",
  "model": "qwen3.5:0.8b",
  "guardrails": {
    "maxIngestChars": 100000,
    "maxQueryChars": 4000,
    "maxContextChars": 12000,
    "maxResponseChars": 4096,
    "maxResponseTokens": 512,
    "maxConcurrentOperations": 1
  }
}
```

## Run with Docker Compose

From the repository root:

```powershell
Copy-Item model\.env.example model\.env
docker compose up --build
```

Compose:

- runs the model container on port 8000;
- injects `model/.env`;
- overrides `MODEL_HOST` with `0.0.0.0` so the MCP container can reach it;
- overrides `OLLAMA_BASE_URL` with `http://ollama:11434`;
- starts Ollama and uses `start.sh` to pull the default chat and embedding models.

The model container uses `python:3.10-slim` and installs `requirements.txt`.

If `MODEL_TIMEOUT_SECONDS` changes, keep it aligned with `mcp/.env`. The UI's browser-side request deadline adds a 60-second response buffer.

## API

The service exposes three routes:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Confirm the service is running and report the configured chat model. |
| `POST` | `/ingest` | Chunk, embed, and index text in a browser session. |
| `POST` | `/chat` | Retrieve relevant context and generate an answer. |

### `GET /health`

No request body.

```json
{
  "status": "ok",
  "model": "qwen3.5:0.8b"
}
```

### `POST /ingest`

The MCP service sends the browser session ID, source metadata, and text:

```json
{
  "sessionId": "a-43-character-base64url-session-id",
  "repositoryFullName": "owner/repository",
  "filePath": "docs/example.md",
  "sourceType": "github",
  "sourceUrl": "https://github.com/owner/repository/blob/HEAD/docs/example.md",
  "content": "Text to index"
}
```

Requirements:

- `sessionId` must be a 43-character base64url-compatible string;
- `content` must be a non-empty string;
- `repositoryFullName` and `filePath` are optional metadata; they default to `"unknown"`.
- `sourceType` is optional and identifies the provider (`github`, `google-drive`, or `local`);
- `sourceUrl` is optional and is returned with citations when it is available.

The service splits text into 1200-character chunks with a 200-character overlap. It creates one LangChain `Document` per chunk and stores metadata:

```json
{
  "repositoryFullName": "owner/repository",
  "filePath": "docs/example.md",
  "sourceType": "github",
  "sourceUrl": "https://github.com/owner/repository/blob/HEAD/docs/example.md",
  "chunkIndex": 0
}
```

Success response:

```json
{
  "status": "ingested",
  "chunks": 1,
  "filePath": "docs/example.md"
}
```

For local files, the MCP service passes the file name as `filePath`, `"Local files"` as `repositoryFullName`, and `sourceType` as `"local"`. For Google Drive, it passes `"Google Drive"`, the file name, `sourceType` as `"google-drive"`, and the file's Drive link when available.

### `POST /chat`

Request:

```json
{
  "sessionId": "a-43-character-base64url-session-id",
  "query": "What does the selected context say?"
}
```

Requirements:

- `sessionId` must be a valid 43-character session ID;
- `query` must be a non-empty string.

The service:

1. obtains the session's vector store;
2. retrieves the four most relevant chunks;
3. combines the chunk text as context;
4. adds up to the latest five user/assistant conversation turns;
5. sends the system instructions, context, history, and query to Ollama;
6. returns the answer and source metadata.

Success response:

```json
{
  "answer": "The answer...",
  "sources": [
    {
      "repositoryFullName": "owner/repository",
      "filePath": "docs/example.md",
      "sourceType": "github",
      "sourceUrl": "https://github.com/owner/repository/blob/HEAD/docs/example.md",
      "chunkIndex": 0
    }
  ]
}
```

The `sources` array contains document metadata only, not the retrieved text. The UI uses `sourceType`, `sourceUrl`, `filePath`, and `chunkIndex` to render verifiable citations.

## Session lifecycle

Each valid session ID maps to:

- one `InMemoryVectorStore`;
- one conversation-history list;
- one conversation idle-expiration timer;
- one session last-access timestamp.

The vector store and conversation history are not persisted. They are lost on model-service restart.

`USER_SESSION_IDLE_TIMEOUT_SECONDS` defaults to 3600 seconds. On a later session access, the service removes all sessions whose last-access time exceeds that period. This cleanup is lazy: it runs when `get_user_session()` is called, not on a separate timer.

Conversation history has a fixed one-hour idle timeout:

- a chat request clears history if it has been idle for at least one hour;
- a successful chat request schedules a one-hour expiration timer;
- a later chat request cancels and replaces the timer;
- the timer clears history and removes its own handle.

The service keeps at most five user/assistant turns, or ten messages. The system prompt and retrieved context are not included in this history.

The model service and MCP service use the same browser session ID, but maintain separate state. The MCP service creates the session cookie; the model service receives the ID from MCP.

## Retrieval and generation

Ingestion:

- chunk size: 1200 characters;
- overlap: 200 characters;
- chunking is character-based, not token-based;
- embedding is performed by `OllamaEmbeddings`;
- documents are added to the session's in-memory vector store.

Chat:

- retrieves `k=4` documents with similarity search;
- joins retrieved text with two newline characters;
- uses `"No context has been retrieved yet."` if no context is available;
- loads `instructions.md` once at startup;
- sends retrieved documents as untrusted context in the system message;
- streams the Ollama chat response and joins its content parts.

The service applies enforceable guardrails:

- ingestion text is limited to `MAX_INGEST_CHARS`;
- queries are limited to `MAX_QUERY_CHARS`;
- retrieved context is capped at `MAX_CONTEXT_CHARS` and marked as truncated;
- Ollama receives bounded context-window and output-token settings;
- streamed responses are capped at `MAX_RESPONSE_CHARS`;
- concurrent model operations are limited by `MAX_CONCURRENT_OPERATIONS`;
- requests that cannot obtain capacity within `CAPACITY_WAIT_SECONDS` receive `429`.

`instructions.md` contains response rules and guard-rails. It is loaded from the model directory at startup. If it cannot be read, the service logs a warning and uses a fallback instruction.

Keep `instructions.md` focused on response behavior. Do not place source documents or secrets in it.

## Timeouts, cancellation, and errors

`run_model_operation()` runs each embedding, retrieval, or generation operation as a task and also watches for client disconnects.

- the operation timeout is `MODEL_TIMEOUT_SECONDS`;
- a disconnected client cancels the operation task;
- a timed-out operation cancels its task;
- the service waits up to one second for cancellation to finish;
- it logs a warning if the operation does not stop after cancellation.

The API returns:

| Status | Meaning |
| --- | --- |
| `400` | Invalid JSON, non-object JSON, missing/invalid session ID, or empty content/query. |
| `413` | Ingestion text or chat query exceeds a configured character limit. |
| `429` | The local model is busy and could not obtain operation capacity. |
| `499` | The client disconnected before ingestion or generation completed. |
| `500` | Unexpected ingestion or chat failure. |
| `504` | Embedding, retrieval, or generation exceeded `MODEL_TIMEOUT_SECONDS`. |

In `APP_ENV=prod`, unexpected 500 responses use generic messages. In development, the response includes the exception message. The service logs tracebacks for unexpected failures.

## CORS and deployment

CORS allows the exact origin in `UI_ORIGIN`, defaults to `http://localhost:5173`, and permits `GET`, `POST`, and `OPTIONS`.

The model API has no authentication. For local use, keep `MODEL_HOST=127.0.0.1`. For Docker Compose, the service binds to `0.0.0.0` inside the container, but only the Compose network should be able to reach it.

Before production deployment:

- set `UI_ORIGIN` to the exact UI origin;
- restrict network access to MCP/model traffic;
- do not publish port 8000 publicly;
- use a shared or session-routed vector store for multiple model instances;
- keep `MODEL_TIMEOUT_SECONDS` aligned with the MCP service;
- ensure Ollama is reachable at `OLLAMA_BASE_URL`;
- use persistent or managed storage if vector state must survive restart.

The current implementation is process-local and is not suitable for horizontally scaled instances without external session/vector storage.

## Source map

```text
app.py
  configuration and Ollama embedding setup
  session and conversation lifecycle
  Ollama streaming chat
  operation timeout/disconnect cancellation
  chunking
  /health, /ingest, and /chat handlers

instructions.md
  system prompt response rules and guard-rails

requirements.txt
  Python runtime dependencies

Dockerfile
  Python 3.10 container setup

.env.example
  local and Compose-oriented configuration examples
```

## Troubleshooting

- **The service fails on startup**: confirm `MODEL_TIMEOUT_SECONDS` and `USER_SESSION_IDLE_TIMEOUT_SECONDS` are positive integers.
- **Ollama connection fails**: confirm `OLLAMA_BASE_URL`, that Ollama is running, and that both configured models are installed.
- **A request returns 400**: verify valid JSON, a 43-character session ID, and non-empty `content` or `query`.
- **A request returns 413**: reduce the selected file/query size or raise the corresponding configured limit only if the hardware can support it.
- **A request returns 429**: wait briefly before retrying; lower `MAX_CONCURRENT_OPERATIONS` or use a smaller model for constrained hardware.
- **A request returns 504**: increase `MODEL_TIMEOUT_SECONDS` only if the model can complete within the available resources, and align the MCP timeout.
- **A request returns 499**: the caller disconnected or canceled before completion.
- **The answer says context is insufficient**: ingest text for the same session before chatting.
- **Context or history disappeared**: the model process restarted or the session exceeded its inactivity timeout.
- **A second model instance has different context**: vector stores are process-local; route sessions consistently or use shared storage.
