# Context Chat

Context Chat is a local-first knowledge workspace that retrieves text from GitHub, Google Drive, or browser-selected local files, indexes it in a session-scoped vector store, and answers questions with a local Ollama model.

The repository contains four runtime components:

| Component | Purpose | Local URL |
| --- | --- | --- |
| `ui` | React/Vite browser application and browser-only document converters | `http://localhost:5173` |
| `mcp` | Streamable HTTP MCP server, OAuth endpoints, and provider integrations | `http://localhost:3000/mcp` |
| `model` | Session-scoped retrieval, ingestion, conversation, and Ollama chat API | `http://localhost:8000` |
| `ollama` | Local embedding and chat inference server | `http://localhost:11434` |

The UI and MCP are application services. The model service is an internal API used by MCP. Ollama supplies embeddings and generation.

## How it works

```text
Browser UI
  -> provider OAuth HTTP endpoints on MCP
  -> MCP Streamable HTTP tools
       -> GitHub REST / Google Drive REST
       -> model service
            -> session vector store
            -> Ollama embeddings and chat
```

1. The UI starts GitHub or Google OAuth through MCP HTTP endpoints.
2. MCP stores provider OAuth state and tokens in server memory, keyed to the browser's `context_chat_session` HttpOnly cookie.
3. The UI retrieves repositories/files through MCP tools.
4. Selected text is sent to the model service with the same browser session ID.
5. The model service chunks, embeds, and stores text in a session-scoped in-memory vector store.
6. A chat query retrieves the four most relevant chunks and sends them with recent conversation history to Ollama.
7. The UI renders the answer as Markdown.

Local files take a browser-only path: the UI reads `.md` or `.txt` files and sends their contents to `ingest_local_file_context`. The files are not uploaded to GitHub or Google Drive.

The MCP OAuth state/tokens and model vector stores/conversation history are separate process-local stores. Restarting either service clears its corresponding state.

## Repository structure

```text
.
├── ui/                 React UI, MCP clients, OAuth callbacks, converters
├── mcp/                TypeScript MCP server and provider integrations
├── model/              Python retrieval/chat API and response instructions
├── docker-compose.yml  Local multi-service stack
├── start.sh            Ollama startup and model-pull script
├── LICENSE
└── README.md
```

Service-specific setup and internals are documented in:

- [UI README](ui/README.md)
- [MCP README](mcp/README.md)
- [Model README](model/README.md)

## Naming conventions

The project uses these conventions for new code:

- directories and non-component TypeScript modules use kebab-case (`github-mcp-server.ts`, `mcp-config.ts`);
- React component folders and component files use PascalCase (`ControlPanel/ControlPanel.tsx`);
- TypeScript classes and type aliases use PascalCase, functions and variables use camelCase;
- the GitHub brand uses `GitHub` in PascalCase symbols and `github` in lowercase identifiers or paths;
- Python modules, functions, and variables use snake_case;
- environment variables use SCREAMING_SNAKE_CASE;
- MCP tool names use snake_case.

Keep existing runtime-facing names such as MCP tool names, HTTP routes, environment variables, and provider IDs stable unless a migration is intentionally performed across every caller.

## Requirements

Choose one startup method.

### Local development

- Node.js 22 or newer
- npm
- Python 3.10 or newer
- pip
- Ollama
- GitHub OAuth App for GitHub integration
- Google OAuth client and Google Drive API for Google Drive integration

### Docker Compose

- Docker with Compose support
- GitHub OAuth App for GitHub integration
- Google OAuth client and Google Drive API for Google Drive integration

The model service and Ollama are required for ingestion and chat. The browser document converters can run without MCP/model services.

## Environment files

Create one environment file per service:

```powershell
Copy-Item mcp\.env.example mcp\.env
Copy-Item model\.env.example model\.env
Copy-Item ui\.env.example ui\.env
```

Never put OAuth client secrets in `VITE_*` variables or other browser-exposed values.

### MCP settings

The MCP service reads `mcp/.env`:

| Variable | Local default | Purpose |
| --- | --- | --- |
| `GITHUB_CLIENT_ID` | unset | GitHub OAuth App client ID. |
| `GITHUB_CLIENT_SECRET` | unset | GitHub OAuth App client secret. |
| `GITHUB_HOMEPAGE_URL` | `http://localhost:5173` | Exact UI origin allowed by CORS. |
| `GITHUB_CALLBACK_URL` | `http://localhost:5173/callback/github` | GitHub OAuth callback URL. |
| `GITHUB_OAUTH_SCOPE` | `read:user user:email repo` | GitHub OAuth scopes. |
| `GOOGLE_CLIENT_ID` | unset | Google OAuth client ID. |
| `GOOGLE_CLIENT_SECRET` | unset | Google OAuth client secret. |
| `GOOGLE_CALLBACK_URL` | `http://localhost:5173/callback/google` | Google OAuth callback URL. |
| `MODEL_BASE_URL` | `http://localhost:8000` | Model service URL. |
| `MODEL_TIMEOUT_SECONDS` | `180` | Model request timeout. |
| `APP_ENV` | `dev` | `dev` logs routine actions; `prod` logs warnings/errors only. |
| `NODE_ENV` | unset | `production` marks the session cookie Secure. |
| `SESSION_COOKIE_SECURE` | `false` | Set to `true` for HTTPS session cookies. |
| `MCP_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated MCP Host-header hostnames. |

The GitHub callback URL must be registered exactly in the GitHub OAuth App. The Google callback URL must be registered exactly in the Google OAuth client, and the Google Drive API must be enabled.

### Model settings

The model service reads `model/.env`:

| Variable | Local default | Purpose |
| --- | --- | --- |
| `MODEL_NAME` | `qwen3.5:0.8b` | Ollama chat model. |
| `EMBEDDING_MODEL_NAME` | `qwen3-embedding:0.6b` | Ollama embedding model. |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama API URL. |
| `MODEL_HOST` | `127.0.0.1` | Model API bind host. |
| `MODEL_PORT` | `8000` | Model API port. |
| `MODEL_TIMEOUT_SECONDS` | `180` | Positive operation timeout. |
| `USER_SESSION_IDLE_TIMEOUT_SECONDS` | `3600` | Session/vector-store inactivity timeout. |
| `MAX_INGEST_CHARS` | `100000` | Maximum text characters accepted in one ingestion request. |
| `MAX_QUERY_CHARS` | `4000` | Maximum chat-query characters. |
| `MAX_CONTEXT_CHARS` | `12000` | Maximum retrieved-context characters sent to Ollama. |
| `MAX_RESPONSE_CHARS` | `4096` | Maximum streamed response characters accepted from Ollama. |
| `MAX_RESPONSE_TOKENS` | `512` | Ollama output-token limit. |
| `OLLAMA_CONTEXT_WINDOW` | `4096` | Ollama context-window size. |
| `MAX_CONCURRENT_OPERATIONS` | `1` | Maximum concurrent model operations for low-end hardware. |
| `CAPACITY_WAIT_SECONDS` | `1` | Capacity queue wait before a request receives `429`. |
| `UI_ORIGIN` | `http://localhost:5173` | Allowed browser CORS origin. |
| `APP_ENV` | `dev` | Logging level. |

The model service does not download models. Ollama must have the configured chat and embedding models available.

### UI settings

The UI reads `ui/.env` during the Vite build:

| Variable | Local default | Purpose |
| --- | --- | --- |
| `VITE_MCP_URL` | `http://localhost:3000/mcp` | Browser MCP endpoint. |
| `VITE_HOMEPAGE_URL` | `http://localhost:5173` | Brand link destination. |
| `VITE_GITHUB_CALLBACK_URL` | `http://localhost:5173/callback/github` | GitHub callback page recognized by the UI. |
| `VITE_GOOGLE_CALLBACK_URL` | `http://localhost:5173/callback/google` | Google callback page recognized by the UI. |
| `VITE_APP_ENV` | Vite dev/prod default | Browser logging level. |
| `MODEL_TIMEOUT_SECONDS` | `180` | Browser MCP deadline; a 60-second buffer is added. |

Callback URLs in `ui/.env` must match the corresponding URLs in `mcp/.env`.

## Run locally

Start Ollama and install the default models:

```powershell
ollama serve
```

In another terminal:

```powershell
ollama pull qwen3.5:0.8b
ollama pull qwen3-embedding:0.6b
```

Start the model service:

```powershell
cd model
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
```

Start the MCP service:

```powershell
cd mcp
npm install
npm start
```

Start the UI:

```powershell
cd ui
npm install
npm run dev
```

Use separate terminals for the model, MCP, and UI processes.

Local endpoints:

- UI: `http://localhost:5173`
- MCP: `http://localhost:3000/mcp`
- Model API: `http://localhost:8000`
- Ollama: `http://localhost:11434`

The MCP endpoint also exposes the compatibility alias `/github-mcp`.

## Run with Docker Compose

Create all environment files, then start the stack:

```powershell
Copy-Item mcp\.env.example mcp\.env
Copy-Item model\.env.example model\.env
Copy-Item ui\.env.example ui\.env
docker compose up --build
```

Compose starts:

- `ui` on host port 5173;
- `mcp` on host port 3000;
- `model` on host port 8000;
- `ollama` on host port 11434.

Compose overrides:

- `MODEL_BASE_URL=http://model:8000` for MCP;
- `MODEL_HOST=0.0.0.0` for the model container;
- `OLLAMA_BASE_URL=http://ollama:11434` for the model container.

The Ollama container uses `start.sh` to start Ollama and pull:

- `qwen3.5:0.8b`
- `qwen3-embedding:0.6b`

The Ollama model volume persists downloaded models across container recreation.

The UI Docker image is built from `ui/.env` and uses nginx to serve the static bundle. Rebuild the UI image after changing `VITE_*` or `MODEL_TIMEOUT_SECONDS`.

## User workflows

### Connect and retrieve GitHub context

1. Open the UI and select **GitHub**.
2. Click **Connect to GitHub** and complete OAuth.
3. Open the repository selector and choose an accessible repository.
4. Select a `.md` or `.txt` file.
5. Click **Retrieve**.
6. Ask a question in the chat.

The UI uses server-side auth endpoints for OAuth and MCP tools for repository/file operations.

### Connect and retrieve Google Drive context

1. Select **Google Drive**.
2. Click **Connect to Google Drive** and complete consent.
3. Select a Google Doc or uploaded `.md`/`.txt` file.
4. Click **Retrieve**.
5. Ask a question in the chat.

Google Drive access is read-only. PDFs and other file types are not supported.

### Retrieve local context

1. Select **Local**.
2. Choose one or more `.md` or `.txt` files.
3. Click **Retrieve**.
4. Ask a question in the chat.

The browser reads the files and sends content to MCP/model services. The files are not uploaded to a provider.

### Use browser document converters

The workspace selector provides:

- **PDF to Markdown**: extracts selectable PDF text and uses English OCR for scanned pages;
- **DOCX to Markdown**: converts `.docx` formatting to Markdown; legacy `.doc` is rejected;
- **Markdown to PDF**: creates an A4 PDF from a `.md` or `.markdown` file;
- **Markdown to DOCX**: creates a Word document from Markdown.

Converter files stay in the browser and are not uploaded.

## Session and persistence behavior

The application uses browser-session isolation:

- the MCP service creates a `context_chat_session` HttpOnly cookie;
- GitHub and Google OAuth state/tokens are keyed to that session ID;
- the model service receives the same session ID for vector and conversation state.

The MCP service:

- keeps OAuth state/tokens in memory;
- expires unused provider sessions after 30 days;
- clears all provider state when the MCP process restarts.

The model service:

- keeps one in-memory vector store per session;
- keeps up to five user/assistant conversation turns;
- expires conversation history after one hour of inactivity;
- removes unused complete sessions after `USER_SESSION_IDLE_TIMEOUT_SECONDS`;
- clears all vectors and history when the model process restarts.

The current architecture is single-instance and process-local. Multi-instance deployments need shared OAuth/session storage and shared or session-routed vector storage.

## Security and deployment

- Keep OAuth client secrets in `mcp/.env`.
- Never expose secrets through `VITE_*` variables.
- Use HTTPS for UI and MCP in production.
- Set `SESSION_COOKIE_SECURE=true` or `NODE_ENV=production`.
- Set `GITHUB_HOMEPAGE_URL` to the exact deployed UI origin.
- Set `MCP_ALLOWED_HOSTS` to deployed MCP hostnames without schemes or ports.
- Register exact provider callback URLs.
- Keep the model API internal; it has no authentication.
- Do not publish model port 8000 publicly.
- Use shared/session-routed state for horizontally scaled deployments.

The MCP server validates Host headers and applies CORS for the exact `GITHUB_HOMEPAGE_URL`. Browser auth requests send credentials so the HttpOnly session cookie is preserved.

## Logging and errors

Service logging:

- `APP_ENV=dev` enables routine action/success/failure logs;
- `APP_ENV=prod` keeps warnings and errors only.

The UI uses `VITE_APP_ENV` for the same distinction. It logs uncaught browser errors and unhandled promise rejections.

MCP tool failures are returned as MCP errors. Model API validation failures return 400 responses; disconnected clients can receive 499; timeouts return 504; unexpected failures return 500. Production model responses use generic 500 messages.

## Validation

Run the service-specific checks after changes:

```powershell
cd mcp
npm start

cd model
python app.py

cd ui
npm run build
npm run lint
```

The MCP `npm start` script builds TypeScript before starting the server. The UI build runs TypeScript checking and Vite bundling.

## Troubleshooting

- **The UI cannot reach MCP**: verify `VITE_MCP_URL`, MCP startup, CORS, and `GITHUB_HOMEPAGE_URL`.
- **OAuth callback is invalid or expired**: verify exact callback registration, preserve the session cookie, and complete the callback within 10 minutes.
- **MCP Host validation fails**: add the API hostname to `MCP_ALLOWED_HOSTS` without a scheme or port.
- **MCP session state disappeared**: the MCP process restarted or the provider session expired.
- **Model context disappeared**: the model process restarted or the session exceeded its inactivity timeout.
- **The model cannot reach Ollama**: verify `OLLAMA_BASE_URL` and that both configured models are installed.
- **A request times out**: align `MODEL_TIMEOUT_SECONDS` across MCP/model/UI and confirm the model/Ollama resources can complete the operation.
- **Docker UI values did not change**: rebuild the UI image because Vite variables are baked into the static bundle.
- **A second model instance has different context**: vector stores are process-local; route sessions consistently or add shared storage.
