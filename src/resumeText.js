export function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
  return String(value ?? '').replace(/[&<>"']/g, char => entities[char])
}

function legacyInlineText(text) {
  // Hide escaped symbols from the saved asterisk notation.
  const literalText = escapeHtml(text).replace(/\\(\*|\\|&lt;)/g, (_, char) => {
    if (char === '*') return '&#42;'
    return char === '\\' ? '&#92;' : '&lt;'
  })
  return literalText.replace(
    /(?<!\*)(\*{1,3})(?!\*)([^*\r\n]+)\1(?!\*)/g,
    (_, marker, content) => {
      if (marker.length === 3) return `<strong><em>${content}</em></strong>`
      if (marker.length === 2) return `<strong>${content}</strong>`
      return `<em>${content}</em>`
    },
  )
}

export const inlineSize = { normal: 100, min: 60, max: 200, step: 10 }

export function validInlineSize(value) {
  const size = Number(value)
  return size >= inlineSize.min && size <= inlineSize.max && size % inlineSize.step === 0 ? size : inlineSize.normal
}

export function storeInlineRun(text, flags, size = inlineSize.normal) {
  const percent = validInlineSize(size)
  const sizeAttribute = percent === inlineSize.normal ? '' : ' data-folio-size="' + percent + '"'
  return flags || sizeAttribute ? '<span data-folio-emphasis="' + flags + '"' + sizeAttribute + '>' + escapeHtml(text) + '</span>'
    : text.replace(/[\\*<]/g, '\\$&')
}

export function inlineText(text) {
  const value = String(text ?? '')
  // Only Folio's exact inline tokens can produce markup. The payload contains escaped text.
  const tokens = /\\[\\*<]|<span data-folio-emphasis="(\d|1[0-5])"(?: data-folio-size="(\d{2,3})")?>([^<\r\n]*)<\/span>/g
  let html = ''
  let offset = 0
  for (const match of value.matchAll(tokens)) {
    if (!match[1]) continue
    html += legacyInlineText(value.slice(offset, match.index))
    const flags = Number(match[1])
    const size = validInlineSize(match[2])
    let content = match[3]
    if (flags & 8) content = '<s>' + content + '</s>'
    if (flags & 4) content = '<u>' + content + '</u>'
    if (flags & 2) content = '<em>' + content + '</em>'
    if (flags & 1) content = '<strong>' + content + '</strong>'
    if (size !== inlineSize.normal) {
      content = '<span data-folio-size="' + size + '" style="font-size:' + size + '%">' + content + '</span>'
    }
    html += content
    offset = match.index + match[0].length
  }
  return html + legacyInlineText(value.slice(offset))
}

export function plainInlineText(text) {
  const decoded = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#42': '*', '#92': '\\' }
  return inlineText(text).replace(/<\/?(?:strong|em|u|s)>|<span data-folio-size="\d+" style="font-size:\d+%">|<\/span>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|#42|#92);/g, (_, code) => decoded[code])
}

export function renderBody({ body, format }) {
  if (!body.trim()) return ''
  if (format === 'paragraph') {
    return body.trim().split(/\r?\n\s*\r?\n/).map(text =>
      `<p>${inlineText(text).replace(/\r?\n/g, '<br>')}</p>`).join('')
  }
  const items = body.split(/\r?\n/).filter(line => line.trim()).map(line => `<li>${inlineText(line.trim())}</li>`).join('')
  const tag = format === 'numbered' ? 'ol' : 'ul'
  const className = format === 'dash' ? ' class="dash-list"' : ''
  return `<${tag}${className}>${items}</${tag}>`
}
