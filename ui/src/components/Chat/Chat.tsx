import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import ReactMarkdown from 'react-markdown'
import { createGitHubMcpClient } from '../../client/client'
import type { SourceCitation } from '../../client/clients/github-mcp-client'
import { logger } from '../../client/logger'
import './Chat.css'

type ChatMessage = {
  id: number
  sender: 'user' | 'bot'
  text: string
  time: string
  sources?: SourceCitation[]
  isWelcome?: boolean
}

type ChatProps = {
  isRetrieving: boolean
}

type ConversationExportFormat = 'markdown' | 'json' | 'pdf' | 'docx'

const MAX_CHAT_QUERY_CHARS = 4_000

const PROMPT_PRESETS = [
  {
    label: 'Summarize',
    prompt: 'Summarize the retrieved context, highlighting the main points and key takeaways.',
  },
  {
    label: 'Explain simply',
    prompt: 'Explain the retrieved context as if I am a beginner, using simple language and examples.',
  },
  {
    label: 'Create study guide',
    prompt: 'Create a study guide from the retrieved context with key concepts, questions, and answers.',
  },
  {
    label: 'Find risks',
    prompt: 'Review the retrieved context and identify risks, assumptions, uncertainties, and gaps.',
  },
  {
    label: 'Interview questions',
    prompt: 'Generate interview questions based on the retrieved context, with concise answers.',
  },
  {
    label: 'Compare documents',
    prompt: 'Compare the selected documents, identifying similarities, differences, and contradictions.',
  },
] as const

function getSourceUrl(sourceUrl?: string): string | undefined {
  if (!sourceUrl) return undefined
  try {
    const url = new URL(sourceUrl)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function getSourceName(source: SourceCitation): string {
  return source.filePath || source.repositoryFullName || 'Indexed source'
}

function getSourceOrigin(source: SourceCitation): string {
  if (source.sourceType === 'github') return 'GitHub'
  if (source.sourceType === 'google-drive') return 'Google Drive'
  if (source.sourceType === 'local') return 'Local'
  return source.repositoryFullName || 'Indexed source'
}

function getSourceLabel(source: SourceCitation): string {
  const sourceName = getSourceName(source)
  const sourceOrigin = getSourceOrigin(source)
  return `${sourceName} · ${sourceOrigin}${typeof source.chunkIndex === 'number' ? ` · chunk ${source.chunkIndex + 1}` : ''}`
}

function escapeMarkdownLinkText(text: string): string {
  return text.replace(/([[\]])/g, '\\$1')
}

function getExportableMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.filter((message) => !message.isWelcome)
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = window.document.createElement('a')
  link.href = url
  link.download = fileName
  window.document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function createConversationMarkdown(messages: ChatMessage[]): string {
  const lines = [
    '# Context Chat Conversation',
    '',
    `Exported: ${new Date().toLocaleString()}`,
    '',
  ]

  for (const message of getExportableMessages(messages)) {
    lines.push(`## ${message.sender === 'user' ? 'User' : 'Assistant'} — ${message.time}`, '', message.text, '')
    if (message.sources && message.sources.length > 0) {
      lines.push('### Sources', '')
      for (const source of message.sources) {
        const sourceUrl = getSourceUrl(source.sourceUrl)
        const label = escapeMarkdownLinkText(getSourceLabel(source))
        lines.push(sourceUrl ? `- [${label}](<${sourceUrl}>)` : `- ${label}`)
      }
      lines.push('')
    }
  }

  return lines.join('\n')
}

function Chat({ isRetrieving }: ChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 1,
      sender: 'bot',
      text: 'Hello! Type a message and press Send to start chatting.',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isWelcome: true,
    },
  ])
  const [inputValue, setInputValue] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [exportFormat, setExportFormat] = useState<ConversationExportFormat>('markdown')
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const isSendingRef = useRef(false)
  const nextMessageIdRef = useRef(2)
  const hasConversation = messages.some((message) => !message.isWelcome)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = inputValue.trim()
    if (!trimmed || isRetrieving || isSendingRef.current) return

    isSendingRef.current = true
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const userMessageId = nextMessageIdRef.current
    nextMessageIdRef.current += 1
    setMessages((previous) => [
      ...previous,
      { id: userMessageId, sender: 'user', text: trimmed, time: timestamp },
    ])
    setInputValue('')
    setIsSending(true)
    logger.info('Chat action triggered')

    let mcpClient: Awaited<ReturnType<typeof createGitHubMcpClient>> | undefined
    try {
      mcpClient = await createGitHubMcpClient()
      const result = await mcpClient.askLocalModel(trimmed)
      const botMessageId = nextMessageIdRef.current
      nextMessageIdRef.current += 1
      setMessages((previous) => [
        ...previous,
        {
          id: botMessageId,
          sender: 'bot',
          text: result.answer,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          sources: result.sources,
        },
      ])
      logger.info('Chat action succeeded')
    } catch (error) {
      logger.error('Chat action failed', error)
      const botMessageId = nextMessageIdRef.current
      nextMessageIdRef.current += 1
      setMessages((previous) => [
        ...previous,
        {
          id: botMessageId,
          sender: 'bot',
          text: error instanceof Error ? error.message : 'Unable to reach the local model.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ])
    } finally {
      await mcpClient?.close()
      isSendingRef.current = false
      setIsSending(false)
    }

  }

  const handleExport = async () => {
    if (isExporting || !hasConversation) return

    setIsExporting(true)
    setExportError('')
    const baseName = `context-chat-conversation-${new Date().toISOString().slice(0, 10)}`

    try {
      let blob: Blob
      let extension: ConversationExportFormat

      if (exportFormat === 'json') {
        const exportableMessages = getExportableMessages(messages).map((message) => ({
          id: message.id,
          sender: message.sender,
          text: message.text,
          time: message.time,
          ...(message.sources ? { sources: message.sources } : {}),
        }))
        blob = new Blob([
          JSON.stringify({
            exportedAt: new Date().toISOString(),
            messages: exportableMessages,
          }, null, 2),
        ], { type: 'application/json;charset=utf-8' })
        extension = 'json'
      } else {
        const markdown = createConversationMarkdown(messages)
        if (exportFormat === 'markdown') {
          blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
          extension = 'markdown'
        } else {
          const conversionModule = await import('../MarkdownToDocument/MarkdownToDocument')
          blob = exportFormat === 'pdf'
            ? await conversionModule.createPdf(markdown, 'Context Chat Conversation')
            : await conversionModule.createDocx(markdown, 'Context Chat Conversation')
          extension = exportFormat
        }
      }

      downloadBlob(blob, `${baseName}.${extension}`)
      logger.info('Conversation export succeeded', { format: exportFormat })
    } catch (error) {
      logger.error('Conversation export failed', error)
      setExportError(error instanceof Error ? error.message : 'Unable to export the conversation.')
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <section className="chat-app">
      <div className="chat-header">
        <div>
          <h2>Chat Interface</h2>
          <p>Send a message to see the conversation flow.</p>
        </div>
        <div className="conversation-export">
          <label htmlFor="conversation-export-format">Export</label>
          <select
            id="conversation-export-format"
            value={exportFormat}
            onChange={(event) => {
              setExportFormat(event.target.value as ConversationExportFormat)
              setExportError('')
            }}
            disabled={isExporting}
          >
            <option value="markdown">Markdown</option>
            <option value="json">JSON</option>
            <option value="pdf">PDF</option>
            <option value="docx">DOCX</option>
          </select>
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={isExporting || !hasConversation}
            title={hasConversation ? undefined : 'Send a message before exporting'}
          >
            {isExporting ? 'Exporting...' : 'Download'}
          </button>
        </div>
        {exportError && <p className="conversation-export-error" role="alert">{exportError}</p>}
      </div>

      <div className="chat-window">
        <ul className="message-list" aria-live="polite">
          {messages.map((message) => (
            <li key={message.id} className={`message ${message.sender}`}>
              <div className="message-bubble">
                {message.sender === 'bot' ? <div className="message-markdown"><ReactMarkdown>{message.text}</ReactMarkdown></div> : <span>{message.text}</span>}
                {message.sources && message.sources.length > 0 && (
                  <div className="source-citations" aria-label="Sources">
                    <span className="source-citations-heading">Sources</span>
                    <ul>
                      {message.sources.map((source, index) => {
                        const sourceUrl = getSourceUrl(source.sourceUrl)
                        const sourceLabel = getSourceLabel(source)
                        return (
                          <li key={`${sourceUrl ?? getSourceName(source)}-${source.chunkIndex ?? index}-${index}`}>
                            {sourceUrl ? (
                              <a href={sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${sourceLabel}`}>
                                {sourceLabel}
                              </a>
                            ) : (
                              <span>{sourceLabel}</span>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
                <time>{message.time}</time>
              </div>
            </li>
          ))}
        </ul>
        <div ref={messagesEndRef} />
      </div>

      <form className="chat-composer" onSubmit={handleSend}>
        <div className="prompt-presets" aria-label="Prompt presets">
          <span className="prompt-presets-label">Prompt presets</span>
          <div className="prompt-presets-list">
            {PROMPT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="prompt-preset"
                disabled={isSending || isRetrieving}
                onClick={() => {
                  setInputValue(preset.prompt)
                  inputRef.current?.focus()
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
        <div className="chat-input-row">
          <input
            ref={inputRef}
            aria-label="Type a message"
            className="chat-input"
            value={inputValue}
            onChange={(event) => setInputValue(event.target.value)}
            maxLength={MAX_CHAT_QUERY_CHARS}
            placeholder={isRetrieving ? 'Waiting for context retrieval...' : isSending ? 'Waiting for the local model...' : 'Type your message...'}
            disabled={isSending || isRetrieving}
          />
          <button type="submit" className="chat-send-button" disabled={isSending || isRetrieving}>Send</button>
        </div>
      </form>
    </section>
  )
}

export default Chat
