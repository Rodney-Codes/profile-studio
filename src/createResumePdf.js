import { jsPDF } from 'jspdf'
import { resumeDocument } from './templates'
import { resumeMargins } from './resumeFormatSettings'
import { resumeFontFaces } from './resumeFonts'

const points = 72 / 96
const pageWidth = 210 * 96 / 25.4
const pageHeight = 297 * 96 / 25.4
function fontKey({ family, weight, style }) {
  const variant = (weight === 700 ? 'Bold' : '') + (style === 'italic' ? 'Italic' : '')
  return family + '-' + (variant || 'Regular')
}
const headings = 'h1,h2,h3,h4,h5,h6'
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

async function registerFonts(pdf, runs) {
  const keys = new Set(runs.map(run => run.font))
  const caps = new Set(runs.filter(run => run.smallCaps).map(run => run.font))
  const faces = resumeFontFaces(new Set(runs.map(run => run.family)))
    .filter(face => keys.has(fontKey(face)))
  await Promise.all(faces.map(async face => {
    const response = await fetch(face.url)
    if (!response.ok) throw new Error('Could not load the resume font.')
    const bytes = new Uint8Array(await response.arrayBuffer())
    let binary = ''
    for (let start = 0; start < bytes.length; start += 8192) {
      binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
    }
    const key = fontKey(face)
    pdf.addFileToVFS(face.url, binary)
    pdf.addFont(face.url, key, 'normal', 'Identity-H')
    if (caps.has(key)) {
      const alias = key + '-small-caps'
      pdf.addFont(face.url, alias, 'normal', 'Identity-H')
      const metadata = pdf.getFont(alias, 'normal').metadata
      const glyph = metadata.characterToGlyph.bind(metadata)
      // Use capital outlines in this separate subset. jsPDF still writes the
      // original lowercase characters into its ToUnicode map.
      metadata.characterToGlyph = code => {
        const upper = String.fromCharCode(code).toUpperCase()
        return (upper.length === 1 && glyph(upper.charCodeAt(0))) || glyph(code)
      }
    }
  }))
}

function measure(document) {
  const view = document.defaultView
  const context = document.createElement('canvas').getContext('2d')
  const range = document.createRange()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const runs = []
  const marked = new Set()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement
    const block = element.closest(headings + ',p,li,.heading-fields')
    if (!block || !node.data.trim()) continue
    const css = view.getComputedStyle(element)
    const family = css.fontFamily.split(',')[0].replace(/["']/g, '').trim()
    const style = css.fontStyle === 'italic' ? 'italic' : 'normal'
    const weight = Number(css.fontWeight) >= 600 ? 700 : 400
    const size = parseFloat(css.fontSize)
    const font = fontKey({ family, style, weight })
    const smallCaps = css.fontVariantCaps === 'small-caps' && css.textTransform !== 'uppercase'
    context.font = `${style} ${weight} ${size}px "${family}"`
    const metrics = context.measureText('Hg')
    const decorations = new Set()
    for (let ancestor = element; ancestor && ancestor !== block.parentElement; ancestor = ancestor.parentElement) {
      for (const line of view.getComputedStyle(ancestor).textDecorationLine.split(' ')) decorations.add(line)
    }
    const link = element.closest('a[href]')
    const lines = []
    for (const { segment, index } of segmenter.segment(node.data)) {
      range.setStart(node, index)
      range.setEnd(node, index + segment.length)
      const { left, right, top, bottom, width } = range.getBoundingClientRect()
      if (!width) continue
      const text = css.textTransform === 'uppercase' ? segment.toUpperCase() : segment
      let line = lines.at(-1)
      if (!line || line.top !== top) {
        line = { left, right, top, bottom, spans: [] }
        lines.push(line)
      }
      line.right = Math.max(line.right, right)
      const reduced = smallCaps && /\p{Ll}/u.test(text) && text.toUpperCase().length === text.length
      const last = line.spans.at(-1)
      if (last && last.reduced === reduced && !(last.text.endsWith(' ') && text.trim())) {
        last.text += text
        last.right = right
      } else {
        line.spans.push({ text, left, right, reduced })
      }
    }
    for (const line of lines) {
      const baseline = (line.top + line.bottom + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
      const run = { ...line, baseline, block, family, font, size, smallCaps, color: css.color, decorations, link }
      const field = element.closest('[data-field]')
      const marker = block.tagName === 'LI' ? block : field
      if (marker && !marked.has(marker)) {
        marked.add(marker)
        if (marker === field) {
          const before = view.getComputedStyle(field, '::before').content
          if (before.startsWith('"')) run.marker = { text: JSON.parse(before), x: field.getBoundingClientRect().left }
        } else {
          const list = block.parentElement
          const numbered = list.tagName === 'OL'
          const dash = list.classList.contains('dash-list')
          const text = numbered ? (Array.from(list.children).indexOf(block) + 1) + '.' : dash ? '–' : '•'
          run.marker = { text, x: line.left - (numbered ? size * 0.28 : dash ? 0 : size * 1.12), right: numbered || dash }
        }
      }
      runs.push(run)
    }
  }
  const rules = []
  for (const element of document.querySelectorAll('hr, body > header')) {
    const rect = element.getBoundingClientRect()
    const css = view.getComputedStyle(element)
    if (!rect.width) continue
    for (const [side, x, y, length] of [
      ['Top', rect.left, rect.top, rect.width],
      ['Bottom', rect.left, rect.bottom - parseFloat(css.borderBottomWidth), rect.width],
      ['Left', rect.left, rect.top, rect.height],
    ]) {
      const width = parseFloat(css['border' + side + 'Width'])
      if (width) rules.push({ x, y, length, width, side, style: css['border' + side + 'Style'],
        color: css['border' + side + 'Color'], block: element.closest('section') })
    }
  }
  return { runs, rules }
}

function paginate(runs, rules, top, bottom) {
  const lines = []
  for (const run of [...runs].sort((a, b) => a.baseline - b.baseline)) {
    const line = lines.at(-1)
    if (line && run.baseline - line.baseline < 3) {
      line.top = Math.min(line.top, run.top)
      line.bottom = Math.max(line.bottom, run.bottom)
      line.runs.push(run)
    } else {
      lines.push({ top: run.top, bottom: run.bottom, baseline: run.baseline, runs: [run] })
    }
  }
  const pages = [{ start: top, runs: [] }]
  const assigned = new Map()
  const usable = pageHeight - top - bottom
  for (const line of lines) {
    let page = pages.at(-1)
    if (page.runs.length && line.bottom > page.start + usable) {
      const section = line.runs.find(run => run.block.matches(headings))?.block.closest('section')
      const divider = rules.find(rule => section && rule.block === section && rule.y <= line.top)
      page = { start: divider?.y ?? line.top, runs: [] }
      pages.push(page)
    }
    page.runs.push(...line.runs)
    for (const run of line.runs) assigned.set(run, page)
  }
  for (const page of pages) page.runs = []
  for (const run of runs) assigned.get(run).runs.push(run)
  return pages
}

function rgb(color) {
  return color.match(/[\d.]+/g).slice(0, 3).map(Number)
}

function drawRun(pdf, run, shift) {
  const baseline = (run.baseline + shift) * points
  pdf.setTextColor(...rgb(run.color))
  pdf.setFont(run.font, 'normal')
  pdf.setFontSize(run.size * points)
  if (run.marker) {
    pdf.text(run.marker.text, run.marker.x * points, baseline,
      { align: run.marker.right ? 'right' : 'left', horizontalScale: 1 })
  }
  for (const span of run.spans) {
    if (!span.text.trim()) continue
    pdf.setFont(span.reduced ? run.font + '-small-caps' : run.font, 'normal')
    pdf.setFontSize(run.size * points * (span.reduced ? 0.8 : 1))
    const width = pdf.getTextWidth(span.text)
    pdf.text(span.text, span.left * points, baseline,
      { horizontalScale: width ? (span.right - span.left) * points / width : 1 })
  }
  pdf.setDrawColor(...rgb(run.color))
  pdf.setLineWidth(Math.max(0.4, run.size / 16) * points)
  for (const [kind, offset] of [['underline', run.size / 12], ['line-through', -run.size * 0.3]]) {
    const y = baseline + offset * points
    if (run.decorations.has(kind)) pdf.line(run.left * points, y, run.right * points, y)
  }
}

function drawRule(pdf, rule, shift) {
  const { x, y, length, width, side, style, color } = rule
  const widths = style === 'double' ? [0, width * 2 / 3] : [0]
  const thickness = width / (style === 'double' ? 3 : 1)
  pdf.setFillColor(...rgb(color))
  for (const offset of widths) {
    const vertical = side === 'Left'
    pdf.rect((x + (vertical ? offset : 0)) * points, (y + shift + (vertical ? 0 : offset)) * points,
      (vertical ? thickness : length) * points, (vertical ? length : thickness) * points, 'F')
  }
}

export async function createResumePdf(profile) {
  const { pdf } = await createResumePdfArtifact(profile)
  return pdf
}

export async function createResumePdfArtifact(profile) {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${pageWidth}px;height:${pageHeight}px;border:0;pointer-events:none`
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }))
  frame.srcdoc = resumeDocument(profile)
  document.body.append(frame)
  try {
    await loaded
    const resume = frame.contentDocument
    resume.documentElement.style.setProperty('overflow', 'hidden', 'important')
    await resume.fonts.ready
    const [top, , bottom] = resumeMargins(profile.formatting).map(inches => inches * 96)
    const { runs, rules } = measure(resume)
    const pages = paginate(runs, rules, top, bottom)
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true })
    pdf.setProperties({ title: profile.name.trim() ? profile.name.trim() + ' — Resume' : 'Resume' })
    await registerFonts(pdf, runs)
    const linkLabels = pages.map(() => [])
    for (const [index, page] of pages.entries()) {
      if (index) pdf.addPage()
      const shift = index ? top - page.start : 0
      const end = pages[index + 1]?.start ?? Infinity
      for (const rule of rules) if (rule.y >= (index ? page.start : 0) && rule.y < end) drawRule(pdf, rule, shift)
      for (const run of page.runs) {
        drawRun(pdf, run, shift)
        if (run.link) {
          const rect = [run.left, run.top + shift, run.right - run.left, run.bottom - run.top]
          pdf.link(...rect.map(value => value * points), { url: run.link.href })
          linkLabels[index].push(run.link.textContent.trim())
        }
      }
    }
    return { pdf: pdf.output('blob'), linkLabels }
  } finally {
    frame.remove()
  }
}
