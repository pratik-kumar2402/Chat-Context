# MCP Server

This folder contains the backend MCP server for Context Chat. It exposes GitHub and Google Drive tools over Streamable HTTP and keeps OAuth credentials and access tokens on the server.

## Requirements

- Node.js
- A GitHub OAuth App
- GitHub OAuth credentials in `mcp/.env` to connect GitHub
- Optional Google OAuth credentials and the Google Drive API to connect Google Drive

## Configuration

Copy `.env.example` to `.env` and set:

```dotenv
GITHUB_CLIENT_ID=your_github_client_id
GITHUB_CLIENT_SECRET=your_github_client_secret
GITHUB_HOMEPAGE_URL=http://localhost:5173
GITHUB_CALLBACK_URL=http://localhost:5173/callback
GITHUB_OAUTH_SCOPE=read:user user:email repo
GOOGLE_CLIENT_ID=your_google_oauth_client_id
GOOGLE_CLIENT_SECRET=your_google_oauth_client_secret
GOOGLE_CALLBACK_URL=http://localhost:5173/callback/google
APP_ENV=dev
SESSION_COOKIE_SECURE=false
```

Register the GitHub callback URL exactly in the GitHub OAuth app settings. To enable Google Drive, also set the Google credentials, register its callback URL exactly, enable the Google Drive API, configure the OAuth consent screen, and add your account as a test user if the app is in testing. Google access uses the read-only `drive.readonly` scope.

The UI starts an independent browser session for each visitor using an HttpOnly cookie. GitHub and Google OAuth states and tokens are scoped to that session, so users connect their own accounts and see only repositories/files their own accounts can access. Session data is held in memory and expires after 30 days of inactivity or when the MCP server restarts. The model service keeps a separate in-memory context index per session (30-day idle expiry) and up to 5 conversation turns per session (1-hour idle expiry); both are cleared when the model service restarts. A browser profile is one session: people sharing the same browser profile share that login and conversation.

Keep the OAuth client secrets in `mcp/.env`; they are not sent to React. In production, serve the UI and MCP endpoints over HTTPS and set `SESSION_COOKIE_SECURE=true` (or `NODE_ENV=production`). Configure `GITHUB_HOMEPAGE_URL` to the exact UI origin and use that same host when opening the UI.
Set `MCP_ALLOWED_HOSTS` to the comma-separated hostnames used to reach the MCP server (not URLs or ports). Its default permits local development; include your deployed API hostname when hosting remotely.

The React UI starts and completes OAuth and manages connection status through the server's credentialed `/auth/{github|google}/{start|callback|status|disconnect}` HTTP endpoints rather than MCP tool calls. The client secret and code exchange remain server-side; React only receives the authorization URL and connection result. The MCP OAuth tools remain available for MCP clients. Deploy the UI and MCP API on the same site so the browser can send the HttpOnly session cookie.

This in-memory session setup is for a single MCP and model instance. Multi-instance deployments need shared session/token storage and a shared or session-routed vector store.

## Run

```bash
cd mcp
npm install
npm start
```

The server listens at `http://localhost:3000`. The MCP endpoint is:

```text
http://localhost:3000/mcp
```

The endpoint supports Streamable HTTP `GET`, `POST`, and `DELETE` requests. The previous `/github-mcp` path remains available as a compatibility alias. CORS uses `GITHUB_HOMEPAGE_URL` as the allowed UI origin.

`APP_ENV=dev` logs actions, successes, and failures. Use `APP_ENV=prod` to log warnings and failures only. The server never logs OAuth tokens or model/file contents.

Tool failures are logged by the MCP service and returned to the caller as MCP tool errors. Unhandled HTTP failures are logged with method and path; 5xx responses do not include internal exception details.

The MCP server forwards model requests to `MODEL_BASE_URL` and uses `MODEL_TIMEOUT_SECONDS` for its request deadline. For local runs, set `MODEL_BASE_URL=http://localhost:8000`; Docker Compose overrides it to use the `model` service name. Keep the timeout aligned with the model service configuration; the default is 180 seconds.

## MCP Tools

- `greet`: Test the MCP connection.
- `github_authenticate`: Create the GitHub OAuth authorization URL.
- `github_callback`: Exchange the OAuth code and state for an access token.
- `github_profile`: Read the authenticated GitHub profile.
- `github_disconnect`: Clear the server-side access token.
- `list_all_github_repositories`: List every accessible repository using Octokit pagination.
- `list_allowed_github_files`: Recursively list `.md` and `.txt` files in a repository.
- `get_github_file_context`: Retrieve decoded text content for a selected repository file.
- `ingest_github_file_context`: Send selected file context to the model vector store.
- `ingest_local_file_context`: Index a user-selected local Markdown or text file.
- `ask_local_model`: Retrieve relevant context and ask the local model a question.
- `google_drive_authenticate`: Create a read-only Google OAuth authorization URL.
- `google_drive_callback`: Exchange the Google OAuth code and state for tokens.
- `google_drive_status`: Check Google Drive connection status.
- `google_drive_disconnect`: Clear the server-side Google Drive tokens.
- `list_google_drive_files`: List Google Docs and uploaded Markdown/text files.
- `get_google_drive_file_context`: Export/read a selected Drive file as text.
- `ingest_google_drive_file_context`: Send selected Drive content to the model vector store.

GitHub REST access is implemented with Octokit. OAuth token exchange uses GitHub's OAuth endpoint directly.

Google Drive tools use the Google Drive REST API and request only the read-only `drive.readonly` scope. They list and retrieve Google Docs and uploaded Markdown/text files; PDFs and other file types are not supported.

## Adding MCP Servers

MCP server factories are registered in `src/index.ts` through the `mcpDefinitions` array. Each registered server is available at `http://localhost:3000/{name}`.
