export const portfolioTargetSelector = '[data-portfolio-target]'

export function portfolioTarget(key) {
  return key ? { 'data-portfolio-target': key } : {}
}

export function previewTarget(key) {
  return typeof window !== 'undefined' && window.parent !== window
    ? { ...portfolioTarget(key), tabIndex: 0 }
    : {}
}

export function findPortfolioTarget(root, key, visibleOnly = false) {
  while (key) {
    const matches = root.querySelectorAll(`[data-portfolio-target="${CSS.escape(key)}"]`)
    const match = Array.from(matches).find(element => !visibleOnly || element.getClientRects().length)
    if (match) return match
    key = key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : ''
  }
}

export function highlightPortfolioTarget(root, element) {
  root.querySelector('[data-portfolio-selected]')?.removeAttribute('data-portfolio-selected')
  element?.setAttribute('data-portfolio-selected', '')
}
