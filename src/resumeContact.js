export function linkedinProfileUrl(value) {
  const raw = value.trim()
  if (!raw) return ''
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`)
    const validHost = url.hostname === 'linkedin.com' || url.hostname.endsWith('.linkedin.com')
    const profilePath = /^\/(in|pub)\/[^/]+/.test(url.pathname)
    if (!['https:', 'http:'].includes(url.protocol) || !validHost || !profilePath || url.username || url.password) return ''
    return url.href
  } catch {
    return ''
  }
}

export function mailtoUrl(value) {
  const address = value.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return ''
  return `mailto:${encodeURIComponent(address).replace('%40', '@')}`
}

export function isLinkedInDetail(detail) {
  return detail.id === 'linkedin' || detail.value.trim().toLowerCase() === 'linkedin' ||
    Boolean(linkedinProfileUrl(detail.url ?? ''))
}
