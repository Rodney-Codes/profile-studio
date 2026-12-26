import { useEffect, useRef, useState } from 'react'

export default function ResumeFrame({ profile, ready, onPreview }) {
  const pages = useRef(null)
  const [failedProfile, setFailedProfile] = useState(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(async () => {
      try {
        const { renderResumePreview } = await import('./renderResumePreview')
        const { pdf, content } = await renderResumePreview(profile, signal)
        if (signal.aborted) return
        pages.current.replaceChildren(content)
        onPreview({ profile, pdf })
      } catch {
        if (!signal.aborted) setFailedProfile(profile)
      }
    }, 180)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [profile, onPreview, retry])

  useEffect(() => () => onPreview(null), [onPreview])

  return <div className="resume-preview" role="region" aria-label="Resume preview" tabIndex={0}>
    {!ready && failedProfile !== profile && <div className="resume-preview-status" role="status">
      <span>Preparing resume preview…</span>
    </div>}
    {failedProfile === profile && <p role="alert">Could not render the resume PDF.{' '}
      <button type="button" onClick={() => { setFailedProfile(null); setRetry(retry + 1) }}>Retry</button>
    </p>}
    <div ref={pages} />
  </div>
}
