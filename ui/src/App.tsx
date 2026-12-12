import { lazy, Suspense, useEffect, useState } from 'react'
import './App.css'
import Chat from './components/Chat/Chat'
import ControlPanel from './components/ControlPanel/ControlPanel'
import Footer from './components/Footer/Footer'
import Navbar from './components/Navbar/Navbar'
import { createGithubMcpClient, createGoogleDriveMcpClient } from './client/Client'
import { logger } from './client/logger'

type WorkspaceMode = 'chat' | 'pdf-to-markdown' | 'docx-to-markdown'
const PdfToMarkdown = lazy(() => import('./components/PdfToMarkdown/PdfToMarkdown'))

function getSavedTheme(): boolean {
  try {
    return localStorage.getItem('context-chat-theme') === 'dark'
  } catch (error) {
    logger.warn('Saved theme could not be loaded', { error })
    return false
  }
}

function getAuthenticationCallbackError(): string {
  const callbackPath = window.location.pathname
  const isGoogleCallback = callbackPath.endsWith('/callback/google')
  const isGithubCallback = callbackPath.endsWith('/callback')
  if (!isGoogleCallback && !isGithubCallback) return ''

  const callbackParams = new URLSearchParams(window.location.search)
  const callbackError = callbackParams.get('error_description') ?? callbackParams.get('error')
  if (callbackError) return callbackError
  if (!callbackParams.get('code') || !callbackParams.get('state')) {
    return `${isGoogleCallback ? 'Google' : 'GitHub'} OAuth callback did not include a code and state.`
  }

  return ''
}

function App() {
  const [isDarkMode, setIsDarkMode] = useState(getSavedTheme)
  const [isRetrieving, setIsRetrieving] = useState(false)
  const [authenticationError, setAuthenticationError] = useState(getAuthenticationCallbackError)
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('chat')
  const [hasOpenedPdfConverter, setHasOpenedPdfConverter] = useState(false)
  const [hasOpenedDocxConverter, setHasOpenedDocxConverter] = useState(false)

  useEffect(() => {
    const callbackParams = new URLSearchParams(window.location.search)
    const code = callbackParams.get('code')
    const state = callbackParams.get('state')
    const isGoogleDriveCallback = window.location.pathname.endsWith('/callback/google')

    if (isGoogleDriveCallback) {
      const callbackError = callbackParams.get('error_description') ?? callbackParams.get('error')
      window.history.replaceState({}, document.title, window.location.pathname)
      if (callbackError || !code || !state) return

      const completeGoogleDriveAuthentication = async () => {
        let mcpClient: Awaited<ReturnType<typeof createGoogleDriveMcpClient>> | undefined
        try {
          logger.info('Google Drive callback handling started')
          mcpClient = await createGoogleDriveMcpClient()
          await mcpClient.completeAuthentication(code, state)
          window.dispatchEvent(new Event('google-drive-connection-changed'))
          logger.info('Google Drive callback handling succeeded')
        } catch (error) {
          logger.error('Google Drive callback handling failed', error)
          setAuthenticationError(error instanceof Error ? error.message : 'Google Drive authentication callback failed.')
        } finally {
          await mcpClient?.close()
        }
      }

      void completeGoogleDriveAuthentication()
      return
    }

    if (!code || !state) return

    window.history.replaceState({}, document.title, window.location.pathname)

    const completeGithubAuthentication = async () => {
      let mcpClient: Awaited<ReturnType<typeof createGithubMcpClient>> | undefined

      try {
        logger.info('GitHub callback handling started')
        mcpClient = await createGithubMcpClient()
        await mcpClient.callTool('github_callback', { code, state })
        window.dispatchEvent(new Event('github-connection-changed'))
        logger.info('GitHub callback handling succeeded')
      } catch (error) {
        logger.error('GitHub callback handling failed', error)
        setAuthenticationError(error instanceof Error ? error.message : 'GitHub authentication callback failed.')
      } finally {
        await mcpClient?.close()
      }
    }

    void completeGithubAuthentication()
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
    if (mode === 'docx-to-markdown') setHasOpenedDocxConverter(true)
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
        <header className="app-intro">
          <span className="app-eyebrow">
            {workspaceMode === 'chat'
              ? 'Connected knowledge workspace'
              : workspaceMode === 'pdf-to-markdown'
                ? 'PDF conversion workspace'
                : 'DOCX conversion workspace'}
          </span>
          <h1>
            {workspaceMode === 'chat'
              ? 'Ask better questions of your sources.'
              : workspaceMode === 'pdf-to-markdown'
                ? 'Convert PDFs to Markdown.'
                : 'Convert DOCX to Markdown.'}
          </h1>
          <p>
            {workspaceMode === 'chat'
              ? 'Connect a source, retrieve context, and keep the conversation moving.'
              : workspaceMode === 'pdf-to-markdown'
                ? 'Extract selectable text and recognize scanned pages with English OCR.'
                : 'Convert Word document formatting to Markdown in your browser.'}
          </p>
        </header>

        <div className="workspace-views">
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
        </div>
      </main>

      <Footer />
    </div>
  )
}

export default App
