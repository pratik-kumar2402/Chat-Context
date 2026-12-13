import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import './App.css'
import Chat from './components/Chat/Chat'
import ControlPanel from './components/ControlPanel/ControlPanel'
import Footer from './components/Footer/Footer'
import Navbar from './components/Navbar/Navbar'
import Welcome from './components/Welcome/Welcome'
import { completeOAuthCallback } from './client/oauth-client'
import { logger } from './client/logger'
import { getOAuthCallbackProvider } from './client/clients/mcp-config'
import type { WorkspaceMode } from './types/workspace'

const PdfToMarkdown = lazy(() => import('./components/PdfToMarkdown/PdfToMarkdown'))
const MarkdownToDocument = lazy(() => import('./components/MarkdownToDocument/MarkdownToDocument'))

function getSavedTheme(): boolean {
  try {
    return localStorage.getItem('context-chat-theme') === 'dark'
  } catch (error) {
    logger.warn('Saved theme could not be loaded', { error })
    return false
  }
}

function getAuthenticationCallbackError(): string {
  const provider = getOAuthCallbackProvider()
  if (!provider) return ''

  const callbackParams = new URLSearchParams(window.location.search)
  const callbackError = callbackParams.get('error_description') ?? callbackParams.get('error')
  if (callbackError) return callbackError
  if (!callbackParams.get('code') || !callbackParams.get('state')) {
    return `${provider === 'google' ? 'Google' : 'GitHub'} OAuth callback did not include a code and state.`
  }

  return ''
}

function App() {
  const [isDarkMode, setIsDarkMode] = useState(getSavedTheme)
  const [isRetrieving, setIsRetrieving] = useState(false)
  const [authenticationError, setAuthenticationError] = useState(getAuthenticationCallbackError)
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() =>
    getOAuthCallbackProvider() ? 'chat' : 'welcome',
  )
  const [hasOpenedPdfConverter, setHasOpenedPdfConverter] = useState(false)
  const [hasOpenedMarkdownToPdfConverter, setHasOpenedMarkdownToPdfConverter] = useState(false)
  const [hasOpenedDocxConverter, setHasOpenedDocxConverter] = useState(false)
  const [hasOpenedMarkdownToDocxConverter, setHasOpenedMarkdownToDocxConverter] = useState(false)
  const hasHandledAuthenticationCallbackRef = useRef(false)

  useEffect(() => {
    const callbackProvider = getOAuthCallbackProvider()
    if (!callbackProvider) return
    if (hasHandledAuthenticationCallbackRef.current) return
    hasHandledAuthenticationCallbackRef.current = true

    const callbackParams = new URLSearchParams(window.location.search)
    const code = callbackParams.get('code')
    const state = callbackParams.get('state')
    window.history.replaceState({}, document.title, window.location.pathname)
    const provider = callbackProvider
    const callbackError = callbackParams.get('error_description') ?? callbackParams.get('error')
    if (callbackError || !code || !state) return

    const completeAuthentication = async () => {
      try {
        logger.info(`${provider} OAuth callback handling started`)
        await completeOAuthCallback(provider, code, state)
        window.dispatchEvent(new Event(provider === 'google'
          ? 'google-drive-connection-changed'
          : 'github-connection-changed'))
        logger.info(`${provider} OAuth callback handling succeeded`)
      } catch (error) {
        logger.error(`${provider} OAuth callback handling failed`, error)
        setAuthenticationError(error instanceof Error
          ? error.message
          : `${provider === 'google' ? 'Google' : 'GitHub'} authentication callback failed.`)
      }
    }

    void completeAuthentication()
  }, [])

  const toggleTheme = () => {
    setIsDarkMode((previous) => {
      const nextThemeIsDark = !previous
      try {
        localStorage.setItem('context-chat-theme', nextThemeIsDark ? 'dark' : 'light')
      } catch (error) {
        logger.warn('Theme preference could not be saved', { error })
      }
      return nextThemeIsDark
    })
  }

  const changeWorkspaceMode = (mode: WorkspaceMode) => {
    setWorkspaceMode(mode)
    if (mode === 'pdf-to-markdown') setHasOpenedPdfConverter(true)
    if (mode === 'markdown-to-pdf') setHasOpenedMarkdownToPdfConverter(true)
    if (mode === 'docx-to-markdown') setHasOpenedDocxConverter(true)
    if (mode === 'markdown-to-docx') setHasOpenedMarkdownToDocxConverter(true)
  }

  return (
    <div className={`app-shell${isDarkMode ? ' dark-mode' : ''}`}>
      <Navbar
        isDarkMode={isDarkMode}
        onToggleTheme={toggleTheme}
        workspaceMode={workspaceMode}
        onWorkspaceModeChange={changeWorkspaceMode}
      />

      <main className="app-main">
        <header className="app-intro" hidden={workspaceMode === 'welcome'}>
          <span className="app-eyebrow">
            {workspaceMode === 'chat'
              ? 'Connected knowledge workspace'
              : workspaceMode === 'pdf-to-markdown'
                ? 'PDF conversion workspace'
                : workspaceMode === 'markdown-to-pdf'
                  ? 'Markdown conversion workspace'
                  : workspaceMode === 'docx-to-markdown'
                    ? 'DOCX conversion workspace'
                    : 'Markdown conversion workspace'}
          </span>
          <h1>
            {workspaceMode === 'chat'
              ? 'Ask better questions of your sources.'
              : workspaceMode === 'pdf-to-markdown'
                ? 'Convert PDFs to Markdown.'
                : workspaceMode === 'markdown-to-pdf'
                  ? 'Convert Markdown to PDF.'
                  : workspaceMode === 'docx-to-markdown'
                    ? 'Convert DOCX to Markdown.'
                    : 'Convert Markdown to DOCX.'}
          </h1>
          <p>
            {workspaceMode === 'chat'
              ? 'Connect a source, retrieve context, and keep the conversation moving.'
              : workspaceMode === 'pdf-to-markdown'
                ? 'Extract selectable text and recognize scanned pages with English OCR.'
                : workspaceMode === 'markdown-to-pdf'
                  ? 'Create a PDF from Markdown headings, lists, tables, code, and paragraphs.'
                  : workspaceMode === 'docx-to-markdown'
                    ? 'Convert Word document formatting to Markdown in your browser.'
                    : 'Create a Word document from Markdown formatting in your browser.'}
          </p>
        </header>

        <div className="workspace-views">
          <div className="welcome-workspace" hidden={workspaceMode !== 'welcome'}>
            {workspaceMode === 'welcome' && (
              <Welcome onWorkspaceModeChange={changeWorkspaceMode} />
            )}
          </div>
          <section className="workspace-grid" aria-label="Chat workspace" hidden={workspaceMode !== 'chat'}>
            <ControlPanel
              onRetrievalChange={setIsRetrieving}
              authenticationError={authenticationError}
              onAuthenticationErrorClear={() => setAuthenticationError('')}
            />
            <Chat isRetrieving={isRetrieving} />
          </section>
          <div className="pdf-workspace" hidden={workspaceMode !== 'pdf-to-markdown'}>
            {hasOpenedPdfConverter && (
              <Suspense fallback={<p className="pdf-loading" role="status">Loading PDF converter…</p>}>
                <PdfToMarkdown format="pdf" />
              </Suspense>
            )}
          </div>
          <div className="pdf-workspace" hidden={workspaceMode !== 'docx-to-markdown'}>
            {hasOpenedDocxConverter && (
              <Suspense fallback={<p className="pdf-loading" role="status">Loading DOCX converter…</p>}>
                <PdfToMarkdown format="docx" />
              </Suspense>
            )}
          </div>
          <div className="pdf-workspace" hidden={workspaceMode !== 'markdown-to-pdf'}>
            {hasOpenedMarkdownToPdfConverter && (
              <Suspense fallback={<p className="pdf-loading" role="status">Loading Markdown to PDF converter…</p>}>
                <MarkdownToDocument format="pdf" />
              </Suspense>
            )}
          </div>
          <div className="pdf-workspace" hidden={workspaceMode !== 'markdown-to-docx'}>
            {hasOpenedMarkdownToDocxConverter && (
              <Suspense fallback={<p className="pdf-loading" role="status">Loading Markdown to DOCX converter…</p>}>
                <MarkdownToDocument format="docx" />
              </Suspense>
            )}
          </div>
        </div>
      </main>

      <Footer />
    </div>
  )
}

export default App
