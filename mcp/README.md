# MCP Server

The `mcp` service is the server-side integration layer for Context Chat. It:

- exposes Context Chat tools over Streamable HTTP;
- keeps GitHub and Google Drive OAuth state and tokens in server memory;
- uses the browser's `context_chat_session` HttpOnly cookie to isolate accounts;
- retrieves GitHub and Google Drive content;
- forwards selected content and chat queries to the model service.

The MCP endpoint is `http://localhost:3000/mcp`. The older `/github-mcp` path is a compatibility alias.

## Service boundaries

The MCP service does not run the local model or read local files from the server filesystem:

```text
Browser/UI -> MCP HTTP endpoints/tools -> GitHub or Google Drive
                                  |
                                  -> model service (/ingest and /chat)
```

- The UI reads a selected local `.md` or `.txt` file and sends its content to `ingest_local_file_context`.
- GitHub and Google Drive tools fetch source text and then send it to the model service.
- The model service owns the vector store and conversation history. Its state is separate from MCP OAuth state and is lost when the model service restarts.
- MCP OAuth credentials and tokens are server-side only. The UI never receives a client secret or access token.

## Requirements

- Node.js 22 or newer
- npm
- A GitHub OAuth App for GitHub integration
- A Google OAuth client and the Google Drive API for Google Drive integration
- A running model service for ingestion and chat tools

The model service is optional only when you do not use `ingest_*` or `ask_local_model`.

## Configuration

Create the MCP environment file:

```powershell
cd mcp
Copy-Item .env.example .env
```

The example file contains all supported settings. Keep secrets in `mcp/.env`; never add OAuth secrets to a `VITE_` browser variable.

### Core settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_ENV` | `dev` | Use `dev` for routine logs or `prod` for warnings and errors only. |
| `NODE_ENV` | unset | `production` makes the session cookie Secure. |
| `SESSION_COOKIE_SECURE` | `false` | Set to `true` to mark the session cookie Secure. |
| `MCP_ALLOWED_HOSTS` | `myapp.local,localhost,127.0.0.1` | Comma-separated hostnames accepted by MCP host validation. Do not include URLs or ports. |
| `MODEL_BASE_URL` | `http://localhost:8000` | Model service base URL. |
| `MODEL_TIMEOUT_SECONDS` | `180` | Positive request timeout for model calls. |

`GITHUB_HOMEPAGE_URL` is also added to the allowed MCP hosts. Its hostname must match the UI origin used by the browser.

### GitHub OAuth settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `GITHUB_CLIENT_ID` | unset | GitHub OAuth App client ID. |
| `GITHUB_CLIENT_SECRET` | unset | GitHub OAuth App client secret. |
| `GITHUB_HOMEPAGE_URL` | `http://localhost:5173` | Exact UI origin allowed by CORS and host validation. |
| `GITHUB_CALLBACK_URL` | `http://localhost:5173/callback` | OAuth redirect URI registered in the GitHub OAuth App. |
| `GITHUB_OAUTH_SCOPE` | `read:user user:email repo` | OAuth scopes requested from GitHub. |

For the checked-in development example, use:

```dotenv
GITHUB_HOMEPAGE_URL=http://localhost:5173
GITHUB_CALLBACK_URL=http://localhost:5173/callback/github
GITHUB_OAUTH_SCOPE=read:user user:email repo
```

Register `http://localhost:5173/callback/github` exactly in the GitHub OAuth App. For a deployment, replace the origin and callback path consistently in both the OAuth App and `mcp/.env`.

### Google Drive OAuth settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | unset | Google OAuth client ID. |
| `GOOGLE_CLIENT_SECRET` | unset | Google OAuth client secret. |
| `GOOGLE_CALLBACK_URL` | `${GITHUB_HOMEPAGE_URL}/callback/google` | OAuth redirect URI registered with the Google OAuth client. |

Google Drive requires the Google Drive API to be enabled. Configure the OAuth consent screen and add test users while the app is in testing. The service requests only the read-only `drive.readonly` scope.

For local development, register:

```text
http://localhost:5173/callback/google
```

The callback URL must match the UI's `VITE_GOOGLE_CALLBACK_URL` exactly.

## Run locally

Start the model service first if you need ingestion or chat:

```powershell
cd model
python app.py
```

Then start the MCP service:

```powershell
cd mcp
npm install
npm start
```

`npm start` runs TypeScript build first and then starts `dist/index.js`.

The server listens on `0.0.0.0:3000`, so these URLs are available locally:

- MCP endpoint: `http://localhost:3000/mcp`
- Compatibility endpoint: `http://localhost:3000/github-mcp`
- GitHub auth endpoints: `http://localhost:3000/auth/github/{start|callback|status|disconnect}`
- Google auth endpoints: `http://localhost:3000/auth/google/{start|callback|status|disconnect}`

The MCP endpoint accepts Streamable HTTP `GET`, `POST`, and `DELETE`. MCP clients must send the protocol headers requested by the MCP SDK.

## Run with Docker Compose

From the repository root:

```powershell
Copy-Item mcp\.env.example mcp\.env
docker compose up --build
```

Compose injects `mcp/.env`, then overrides `MODEL_BASE_URL` with `http://model:8000` so the MCP container reaches the model container. The MCP container exposes port 3000.

If you change the model timeout, keep `MODEL_TIMEOUT_SECONDS` aligned in `mcp/.env` and `model/.env`.

## Browser OAuth workflow

The React UI uses HTTP auth endpoints, not MCP OAuth tools:

1. The UI sends `POST /auth/{github|google}/start` with browser credentials.
2. The MCP service creates an HttpOnly session cookie if the browser has none.
3. The service creates OAuth state keyed to that browser session and returns an authorization URL.
4. The browser redirects to the provider.
5. The provider redirects to the UI callback page.
6. The UI sends the callback `code` and `state` to `POST /auth/{github|google}/callback`.
7. The MCP service consumes the state, exchanges the code server-side, and stores the token in that browser session.
8. The UI checks `GET /auth/{github|google}/status` and can call `POST /auth/{github|google}/disconnect`.

The UI must use `credentials: 'include'` for these requests. `GITHUB_HOMEPAGE_URL` must be the exact UI origin allowed by CORS. For a production deployment, serve the UI and MCP API from the same site, use HTTPS, and set `SESSION_COOKIE_SECURE=true` or `NODE_ENV=production`.

OAuth state expires after 10 minutes. GitHub and Google tokens are held in memory and are removed when the MCP process restarts or the server session becomes idle for 30 days. The browser session cookie itself is a session cookie; it is not assigned a 30-day Max-Age.

## MCP client workflow

A direct MCP client connects to `http://localhost:3000/mcp` and invokes tools. It must preserve cookies returned by the MCP endpoint because OAuth state and tokens are keyed to the browser/session cookie.

The MCP server creates a new server and transport for each stateless HTTP request. It does not use an `Mcp-Session-Id` session generator. A client cookie jar is therefore required for OAuth tool calls:

1. Call `github_authenticate` or `google_drive_authenticate`.
2. Preserve the returned `context_chat_session` cookie.
3. Open the returned authorization URL.
4. Complete the provider callback.
5. Call `github_callback` or `google_drive_callback` with the callback `code` and `state`, using the same cookie jar.
6. Invoke repository, file, ingestion, or chat tools.

Direct MCP clients may use the OAuth tools. The browser UI uses the HTTP auth endpoints so the UI callback page can submit the callback to the server.

## MCP tools

All tool responses are text content. JSON-producing tools encode their JSON in the text field.

| Tool | Input | Purpose |
| --- | --- | --- |
| `greet` | `{ name }` | Verify MCP connectivity. |
| `github_authenticate` | `{}` | Create a GitHub authorization URL. |
| `github_callback` | `{ code, state }` | Exchange the GitHub callback and store the access token. |
| `github_profile` | `{}` | Read the authenticated GitHub profile. |
| `github_disconnect` | `{}` | Clear the current session's GitHub token. |
| `list_all_github_repositories` | `{}` | Paginate all repositories visible to the authenticated user. |
| `list_allowed_github_files` | `{ repositoryFullName }` | Recursively list `.md` and `.txt` files in `owner/repository`. |
| `get_github_file_context` | `{ repositoryFullName, filePath }` | Decode a selected GitHub file as UTF-8 text. |
| `ingest_github_file_context` | `{ repositoryFullName, filePath, content, sourceUrl? }` | Chunk and index GitHub text and optional source link in the model service. |
| `ingest_local_file_context` | `{ fileName, content }` | Index browser-selected local Markdown/text content. |
| `ask_local_model` | `{ query }` | Retrieve relevant indexed context and ask the model. |
| `google_drive_authenticate` | `{}` | Create a read-only Google authorization URL. |
| `google_drive_callback` | `{ code, state }` | Exchange the Google callback and store tokens. |
| `google_drive_status` | `{}` | Check whether the current session is connected. |
| `google_drive_disconnect` | `{}` | Clear the current session's Google tokens. |
| `list_google_drive_files` | `{}` | List Google Docs and uploaded `.md`/`.txt` files. |
| `get_google_drive_file_context` | `{ fileId }` | Export/read a selected Drive file as text. |
| `ingest_google_drive_file_context` | `{ fileName, content, sourceUrl? }` | Chunk and index Google Drive text and optional source link. |
| `ingest_google_drive_file_context` | `{ fileName, content }` | Chunk and index Drive text in the model service. |

GitHub file listing and retrieval use Octokit. GitHub OAuth token exchange calls GitHub's OAuth endpoint directly.

Google Drive listing uses paginated Drive REST requests. It supports:

- Google Docs, exported as plain text;
- uploaded files whose MIME type is `text/markdown` or `text/plain` and whose name ends in `.md` or `.txt`.

PDFs and other Drive file types are rejected.

Tool failures are returned as MCP errors and logged by the service. HTTP failures are logged with method and path. Internal exception details are omitted from 5xx HTTP responses.

## Session and storage behavior

The MCP service maintains two session maps:

- GitHub access tokens and pending OAuth states;
- Google access tokens, refresh tokens, and pending OAuth states;

It uses `AsyncLocalStorage` to carry the request-session ID from the HttpOnly cookie through each operation.

The MCP session ID is a random 32-byte base64url value. The cookie is `HttpOnly`, `SameSite=Lax`, and `Path=/`. It is Secure when the request is HTTPS, `NODE_ENV=production`, or `SESSION_COOKIE_SECURE=true`.

The server removes unused GitHub or Google session records after 30 days of inactivity. This cleanup is process-local and only occurs as session activity is processed. It is not durable storage. Restarting the MCP service clears all OAuth state and tokens.

The model service has independent in-memory session state. It expires unused indexed context and conversation history after one hour by default. A restart clears that state too. Multi-instance deployments therefore need shared session/token storage and shared or session-routed vector storage.

## Host, CORS, and production checks

The MCP server validates the HTTP Host header against `MCP_ALLOWED_HOSTS`. The hostname from `GITHUB_HOMEPAGE_URL` is automatically included.

CORS allows only the exact origin in `GITHUB_HOMEPAGE_URL`, permits credentials, and exposes `Mcp-Session-Id`. The MCP endpoint accepts `GET`, `POST`, `DELETE`, and `OPTIONS`.

Before production deployment:

- configure the exact OAuth callback URLs;
- use HTTPS for UI and MCP endpoints;
- set `SESSION_COOKIE_SECURE=true` or `NODE_ENV=production`;
- set `MCP_ALLOWED_HOSTS` to deployed API hostnames;
- set `GITHUB_HOMEPAGE_URL` to the exact deployed UI origin;
- use a shared or session-routed state store for multiple MCP instances;
- keep OAuth client secrets out of browser bundles and source control.

## Extend the MCP service

The MCP server factory is registered in `src/index.ts` through `mcpDefinitions`:

```ts
const mcpDefinitions = [
    { name: 'mcp', aliases: ['github-mcp'], createServer: createGitHubMcpServer }
];
```

To add another MCP server:

1. Create its server factory in `src/<server-name>/`.
2. Register tools on a `McpServer`.
3. Import the factory into `src/index.ts`.
4. Add a definition with a unique `name`, optional aliases, and the factory.
5. Rebuild and start the service.

The new server is available at `http://localhost:3000/{name}`. Aliases are available at their own paths, but should be used only for intentional compatibility names.

## Source map

```text
src/
  index.ts                     HTTP routes, CORS, host validation, sessions
  common/
    logger.ts                  Development/production logging
    request-session.ts         HttpOnly session cookie and AsyncLocalStorage
  github-mcp/
    github-mcp-server.ts       MCP tool registration
    common/
      github-oauth.ts          GitHub session state and Octokit client
      model-client.ts          Model service HTTP calls
    modules/
      ask-local-model.ts        Model chat forwarding
      github-authenticate.ts    GitHub authorization URL
      github-callback.ts        GitHub callback exchange
      github-disconnect.ts      GitHub session disconnect
      github-profile.ts         GitHub profile lookup
      get-github-file-context.ts
      ingest-github-file-context.ts
      list-all-github-repositories.ts
      list-allowed-github-files.ts
  google-drive/
    common/google-drive.ts     Google OAuth, Drive REST, and file retrieval
```

## Troubleshooting

- **OAuth callback says expired or invalid**: verify the callback URL and that the MCP client/browser preserved the session cookie. OAuth state is session-bound and expires after 10 minutes.
- **GitHub or Google credentials are missing**: set both client ID and client secret in `mcp/.env`, then restart.
- **CORS or cookie errors**: make `GITHUB_HOMEPAGE_URL` the exact UI origin and send browser credentials.
- **Host validation fails**: add the deployed API hostname to `MCP_ALLOWED_HOSTS` without a scheme or port.
- **Model request timeout**: confirm `MODEL_BASE_URL` is reachable and align `MODEL_TIMEOUT_SECONDS` with the model service.
- **Google Drive access expired**: reconnect the account. The service refreshes access tokens when a refresh token is available.
- **Connection lost after MCP restart**: OAuth state and tokens are in memory and are cleared by restart.
