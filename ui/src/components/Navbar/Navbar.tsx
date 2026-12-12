import './Navbar.css'
import { HOMEPAGE_URL } from '../../client/clients/mcp-config'

type NavbarProps = {
  isDarkMode: boolean
  onToggleTheme: () => void
  workspaceMode: 'chat' | 'pdf-to-markdown' | 'markdown-to-pdf' | 'docx-to-markdown' | 'markdown-to-docx'
  onWorkspaceModeChange: (
    mode: 'chat' | 'pdf-to-markdown' | 'markdown-to-pdf' | 'docx-to-markdown' | 'markdown-to-docx',
  ) => void
}

function Navbar({ isDarkMode, onToggleTheme, workspaceMode, onWorkspaceModeChange }: NavbarProps) {
  return (
    <nav className="top-nav" aria-label="Primary navigation">
      <div className="nav-workspace">
        <a className="brand-mark" href={HOMEPAGE_URL}>
          <span className="brand-mark-icon">✦</span>
          <span>Context Chat</span>
        </a>
        <select
          className="workspace-mode-select"
          aria-label="Workspace mode"
          value={workspaceMode}
          onChange={(event) => {
            const mode = event.target.value
            if (
              mode === 'chat'
              || mode === 'pdf-to-markdown'
              || mode === 'markdown-to-pdf'
              || mode === 'docx-to-markdown'
              || mode === 'markdown-to-docx'
            ) {
              onWorkspaceModeChange(mode)
            }
          }}
        >
          <option value="chat">Context Chat</option>
          <option value="pdf-to-markdown">PDF to Markdown</option>
          <option value="markdown-to-pdf">Markdown to PDF</option>
          <option value="docx-to-markdown">DOCX to Markdown</option>
          <option value="markdown-to-docx">Markdown to DOCX</option>
        </select>
      </div>
      <div className="nav-status">
        <span className="status-dot" aria-hidden="true" />
        <span>Workspace ready</span>
      </div>
      <button
        className="theme-toggle"
        type="button"
        onClick={onToggleTheme}
        aria-label={`Switch to ${isDarkMode ? 'light' : 'dark'} mode`}
        aria-pressed={isDarkMode}
      >
        <span aria-hidden="true">{isDarkMode ? '☀' : '☾'}</span>
        <span>{isDarkMode ? 'Light' : 'Dark'}</span>
      </button>
    </nav>
  )
}

export default Navbar
