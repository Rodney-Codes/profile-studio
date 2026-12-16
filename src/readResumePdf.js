import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { isDateRange, parseResumeLines } from './resumeImport.js'

GlobalWorkerOptions.workerSrc = workerUrl

const maxBytes = 10 * 1024 * 1024
const maxPages = 15

function pageLines(items, annotations, viewport) {
  const pieces = items.filter(item => item.str?.trim()).map(item => {
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
    return { text: item.str, x, y, end: x + item.width, size: item.height || 10, font: item.fontName }
  }).sort((a, b) => a.y - b.y || a.x - b.x)

  const rows = []
  for (const piece of pieces) {
    let row = rows.at(-1)
    if (!row || piece.y - row.y > 3) {
      row = { y: piece.y, pieces: [] }
      rows.push(row)
    }
    row.pieces.push(piece)
  }

  const links = annotations.filter(item => typeof item.url === 'string' && item.rect?.length === 4)
    .map(({ url, rect: [x1, y1, x2, y2] }) => ({
      url, rect: [...viewport.convertToViewportPoint(x1, y1), ...viewport.convertToViewportPoint(x2, y2)],
    }))

  function line(group, y, column = 0) {
    let text = ''
    let end = 0
    for (const piece of group) {
      if (text && !/\s$/.test(text) && !/^\s/.test(piece.text) && piece.x - end > Math.max(1, piece.size * 0.12)) text += ' '
      text += piece.text
      end = Math.max(end, piece.end)
    }
    const x = group[0].x
    const size = Math.max(...group.map(piece => piece.size))
    return { text: text.trim(), x, size, y, column, font: group[0].font, links: links.filter(({ rect: [x1, y1, x2, y2] }) =>
      Math.max(x1, x2) >= x && Math.min(x1, x2) <= end &&
      Math.min(y1, y2) < y && Math.max(y1, y2) >= y - size).map(link => link.url) }
  }

  const ordered = rows.map(row => row.pieces.sort((a, b) => a.x - b.x))
  const starts = []
  for (const group of ordered) {
    for (let i = 1; i < group.length; i += 1) {
      const right = group.slice(i).map(piece => piece.text).join(' ')
      if (group[i].x - group[i - 1].end > 24 && group[i].x > viewport.width * 0.25 &&
          group[i].x < viewport.width * 0.78 && right.split(/\s+/).length > 1 && !isDateRange(right)) {
        starts.push(group[i].x)
        break
      }
    }
  }
  const rightStart = starts.find(x => starts.filter(start => Math.abs(x - start) < 12).length >= 3)
  if (rightStart === undefined) {
    return { lines: ordered.map((group, index) => line(group, rows[index].y)), columns: false }
  }

  const header = []
  const left = []
  const right = []
  let inColumns = false
  ordered.forEach((group, index) => {
    const split = group.findIndex(piece => piece.x >= rightStart - 12)
    if (split > 0 && group[split].x - group[split - 1].end > 16) inColumns = true
    const y = rows[index].y
    if (!inColumns) header.push(line(group, y))
    else if (split <= 0) (split === 0 ? right : left).push(line(group, y, split === 0 ? 1 : 0))
    else {
      left.push(line(group.slice(0, split), y))
      right.push(line(group.slice(split), y, 1))
    }
  })
  return { lines: [...header, ...left, ...right], columns: true }
}

export async function readResumePdf(file, signal) {
  if (!/\.pdf$/i.test(file.name) || !file.size) throw new Error('Choose a non-empty PDF file.')
  if (file.size > maxBytes) throw new Error('Choose a PDF that is 10 MB or smaller.')
  // Only bytes are passed to PDF.js. There is no document URL, upload or render step.
  const bytes = new Uint8Array(await file.arrayBuffer())
  const deadline = AbortSignal.timeout(25_000)
  const operation = AbortSignal.any([signal, deadline])
  let task
  let cleanup
  const destroy = () => cleanup ??= task?.destroy()
  const cancel = () => { void destroy()?.catch(() => {}) }
  try {
    operation.throwIfAborted()
    task = getDocument({ data: bytes, useWorkerFetch: false, useWasm: false, useSystemFonts: false, verbosity: 0 })
    operation.addEventListener('abort', cancel, { once: true })
    const pdf = await task.promise
    if (pdf.numPages > maxPages) throw new Error('Choose a resume with 15 pages or fewer.')
    const lines = []
    let columns = false
    let emptyPages = 0
    for (let number = 1; number <= pdf.numPages; number += 1) {
      operation.throwIfAborted()
      const page = await pdf.getPage(number)
      const [content, annotations] = await Promise.all([page.getTextContent(), page.getAnnotations()])
      const layout = pageLines(content.items, annotations, page.getViewport({ scale: 1 }))
      if (!layout.lines.length) emptyPages += 1
      lines.push(...layout.lines.map(line => ({ ...line, page: number })))
      columns ||= layout.columns
      page.cleanup()
    }
    if (!lines.length) throw new Error('This PDF has no selectable text. Choose a text-based copy of your resume.')
    const result = parseResumeLines(lines)
    if (columns) result.warnings.push('This PDF appears to use columns. Check the order of the imported sections.')
    if (emptyPages) result.warnings.push('Some pages had no selectable text and were skipped.')
    return result
  } catch (error) {
    if (signal.aborted) throw signal.reason
    if (deadline.aborted) throw new Error('Reading this PDF took too long. Choose a smaller text-based PDF.')
    if (error.name === 'PasswordException') throw new Error('Choose a PDF without password protection.')
    if (['InvalidPDFException', 'UnknownErrorException', 'FormatError'].includes(error.name) || /PDF worker|workerSrc|Worker was/i.test(error.message)) {
      throw new Error('This PDF could not be read. Try exporting a fresh text-based copy.')
    }
    throw error
  } finally {
    operation.removeEventListener('abort', cancel)
    try { await destroy() } catch { /* The worker may already have been terminated. */ }
    if (bytes.byteLength) bytes.fill(0)
  }
}
