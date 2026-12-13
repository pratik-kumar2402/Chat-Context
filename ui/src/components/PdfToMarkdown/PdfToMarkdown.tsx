import { useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import ReactMarkdown from 'react-markdown'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { logger } from '../../client/logger'
import './PdfToMarkdown.css'

const MIN_SELECTABLE_TEXT_LENGTH = 20
type PdfLoadingTask = ReturnType<typeof import('pdfjs-dist').getDocument>
type OcrWorker = Awaited<ReturnType<typeof import('tesseract.js').createWorker>>

type PdfTextItem = {
  str: string
  hasEOL: boolean
}

function isPdfTextItem(item: unknown): item is PdfTextItem {
  return typeof item === 'object'
    && item !== null
    && 'str' in item
    && typeof item.str === 'string'
    && 'hasEOL' in item
    && typeof item.hasEOL === 'boolean'
}

function getPageText(items: readonly unknown[]): string {
  return items
    .filter(isPdfTextItem)
    .map((item) => `${item.str}${item.hasEOL ? '\n' : ' '}`)
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function sanitizeFileName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]/g, '_').trim() || 'converted'
}

async function convertDocx(file: File): Promise<{ markdown: string; warnings: string[] }> {
  const [{ convertToHtml }, { default: TurndownService }, { gfm }] = await Promise.all([
    import('mammoth'),
    import('turndown'),
    import('turndown-plugin-gfm'),
  ])
  const result = await convertToHtml({ arrayBuffer: await file.arrayBuffer() })
  const errorMessage = result.messages.find((message) => message.type === 'error')
  if (errorMessage) throw new Error(errorMessage.message)

  const converter = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
  })
  converter.use(gfm)
  const markdown = converter.turndown(result.value).trim()
  if (!markdown) throw new Error('This DOCX file did not contain text that could be converted.')

  return {
    markdown,
    warnings: result.messages
      .filter((message) => message.type === 'warning')
      .map((message) => message.message),
  }
}

type PdfToMarkdownProps = {
  format: 'pdf' | 'docx'
}

function PdfToMarkdown({ format }: PdfToMarkdownProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [isConverting, setIsConverting] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [markdown, setMarkdown] = useState('')
  const [downloadName, setDownloadName] = useState('')

  const convertFile = async (file: File | undefined) => {
    if (!file) return
    setMarkdown('')
    setDownloadName('')
    setError('')
    setStatus('')
    const extension = file.name.toLowerCase().match(/\.([^.]+)$/)?.[1]
    if (format === 'docx' && (extension === 'doc' || (!extension && file.type === 'application/msword'))) {
      setError('Legacy .doc files are not supported in browser mode. Save or export this file as .docx and try again.')
      return
    }

    const isPdf = extension === 'pdf' || file.type === 'application/pdf'
    const isDocx = extension === 'docx'
      || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    if ((format === 'pdf' && !isPdf) || (format === 'docx' && !isDocx)) {
      setError(format === 'pdf' ? 'Choose a PDF file to convert.' : 'Choose a DOCX file to convert.')
      return
    }

    setStatus(format === 'pdf' ? 'Opening PDF…' : 'Reading Word document…')
    setIsConverting(true)

    let ocrWorker: OcrWorker | undefined
    let loadingTask: PdfLoadingTask | undefined
    let pdfDocument: PDFDocumentProxy | undefined
    try {
      if (format === 'docx') {
        const result = await convertDocx(file)
        const title = sanitizeFileName(file.name)
        setMarkdown(`# ${title}\n\n${result.markdown}`)
        setDownloadName(`${title}.md`)
        setStatus(result.warnings.length
          ? 'Converted with formatting warnings; some Word features may not carry over.'
          : 'Converted Word document.')
        if (result.warnings.length) {
          logger.warn('DOCX conversion completed with warnings', { warnings: result.warnings })
        }
        logger.info('DOCX conversion succeeded', { warnings: result.warnings.length })
        return
      }

      const [{ getDocument, GlobalWorkerOptions }, pdfWorker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ])
      GlobalWorkerOptions.workerSrc = `${pdfWorker.default}?v=pdfjs-6.5.438`

      const data = new Uint8Array(await file.arrayBuffer())
      loadingTask = getDocument({ data })
      pdfDocument = await loadingTask.promise
      const pages: string[] = []

      for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
        setStatus(`Reading page ${pageNumber} of ${pdfDocument.numPages}…`)
        const page = await pdfDocument.getPage(pageNumber)
        const textContent = await page.getTextContent()
        let pageText = getPageText(textContent.items)

        if (pageText.replace(/\s/g, '').length < MIN_SELECTABLE_TEXT_LENGTH) {
          setStatus(`Recognizing scanned page ${pageNumber} of ${pdfDocument.numPages}…`)
          if (!ocrWorker) {
            const { createWorker } = await import('tesseract.js')
            ocrWorker = await createWorker('eng')
          }

          const viewport = page.getViewport({ scale: 1.5 })
          const canvas = window.document.createElement('canvas')
          const context = canvas.getContext('2d')
          if (!context) {
            throw new Error(`Could not prepare page ${pageNumber} for OCR.`)
          }
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)

          await page.render({ canvas, canvasContext: context, viewport }).promise
          const { data: ocrResult } = await ocrWorker.recognize(canvas)
          const recognizedText = ocrResult.text.trim()
          pageText = recognizedText || pageText
          canvas.width = 0
          canvas.height = 0
        }

        pages.push(pageText || '*No text could be recognized on this page.*')
      }

      const title = sanitizeFileName(file.name)
      setMarkdown(`# ${title}\n\n${pages.map((page, index) => `## Page ${index + 1}\n\n${page}`).join('\n\n')}`)
      setDownloadName(`${title}.md`)
      setStatus(`Converted ${pdfDocument.numPages} page${pdfDocument.numPages === 1 ? '' : 's'}.`)
      logger.info('PDF conversion succeeded', { pages: pdfDocument.numPages })
    } catch (conversionError) {
      logger.error('Document conversion failed', conversionError)
      setStatus('')
      setError(conversionError instanceof Error ? conversionError.message : 'Could not convert this document.')
    } finally {
      await ocrWorker?.terminate()
      await loadingTask?.destroy()
      setIsConverting(false)
    }
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    void convertFile(file)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    if (!isConverting) void convertFile(event.dataTransfer.files[0])
  }

  const downloadMarkdown = () => {
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
    const link = window.document.createElement('a')
    link.href = url
    link.download = downloadName
    window.document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <section
      className="pdf-converter"
      aria-label={format === 'pdf' ? 'PDF to Markdown converter' : 'DOCX to Markdown converter'}
    >
      <div className="pdf-converter-card">
        <div className="pdf-card-heading">
          <span className="pdf-card-kicker">{format === 'pdf' ? 'PDF converter' : 'DOCX converter'}</span>
          <h2>Choose a {format === 'pdf' ? 'PDF' : 'DOCX'} file</h2>
          <p>
            {format === 'pdf'
              ? 'PDF text is extracted directly, with English OCR for scanned pages.'
              : 'DOCX headings, lists, tables, and other formatting are preserved where possible.'}
          </p>
        </div>

        <div
          className={`pdf-dropzone${isDragging ? ' is-dragging' : ''}${isConverting ? ' is-disabled' : ''}`}
          onDragOver={(event) => {
            event.preventDefault()
            if (!isConverting) setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
        >
          <input
            id={`${format}-file-input`}
            className="pdf-file-input"
            type="file"
            accept={format === 'pdf'
              ? '.pdf,application/pdf'
              : '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'}
            onChange={handleFileChange}
            disabled={isConverting}
          />
          <label className="pdf-dropzone-label" htmlFor={`${format}-file-input`}>
            <span className="pdf-upload-icon" aria-hidden="true">↑</span>
            <strong>
              {isConverting
                ? `Converting your ${format.toUpperCase()}…`
                : `Drop a ${format.toUpperCase()} file here or browse files`}
            </strong>
            <span>Supported: {format.toUpperCase()} files</span>
          </label>
        </div>

        <div className={`pdf-conversion-status${error ? ' has-error' : ''}`} aria-live="polite">
          {isConverting && <span className="pdf-spinner" aria-hidden="true" />}
          <span>
            {error || status || `Your ${format.toUpperCase()} file stays in this browser while it is converted.`}
          </span>
        </div>
      </div>

      <div className="pdf-output-card">
        <div className="pdf-output-heading">
          <div>
            <span className="pdf-card-kicker">Markdown output</span>
            <h2>Preview</h2>
          </div>
          <button
            className="pdf-download-button"
            type="button"
            onClick={downloadMarkdown}
            disabled={!markdown || isConverting}
          >
            Download .md
          </button>
        </div>
        {markdown ? (
          <div className="pdf-markdown-preview">
            <ReactMarkdown>{markdown}</ReactMarkdown>
          </div>
        ) : (
          <div className="pdf-empty-preview">
            <span aria-hidden="true">↳</span>
            <p>Your converted Markdown will appear here.</p>
          </div>
        )}
      </div>
    </section>
  )
}

export default PdfToMarkdown
