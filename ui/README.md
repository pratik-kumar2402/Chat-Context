# Context Chat UI

The `ui` folder contains the React and TypeScript browser application for Context Chat. It provides:

- a context-chat workspace for GitHub, Google Drive, and local files;
- browser-side OAuth callback handling;
- Streamable HTTP MCP calls;
- Markdown rendering for model answers;
- PDF-to-Markdown conversion;
- DOCX-to-Markdown conversion;
- Markdown-to-PDF conversion;
- Markdown-to-DOCX conversion;
- light and dark themes.

The UI is a Vite application. It is served by Vite during development and by nginx in the Docker image.

## Architecture

```text
Browser UI
  -> /auth/{github|google}/{start|callback|status|disconnect}
  -> MCP endpoint (/mcp)
       -> GitHub / Google Drive
       -> model service (/ingest and /chat)

Browser-only converters
  -> PDF/DOCX/Markdown file -> browser libraries -> download
```

The UI does not receive OAuth client secrets or access tokens. It starts OAuth and submits callbacks through server-side auth endpoints. GitHub and Google Drive repository/file operations are performed through MCP tools.

The document converters run in the browser. Their selected files are not sent to the MCP or model services.

## Requirements

- Node.js 22 or newer
- npm
- A running MCP service for Context Chat
- A running model service for ingestion and chat
- GitHub and Google OAuth configuration in `mcp/.env` for those integrations

The converter workspaces do not require the MCP or model service.

## Configuration

Create the UI environment file:

```powershell
cd ui
Copy-Item .env.example .env
```

The example file contains:

```dotenv
VITE_APP_ENV=dev
VITE_MCP_URL=http://localhost:3000/mcp
VITE_HOMEPAGE_URL=http://localhost:5173
VITE_GITHUB_CALLBACK_URL=http://localhost:5173/callback/github
VITE_GOOGLE_CALLBACK_URL=http://localhost:5173/callback/google
MODEL_TIMEOUT_SECONDS=180
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_MCP_URL` | `http://localhost:3000/mcp` | MCP endpoint used by the browser. |
| `VITE_HOMEPAGE_URL` | `http://localhost:5173` | Brand link destination. |
| `VITE_GITHUB_CALLBACK_URL` | `http://localhost:5173/callback/github` | Callback URL recognized as a GitHub OAuth return. |
| `VITE_GOOGLE_CALLBACK_URL` | `http://localhost:5173/callback/google` | Callback URL recognized as a Google OAuth return. |
| `VITE_APP_ENV` | Vite development/production default | Use `dev` for routine logs or `prod` for warnings and errors only. |
| `MODEL_TIMEOUT_SECONDS` | `180` | Positive MCP request timeout; the browser adds a 60-second response buffer. |

`MODEL_TIMEOUT_SECONDS` is intentionally not a `VITE_` variable. `vite.config.ts` exposes it to browser code through `import.meta.env.MODEL_TIMEOUT_SECONDS`.

The UI callback URLs must match the callback URLs configured in `mcp/.env`. OAuth client IDs and secrets belong in `mcp/.env`, never in browser variables.

For a deployment, set `VITE_MCP_URL` to the deployed MCP endpoint and set callback/homepage URLs to the exact deployed UI origin and paths.

## Run locally

Start the MCP service:

```powershell
cd mcp
npm start
```

Start the model service if you need ingestion or chat:

```powershell
cd model
python app.py
```

In another terminal, start the UI:

```powershell
cd ui
npm install
npm run dev
```

Vite normally serves the UI at:

```text
http://localhost:5173
```

The browser connects to:

```text
http://localhost:3000/mcp
```

The UI's OAuth auth requests are derived from the MCP URL's origin. For example, `http://localhost:3000/mcp` uses:

```text
http://localhost:3000/auth/{github|google}/{start|callback|status|disconnect}
```

## Run with Docker Compose

From the repository root:

```powershell
Copy-Item ui\.env.example ui\.env
docker compose up --build
```

The UI Docker build:

1. installs dependencies with npm;
2. runs `npm run build`;
3. copies `dist` into nginx;
4. serves the static application on container port 80.

Compose publishes the UI on `http://localhost:5173`. The nginx configuration falls back to `index.html` for client-side routes.

Vite variables are baked into the static bundle during `npm run build`. Rebuild the UI image after changing `VITE_*` values or `MODEL_TIMEOUT_SECONDS`.

## Context Chat workflow

The first view is a **Welcome** page with tiles for each available workspace. The navigation dropdown also offers **Welcome**, **Context Chat**, **PDF to Markdown**, **Markdown to PDF**, **DOCX to Markdown**, and **Markdown to DOCX**.

OAuth callback pages return directly to **Context Chat** so the completed connection is visible.

In Context Chat, the source selector offers GitHub, Google Drive, and Local.

### GitHub

1. Select **GitHub**.
2. Click **Connect to GitHub**.
3. Complete the GitHub OAuth flow.
4. The UI sends the callback `code` and `state` to `/auth/github/callback`.
5. The UI checks connection status and updates the source controls.
6. Open the repository selector to load accessible repositories.
7. Select a repository to load its `.md` and `.txt` files.
8. Select a file and click **Retrieve**.
9. The UI fetches the file through MCP, sends its text to the model service for indexing, and enables chat after retrieval completes.

The repository selector is disabled until GitHub is connected. Repository and file lists are loaded through MCP tools.

To disconnect, click **Disconnect from GitHub**. The UI clears the provider session and resets the repository/file selection.

### Google Drive

1. Select **Google Drive**.
2. Click **Connect to Google Drive**.
3. Complete Google OAuth consent.
4. The UI submits the callback to `/auth/google/callback`.
5. Open the file selector to load supported files.
6. Select a Google Doc or uploaded `.md`/`.txt` file.
7. Click **Retrieve** to fetch and index its text.

Google Drive access is read-only. The service supports:

- Google Docs, exported as plain text;
- uploaded files whose MIME type is Markdown/plain text and whose name ends in `.md` or `.txt`.

PDFs and other file types are not supported.

### Local files

1. Select **Local**.
2. Choose one or more `.md` or `.txt` files.
3. Click **Retrieve**.

The browser reads the selected files and sends their contents to `ingest_local_file_context`. Files are not uploaded to GitHub or Google Drive.

The UI filters selected files by `.md` or `.txt` filename and reports when unsupported files were excluded. Empty files are rejected during retrieval.

### Chat

After retrieval:

- enter a question and click **Send**;
- the UI calls `ask_local_model` through MCP;
- model responses are rendered as Markdown;
- conversations can be downloaded as Markdown, JSON, PDF, or DOCX;
- chat input and Send are disabled while retrieval or a model request is in progress.

The chat panel displays browser-local messages only. It does not persist conversation history in the UI; conversation history is maintained by the model service for the browser session.

## OAuth callback behavior

The UI recognizes callback pages using `VITE_GITHUB_CALLBACK_URL` and `VITE_GOOGLE_CALLBACK_URL`. On a callback page, `App.tsx`:

1. reads `code`, `state`, and provider error parameters;
2. removes the callback query parameters from the browser URL;
3. sends the callback to the MCP auth endpoint;
4. dispatches a connection-changed event;
5. displays an authentication error if callback completion fails.

The browser sends auth requests with credentials enabled, so the MCP `context_chat_session` HttpOnly cookie is preserved.

For OAuth to work:

- `VITE_GITHUB_CALLBACK_URL` must match `GITHUB_CALLBACK_URL` in `mcp/.env`;
- `VITE_GOOGLE_CALLBACK_URL` must match `GOOGLE_CALLBACK_URL`;
- `VITE_HOMEPAGE_URL` and `GITHUB_HOMEPAGE_URL` must describe the same UI origin;
- the provider OAuth App/client must have the exact callback URL registered;
- the MCP CORS origin must match the UI origin.

## Browser document converters

Use the workspace selector beside the app name to switch workspaces. Converter components are lazy-loaded after their workspace is opened for the first time.

### PDF to Markdown

Select **PDF to Markdown**, then choose or drop a PDF.

- selectable text is extracted with PDF.js;
- pages with fewer than 20 non-whitespace selectable characters use English OCR;
- OCR uses Tesseract.js and may download the English language data on first use;
- output is grouped by page and previewed as Markdown;
- the result downloads as a `.md` file.

PDF processing occurs entirely in the browser.

### DOCX to Markdown

Select **DOCX to Markdown**, then choose or drop a `.docx` file.

- Mammoth converts Word content to HTML;
- Turndown converts the HTML to Markdown;
- GFM support preserves GitHub-flavored Markdown features;
- warnings are shown when Word formatting may not carry over;
- legacy binary `.doc` files are rejected; save or export them as `.docx` first.

The result is previewed and downloaded as `.md`.

### Markdown to PDF

Select **Markdown to PDF**, then choose or drop a `.md` or `.markdown` file.

- headings, paragraphs, lists, tables, code blocks, blockquotes, horizontal rules, and HTML text are rendered;
- the generated PDF uses A4 pages and Helvetica/Courier fonts;
- lines containing emoji use the browser's system emoji font so emoji glyphs are preserved;
- the source is previewed as Markdown;
- the result downloads as `.pdf`.

This converter uses `marked` and `jspdf` in the browser.

### Markdown to DOCX

Select **Markdown to DOCX**, then choose or drop a `.md` or `.markdown` file.

- headings, emphasis, inline code, links, lists, tables, code blocks, blockquotes, and horizontal rules are converted;
- the source is previewed as Markdown;
- the result downloads as `.docx`.

This converter uses `marked` and `docx` in the browser.

For all converter workspaces, selected files remain in the browser and are not uploaded.

## MCP client architecture

```text
src/client/
  client.ts
  oauth-client.ts
  logger.ts
  clients/
    base-mcp-client.ts
    github-mcp-client.ts
    google-drive-mcp-client.ts
    mcp-config.ts
```

- `BaseMcpClient` creates the MCP client and Streamable HTTP transport, connects, discovers tools, invokes tools, handles tool errors, and closes the transport.
- `GitHubMcpClient` provides GitHub repository/file/ingestion/chat helpers.
- `GoogleDriveMcpClient` provides Drive file/ingestion helpers.
- `client.ts` creates source-specific clients.
- `oauth-client.ts` performs browser auth endpoint requests with credentials.
- `mcp-config.ts` validates and resolves UI URLs and computes the browser MCP request timeout.

MCP clients send `credentials: 'include'` and close their transport after each source action. Tool arguments are not logged, so file contents are not exposed through routine browser logs.

The browser request timeout is:

```text
MODEL_TIMEOUT_SECONDS * 1000 + 60_000
```

The 60-second buffer allows the MCP/model services to return a timeout response before the browser aborts.

## Logging and errors

`VITE_APP_ENV=dev` shows routine browser action, success, and failure logs. `VITE_APP_ENV=prod` suppresses routine info logs but retains warnings and errors.

The application also logs:

- uncaught browser errors;
- unhandled promise rejections;
- MCP connection/tool failures;
- OAuth callback failures;
- document conversion failures.

UI errors are shown in the control panel, chat, or converter status area. MCP tool errors are converted to readable messages by `BaseMcpClient`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite development mode. |
| `npm run build` | Type-check with `tsc -b` and create a production Vite bundle. |
| `npm run lint` | Run ESLint over the project. |
| `npm run preview` | Preview the production bundle with Vite. |

Run validation after UI changes:

```powershell
cd ui
npm run build
npm run lint
```

## Source map

```text
src/
  App.tsx                         workspace selection and OAuth callback handling
  main.tsx                        React entry point and global error logging
  client/
    client.ts                     MCP client factory
    oauth-client.ts               server-side OAuth HTTP requests
    logger.ts                     browser log levels
    clients/
      base-mcp-client.ts          MCP connection/tool lifecycle
      github-mcp-client.ts        GitHub MCP helpers
      google-drive-mcp-client.ts  Google Drive MCP helpers
      mcp-config.ts               URL and timeout configuration
  components/
    ControlPanel/                 source, OAuth, selection, and retrieval UI
    Chat/                         chat input and Markdown answer rendering
    Navbar/                       workspace selector and theme controls
    PdfToMarkdown/                PDF/DOCX browser conversion
    MarkdownToDocument/           Markdown-to-PDF/DOCX conversion
    Footer/                       footer UI
```

## Troubleshooting

- **The UI cannot reach MCP**: verify `VITE_MCP_URL`, that the MCP service is running, and that CORS permits the UI origin.
- **OAuth callback is rejected**: compare UI callback URLs with `mcp/.env` and the provider registration exactly.
- **The session cookie is missing**: make sure auth requests use credentials and the UI/MCP origins are compatible.
- **The repository or file selector is disabled**: complete provider connection and wait for the status check.
- **GitHub/Google connection status is false**: the MCP session may have restarted or the provider token may be unavailable.
- **The MCP server is out of date**: restart the MCP service so `ingest_local_file_context` and other current tools are loaded.
- **A model request times out**: align `MODEL_TIMEOUT_SECONDS` with the MCP/model service limits and confirm the model service is reachable.
- **PDF OCR is slow or downloads data**: Tesseract language data is loaded when a scanned page needs English OCR.
- **A `.doc` file is rejected**: save or export it as `.docx`; legacy binary `.doc` files are not supported in browser mode.
- **A Docker UI change is not visible**: rebuild the UI image because Vite variables are baked into the bundle.
