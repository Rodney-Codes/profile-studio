import { useLayoutEffect, useRef, useState } from 'react'

export default function DownloadResume({ profile }) {
  const mounted = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function download() {
    setBusy(true)
    setError(false)
    try {
      const { createResumePdf } = await import('./createResumePdf')
      const pdf = await createResumePdf(profile)
      if (!mounted.current) return
      const initials = profile.name.trim().split(/\s+/).map(word => word[0]).join('')
        .replace(/[^\p{L}\p{N}]/gu, '').toUpperCase()
      const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-')
      const url = URL.createObjectURL(pdf)
      const link = document.createElement('a')
      link.href = url
      link.download = (initials || 'Resume') + '_' + timestamp + '.pdf'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      if (mounted.current) setError(true)
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  return <>
    <button type="button" className="editor-action" disabled={busy} onClick={download}>
      {busy ? 'Preparing PDF…' : 'Download PDF'}
    </button>
    {error && <span role="alert">Could not create the PDF. Try downloading it again.</span>}
  </>
}
