export function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
  return String(value ?? '').replace(/[&<>"']/g, char => entities[char])
}

export function inlineText(text) {
  // Encode escaped markers before looking for emphasis delimiters.
  const literalText = escapeHtml(text).replace(/\\([*\\])/g, (_, char) => char === '*' ? '&#42;' : '&#92;')
  return literalText.replace(
    /(?<!\*)(\*{1,3})(?!\*)([^*\r\n]+)\1(?!\*)/g,
    (_, marker, content) => {
      if (marker.length === 3) return `<strong><em>${content}</em></strong>`
      if (marker.length === 2) return `<strong>${content}</strong>`
      return `<em>${content}</em>`
    },
  )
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
