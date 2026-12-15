import React, { useEffect, useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Format2 from './imported/format2/upstream/App'
import { findPortfolioTarget, highlightPortfolioTarget, portfolioTargetSelector } from './portfolioNavigation'
import { portfolioData } from './templates'
import { editorDocumentChannel, editorDocumentId } from './editorDocumentChannel'
import { editorPaths } from './studioPaths.js'

export function EmbeddedPreview() {
  const [preview, setPreview] = useState(null)
  const [selection, setSelection] = useState(null)
  const ready = preview !== null

  useEffect(() => {
    function receive(event) {
      if (event.origin !== location.origin || event.source !== parent) return
      if (event.data?.type === 'studio-preview') setPreview(event.data)
      if (event.data?.type === 'studio-editor-target' && typeof event.data.key === 'string') {
        setSelection({ key: event.data.key })
      }
    }
    window.addEventListener('message', receive)
    parent.postMessage({ type: 'studio-preview-ready' }, location.origin)
    return () => window.removeEventListener('message', receive)
  }, [])

  useLayoutEffect(() => {
    if (!ready || !selection) return
    const target = findPortfolioTarget(document, selection.key, true)
    highlightPortfolioTarget(document, target)
    if (!target) return
    const top = target.getBoundingClientRect().top
    const offset = selection.key === 'intro/initials' ? 0 : window.scrollY + top - 112
    window.scrollTo({ top: offset, behavior: 'instant' })
  }, [ready, selection])

  function selectTarget(event) {
    const target = event.target.closest(`${portfolioTargetSelector}, [data-portfolio-trigger]`)
    if (!target) return
    highlightPortfolioTarget(document, target)
    const key = target.dataset.portfolioTarget ?? target.dataset.portfolioTrigger
    parent.postMessage({ type: 'studio-preview-target', key }, location.origin)
  }

  if (!preview) return <p className="app-loading">Loading profile…</p>
  return <div className="portfolio-editor-preview" onClick={selectTarget} onKeyDown={event => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches(`${portfolioTargetSelector}[tabindex="0"]`)) {
      event.preventDefault()
      selectTarget(event)
    }
  }}>
    <Format2 data={preview.data} resumeLink={{ href: preview.resumeExportUrl, label: 'Export Resume' }} />
  </div>
}

export function StandalonePreview() {
  const id = editorDocumentId()
  const [preview, setPreview] = useState(null)

  useEffect(() => {
    document.title = 'Portfolio Preview'
    if (!id) return
    const channel = editorDocumentChannel(id)
    channel.addEventListener('message', ({ data }) => { if (data === null || data?.profile) setPreview(data) })
    channel.postMessage('request')
    return () => channel.close()
  }, [id])

  return <div className="portfolio-standalone">
    <aside className="portfolio-preview-banner" aria-label="Preview notice">
      <strong>Preview only</strong>
      <span>Your portfolio is unpublished. This full-page layout may look different from the editor preview.</span>
    </aside>
    {preview?.profile.resumeCompilation
      ? <Format2 data={portfolioData(preview.profile, preview.uploadedPortrait)} resumeLink={{ href: preview.resumeExportUrl, label: 'Export Resume' }} />
      : <main id="main" className="app-loading">
        <p>Open Preview Portfolio from a draft in the editor.</p>
        <a href={editorPaths.portfolio}>Go to the portfolio editor</a>
      </main>}
  </div>
}

createRoot(document.getElementById('app')).render(
  window.parent === window ? <StandalonePreview /> : <EmbeddedPreview />,
)
