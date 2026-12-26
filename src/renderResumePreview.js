import { getDocument, GlobalWorkerOptions, TextLayer } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { createResumePdfArtifact } from './createResumePdf'

GlobalWorkerOptions.workerSrc = workerUrl

function addLinks(sheet, viewport, annotations, labels) {
  for (const [index, { url, rect }] of annotations.entries()) {
    if (!url) continue
    const [left, bottom, right, top] = rect
    const [x1, y1] = viewport.convertToViewportPoint(left, top)
    const [x2, y2] = viewport.convertToViewportPoint(right, bottom)
    const link = document.createElement('a')
    link.className = 'resume-preview-link'
    link.href = url
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.setAttribute('aria-label', labels[index] || url)
    Object.assign(link.style, {
      left: Math.min(x1, x2) / viewport.width * 100 + '%',
      top: Math.min(y1, y2) / viewport.height * 100 + '%',
      width: Math.abs(x2 - x1) / viewport.width * 100 + '%',
      height: Math.abs(y2 - y1) / viewport.height * 100 + '%',
    })
    sheet.append(link)
  }
}

export async function renderResumePreview(profile, signal) {
  signal.throwIfAborted()
  const { pdf, linkLabels } = await createResumePdfArtifact(profile)
  signal.throwIfAborted()
  const data = new Uint8Array(await pdf.arrayBuffer())
  signal.throwIfAborted()
  const task = getDocument({ data, useSystemFonts: false })
  const stop = () => { void task.destroy().catch(() => {}) }
  signal.addEventListener('abort', stop, { once: true })
  try {
    const documentProxy = await task.promise
    const content = document.createDocumentFragment()
    for (let number = 1; number <= documentProxy.numPages; number += 1) {
      signal.throwIfAborted()
      const page = await documentProxy.getPage(number)
      const viewport = page.getViewport({ scale: 1 })
      const raster = page.getViewport({ scale: 2 })
      const sheet = document.createElement('div')
      sheet.className = 'resume-preview-page'
      sheet.setAttribute('role', 'group')
      sheet.setAttribute('aria-label', 'Page ' + number)
      sheet.style.setProperty('--pdf-page-width', viewport.width + 'px')
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(raster.width)
      canvas.height = Math.ceil(raster.height)
      canvas.setAttribute('aria-hidden', 'true')
      const text = document.createElement('div')
      text.className = 'textLayer'
      sheet.append(canvas, text)
      const textLayer = new TextLayer({ container: text, viewport, textContentSource: page.streamTextContent() })
      const render = page.render({ canvas, viewport: raster })
      const cancelPage = () => {
        render.cancel()
        textLayer.cancel()
      }
      signal.addEventListener('abort', cancelPage, { once: true })
      try {
        const [,, annotations] = await Promise.all([render.promise, textLayer.render(), page.getAnnotations()])
        addLinks(sheet, viewport, annotations, linkLabels[number - 1])
      } finally {
        signal.removeEventListener('abort', cancelPage)
      }
      content.append(sheet)
    }
    return { pdf, content }
  } catch (error) {
    signal.removeEventListener('abort', stop)
    if (!signal.aborted) await task.destroy()
    throw error
  }
}
