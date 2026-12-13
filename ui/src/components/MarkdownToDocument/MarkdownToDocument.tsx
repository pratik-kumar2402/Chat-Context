import { useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import ReactMarkdown from 'react-markdown'
import type { Token, Tokens } from 'marked'
import type { jsPDF as JsPdf } from 'jspdf'
import { logger } from '../../client/logger'
import '../PdfToMarkdown/PdfToMarkdown.css'

type MarkdownToDocumentProps = {
  format: 'pdf' | 'docx'
}

function sanitizeFileName(fileName: string): string {
  return fileName.replace(/\.(?:md|markdown)$/i, '').replace(/[<>:"/\\|?*]/g, '_').trim() || 'converted'
}

function inlineText(tokens: readonly Token[]): string {
  return tokens.map((token) => {
    if (token.type === 'br') return '\n'
    if ('tokens' in token && Array.isArray(token.tokens)) return inlineText(token.tokens)
    if ('text' in token && typeof token.text === 'string') return token.text
    return ''
  }).join('')
}

const EMOJI_PATTERN = /(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?)*)|(?:\p{Regional_Indicator}{2})|(?:[#*0-9]\uFE0F?\u20E3)/u

function hasEmoji(text: string): boolean {
  return EMOJI_PATTERN.test(text)
}

function drawTextLine(
  document: JsPdf,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  style: 'normal' | 'bold' | 'italic' | 'bolditalic',
  maxWidth: number,
  lineHeight: number,
) {
  if (!hasEmoji(text)) {
    document.text(text, x, y)
    return
  }

  const scale = 2
  const canvas = window.document.createElement('canvas')
  canvas.width = Math.ceil(maxWidth * scale)
  canvas.height = Math.ceil(lineHeight * scale)
  const context = canvas.getContext('2d')
  if (!context) {
    document.text(text.replace(EMOJI_PATTERN, ''), x, y)
    return
  }

  context.scale(scale, scale)
  context.fillStyle = '#1c2f3f'
  context.textBaseline = 'top'
  const weight = style === 'bold' || style === 'bolditalic' ? '700' : '400'
  const fontStyle = style === 'italic' || style === 'bolditalic' ? 'italic' : 'normal'
  context.font = `${fontStyle} ${weight} ${fontSize * (4 / 3)}px "Segoe UI Emoji", "Noto Color Emoji", "Apple Color Emoji", sans-serif`
  context.fillText(text, 0, 0, maxWidth)
  document.addImage(canvas.toDataURL('image/png'), 'PNG', x, y - fontSize, maxWidth, lineHeight)
}

// eslint-disable-next-line react-refresh/only-export-components
export async function createPdf(markdown: string, title: string): Promise<Blob> {
  const [{ lexer }, { jsPDF }] = await Promise.all([import('marked'), import('jspdf')])
  const document = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
  const pageWidth = document.internal.pageSize.getWidth()
  const pageHeight = document.internal.pageSize.getHeight()
  const margin = 54
  const maxWidth = pageWidth - margin * 2
  let y = margin

  document.setProperties({ title })

  const ensureSpace = (height: number) => {
    if (y + height <= pageHeight - margin) return
    document.addPage()
    y = margin
  }

  const writeText = (
    text: string,
    fontSize: number,
    style: 'normal' | 'bold' | 'italic' | 'bolditalic',
    spacingAfter: number,
  ) => {
    document.setFont('helvetica', style)
    document.setFontSize(fontSize)
    document.setTextColor(28, 47, 63)
    const lines = document.splitTextToSize(text, maxWidth) as string[]
    const lineHeight = fontSize * 1.45
    ensureSpace(lines.length * lineHeight)
    lines.forEach((line) => {
      drawTextLine(document, line, margin, y, fontSize, style, maxWidth, lineHeight)
      y += lineHeight
    })
    y += spacingAfter
  }

  const writeHeading = (text: string, depth: number) => {
    const fontSize = Math.max(12, 22 - depth * 2)
    writeText(text, fontSize, 'bold', 12)
  }

  const tokens = lexer(markdown)
  for (const token of tokens) {
    switch (token.type) {
      case 'heading':
        writeHeading(inlineText(token.tokens ?? []), (token as Tokens.Heading).depth)
        break
      case 'paragraph':
        writeText(inlineText(token.tokens ?? []), 11, 'normal', 10)
        break
      case 'list': {
        const listToken = token as Tokens.List
        listToken.items.forEach((item, index) => {
          const prefix = listToken.ordered ? `${index + 1}. ` : '- '
          writeText(`${prefix}${inlineText(item.tokens ?? [])}`, 11, 'normal', 5)
        })
        y += 5
        break
      }
      case 'code': {
        document.setFont('courier', 'normal')
        document.setFontSize(9)
        document.setTextColor(28, 47, 63)
        const codeLines = document.splitTextToSize(token.text, maxWidth) as string[]
        const codeHeight = codeLines.length * 12 + 12
        ensureSpace(codeHeight)
        document.setFillColor(242, 245, 247)
        document.rect(margin - 6, y - 9, maxWidth + 12, codeHeight, 'F')
        codeLines.forEach((line) => {
          drawTextLine(document, line, margin, y, 9, 'normal', maxWidth, 12)
          y += 12
        })
        y += 16
        break
      }
      case 'blockquote':
        writeText(`> ${inlineText(token.tokens ?? [])}`, 11, 'italic', 10)
        break
      case 'table': {
        const tableToken = token as Tokens.Table
        const rows = [tableToken.header, ...tableToken.rows]
        rows.forEach((row) => {
          writeText(row.map((cell) => inlineText(cell.tokens ?? [])).join(' | '), 10, 'normal', 5)
        })
        y += 8
        break
      }
      case 'hr':
        ensureSpace(16)
        document.setDrawColor(190, 200, 208)
        document.line(margin, y, pageWidth - margin, y)
        y += 16
        break
      case 'html':
        writeText(token.text.replace(/<[^>]*>/g, ''), 11, 'normal', 10)
        break
    }
  }

  return document.output('blob')
}

// eslint-disable-next-line react-refresh/only-export-components
export async function createDocx(markdown: string, title: string): Promise<Blob> {
  const [{ lexer }, docx] = await Promise.all([import('marked'), import('docx')])
  const {
    Document,
    HeadingLevel,
    Packer,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = docx

  const inlineRuns = (
    tokens: readonly Token[],
    emphasis: { bold?: boolean; italics?: boolean } = {},
  ): InstanceType<typeof TextRun>[] => {
    const runs: InstanceType<typeof TextRun>[] = []
    for (const token of tokens) {
      if (token.type === 'strong') {
        runs.push(...inlineRuns(token.tokens ?? [], { ...emphasis, bold: true }))
      } else if (token.type === 'em') {
        runs.push(...inlineRuns(token.tokens ?? [], { ...emphasis, italics: true }))
      } else if (token.type === 'codespan') {
        runs.push(new TextRun({ text: token.text, font: 'Courier New', ...emphasis }))
      } else if (token.type === 'br') {
        runs.push(new TextRun({ text: '', break: 1 }))
      } else if (token.type === 'link') {
        runs.push(...inlineRuns(token.tokens ?? [], emphasis))
      } else if (token.type === 'image') {
        runs.push(new TextRun({ text: token.text, ...emphasis }))
      } else if ('tokens' in token && Array.isArray(token.tokens)) {
        runs.push(...inlineRuns(token.tokens, emphasis))
      } else if ('text' in token && typeof token.text === 'string') {
        runs.push(new TextRun({ text: token.text, ...emphasis }))
      }
    }
    return runs
  }

  const children: InstanceType<typeof Paragraph | typeof Table>[] = []
  for (const token of lexer(markdown)) {
    if (token.type === 'heading') {
      const headingToken = token as Tokens.Heading
      const headingLevels = [
        HeadingLevel.HEADING_1,
        HeadingLevel.HEADING_2,
        HeadingLevel.HEADING_3,
        HeadingLevel.HEADING_4,
        HeadingLevel.HEADING_5,
        HeadingLevel.HEADING_6,
      ]
      children.push(new Paragraph({
        heading: headingLevels[headingToken.depth - 1],
        children: inlineRuns(headingToken.tokens ?? []),
      }))
    } else if (token.type === 'paragraph') {
      const paragraphToken = token as Tokens.Paragraph
      children.push(new Paragraph({ children: inlineRuns(paragraphToken.tokens ?? []), spacing: { after: 160 } }))
    } else if (token.type === 'list') {
      const listToken = token as Tokens.List
      listToken.items.forEach((item, index) => {
        const prefix = listToken.ordered ? `${index + 1}. ` : '- '
        children.push(new Paragraph({
          children: [new TextRun(prefix), ...inlineRuns(item.tokens ?? [])],
          indent: { left: 360, hanging: 180 },
          spacing: { after: 80 },
        }))
      })
    } else if (token.type === 'code') {
      children.push(new Paragraph({
        children: [new TextRun({ text: token.text, font: 'Courier New', size: 18 })],
        shading: { fill: 'F2F2F7' },
        spacing: { after: 160 },
      }))
    } else if (token.type === 'blockquote') {
      const blockquoteToken = token as Tokens.Blockquote
      children.push(new Paragraph({
        children: inlineRuns(blockquoteToken.tokens ?? []),
        indent: { left: 720 },
        border: { left: { color: 'B8C4CE', size: 8, style: 'single', space: 12 } },
        spacing: { after: 160 },
      }))
    } else if (token.type === 'table') {
      const tableToken = token as Tokens.Table
      const rows = [tableToken.header, ...tableToken.rows]
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: rows.map((row) => new TableRow({
          children: row.map((cell) => new TableCell({
            children: [new Paragraph({ children: inlineRuns(cell.tokens ?? []) })],
          })),
        })),
      }))
    } else if (token.type === 'hr') {
      children.push(new Paragraph({
        border: { bottom: { color: 'B8C4CE', size: 6, style: 'single', space: 1 } },
      }))
    } else if (token.type === 'html') {
      children.push(new Paragraph({
        children: [new TextRun(token.text.replace(/<[^>]*>/g, ''))],
        spacing: { after: 160 },
      }))
    }
  }

  const document = new Document({
    creator: 'Context Chat',
    title,
    sections: [{ children }],
  })
  return Packer.toBlob(document)
}

function MarkdownToDocument({ format }: MarkdownToDocumentProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [isConverting, setIsConverting] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [markdown, setMarkdown] = useState('')
  const [downloadName, setDownloadName] = useState('')
  const [outputBlob, setOutputBlob] = useState<Blob>()

  const convertFile = async (file: File | undefined) => {
    if (!file) return
    setMarkdown('')
    setOutputBlob(undefined)
    setDownloadName('')
    setError('')
    setStatus('')

    const extension = file.name.toLowerCase().match(/\.([^.]+)$/)?.[1]
    const isMarkdown = extension === 'md' || extension === 'markdown'
      || file.type === 'text/markdown'
    if (!isMarkdown) {
      setError('Choose a Markdown (.md or .markdown) file to convert.')
      return
    }

    setIsConverting(true)
    setStatus(`Reading ${file.name}…`)
    try {
      const source = await file.text()
      if (!source.trim()) throw new Error('This Markdown file is empty.')

      const title = sanitizeFileName(file.name)
      const blob = format === 'pdf'
        ? await createPdf(source, title)
        : await createDocx(source, title)
      const outputName = `${title}.${format}`

      setMarkdown(source)
      setOutputBlob(blob)
      setDownloadName(outputName)
      setStatus(`Converted Markdown to ${format.toUpperCase()}.`)
      logger.info('Markdown conversion succeeded', { format })
    } catch (conversionError) {
      logger.error('Markdown conversion failed', conversionError)
      setStatus('')
      setError(conversionError instanceof Error ? conversionError.message : 'Could not convert this Markdown file.')
    } finally {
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

  const downloadDocument = () => {
    if (!outputBlob) return
    const url = URL.createObjectURL(outputBlob)
    const link = window.document.createElement('a')
    link.href = url
    link.download = downloadName
    window.document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const outputLabel = format.toUpperCase()

  return (
    <section
      className="pdf-converter"
      aria-label={`Markdown to ${outputLabel} converter`}
    >
      <div className="pdf-converter-card">
        <div className="pdf-card-heading">
          <span className="pdf-card-kicker">Markdown converter</span>
          <h2>Choose a Markdown file</h2>
          <p>
            {format === 'pdf'
              ? 'Convert Markdown headings, lists, tables, code, and paragraphs to a PDF.'
              : 'Convert Markdown headings, emphasis, lists, tables, code, and paragraphs to a DOCX.'}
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
            id={`markdown-${format}-file-input`}
            className="pdf-file-input"
            type="file"
            accept=".md,.markdown,text/markdown,text/plain"
            onChange={handleFileChange}
            disabled={isConverting}
          />
          <label className="pdf-dropzone-label" htmlFor={`markdown-${format}-file-input`}>
            <span className="pdf-upload-icon" aria-hidden="true">↑</span>
            <strong>
              {isConverting
                ? `Converting to ${outputLabel}…`
                : `Drop a Markdown file here or browse files`}
            </strong>
            <span>Supported: .md and .markdown files</span>
          </label>
        </div>

        <div className={`pdf-conversion-status${error ? ' has-error' : ''}`} aria-live="polite">
          {isConverting && <span className="pdf-spinner" aria-hidden="true" />}
          <span>{error || status || 'Your Markdown file stays in this browser while it is converted.'}</span>
        </div>
      </div>

      <div className="pdf-output-card">
        <div className="pdf-output-heading">
          <div>
            <span className="pdf-card-kicker">{outputLabel} output</span>
            <h2>Preview</h2>
          </div>
          <button
            className="pdf-download-button"
            type="button"
            onClick={downloadDocument}
            disabled={!outputBlob || isConverting}
          >
            Download .{format}
          </button>
        </div>
        {markdown ? (
          <div className="pdf-markdown-preview">
            <ReactMarkdown>{markdown}</ReactMarkdown>
          </div>
        ) : (
          <div className="pdf-empty-preview">
            <span aria-hidden="true">↳</span>
            <p>Your Markdown preview will appear here.</p>
          </div>
        )}
      </div>
    </section>
  )
}

export default MarkdownToDocument
