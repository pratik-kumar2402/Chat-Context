# Future project ideas

These ideas are recorded for later consideration. They were suggested because they build naturally on the existing local-first knowledge workspace and would make it more useful without changing its core purpose.

## Multi-source context library

Allow users to retrieve several GitHub, Google Drive, and local files, then view and remove indexed sources from a context-library panel.

**Why suggested:** The current flow retrieves one file at a time. A context library would make the app feel like a persistent knowledge workspace and would let users combine documents from different providers.

## Conversation export — implemented

The chat interface exports conversations to Markdown, PDF, DOCX, or JSON.

**Why suggested:** The project already has browser-based Markdown-to-PDF and Markdown-to-DOCX conversion components, so this feature could reuse existing functionality and provide a convenient way to save answers.

**Status:** Implemented in the chat header. Exports include message text, timestamps, and source citations.

## Search within indexed context

Add a search mode that returns relevant excerpts and source metadata without asking the model to generate a full answer.

**Why suggested:** The model service already performs similarity search. Exposing that capability would help users verify the evidence behind an answer and find exact passages quickly.

## Named workspaces

Add named workspaces such as “Project documentation,” “Interview preparation,” or “Course notes,” with separate indexed files and chat history.

**Why suggested:** A named workspace would organize multiple sessions and make the app more useful for long-running projects. This would require persistent storage because current session state is process-local.

## Prompt presets — implemented

The chat interface now provides reusable prompt templates for summarizing, explaining for a beginner, creating a study guide, finding risks and assumptions, generating interview questions, and comparing documents.

**Why suggested:** Presets would reduce repetitive typing and help users get more useful answers from the same context with only a small UI change.

**Status:** Implemented in the chat interface. Selecting a preset fills the input so the user can review or edit it before sending.

## Context quality controls

Let users configure the number of retrieved chunks, relevance threshold, chunk size, conversation-history use, model, and generation temperature.

**Why suggested:** Retrieval and generation quality varies by document type and task. Configurable controls would give advanced users a way to tune answers while keeping sensible defaults for everyone else.

## Ask about selected text

Allow users to select text in a converted document or source excerpt and ask the model to explain, summarize, rewrite, or find related context.

**Why suggested:** It would connect the existing document-conversion workspace with the chat workspace and create a faster, more focused interaction than copying text into the chat box.

## Google Drive folder browsing

Browse folders, select multiple files, and recursively index supported Google Drive files.

**Why suggested:** Current Google Drive support is limited to individual files. Folder browsing would make the integration practical for larger document collections while preserving read-only access.

## GitHub repository ingestion

Index an entire repository with file-type and directory filters, exclusions for generated or dependency folders, limits, and progress reporting.

**Why suggested:** Selecting one GitHub file at a time is slow for repository-wide questions. Repository ingestion would make the GitHub integration significantly more powerful, but it should include limits and clear progress feedback.

## Persistent storage

Use a database and persistent vector store for chat history, indexed context, OAuth tokens, and named workspaces, with support for horizontally scaled deployments.

**Why suggested:** The current MCP and model state is process-local and disappears after restart. Persistent storage would enable reliable sessions, user accounts, and multi-instance deployments.

## Model guardrails — implemented

The model service now applies limits for ingestion text, queries, retrieved context, streamed responses, Ollama context/output, and concurrent operations. Requests that exceed size limits receive clear errors, while overloaded local hardware receives a retryable `429` response.

**Why suggested:** Prompt instructions alone cannot prevent oversized requests or hardware overload. Enforceable limits keep small local models predictable and protect laptops with limited memory or CPU.

**Status:** Implemented in the model service with configurable environment settings.

## Thank you

Thank you for the project idea and for choosing source citations, prompt presets, conversation export, and model guardrails as implemented features. These additions make answers easier to verify, common tasks faster to start, and local-model use safer on limited hardware.
