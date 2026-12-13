import type { WorkspaceMode } from '../../types/workspace'
import './Welcome.css'

type WelcomeProps = {
  onWorkspaceModeChange: (mode: WorkspaceMode) => void
}

const WORKSPACE_TILES = [
  {
    mode: 'chat',
    title: 'Context Chat',
    description: 'Connect GitHub, Google Drive, or local files and ask questions about your indexed context.',
    icon: '✦',
  },
  {
    mode: 'pdf-to-markdown',
    title: 'PDF to Markdown',
    description: 'Extract selectable PDF text and recognize scanned pages with English OCR.',
    icon: 'PDF',
  },
  {
    mode: 'markdown-to-pdf',
    title: 'Markdown to PDF',
    description: 'Create a polished A4 PDF from headings, lists, tables, code, and paragraphs.',
    icon: 'MD',
  },
  {
    mode: 'docx-to-markdown',
    title: 'DOCX to Markdown',
    description: 'Convert Word document formatting into clean, editable Markdown in your browser.',
    icon: 'DOCX',
  },
  {
    mode: 'markdown-to-docx',
    title: 'Markdown to DOCX',
    description: 'Create a Word document from Markdown formatting without uploading your file.',
    icon: 'DOCX',
  },
] as const

function Welcome({ onWorkspaceModeChange }: WelcomeProps) {
  return (
    <section className="welcome-page" aria-labelledby="welcome-title">
      <div className="welcome-hero">
        <span className="welcome-eyebrow">Welcome to Context Chat</span>
        <h1 id="welcome-title">One workspace for context and document conversion.</h1>
        <p>
          Choose a tile below to start chatting with your sources or convert documents entirely in your browser.
        </p>
      </div>

      <div className="welcome-grid">
        {WORKSPACE_TILES.map((tile) => (
          <button
            key={tile.mode}
            type="button"
            className="welcome-tile"
            onClick={() => onWorkspaceModeChange(tile.mode)}
          >
            <span className="welcome-tile-icon" aria-hidden="true">{tile.icon}</span>
            <span className="welcome-tile-content">
              <strong>{tile.title}</strong>
              <span>{tile.description}</span>
            </span>
            <span className="welcome-tile-arrow" aria-hidden="true">→</span>
          </button>
        ))}
      </div>
    </section>
  )
}

export default Welcome
