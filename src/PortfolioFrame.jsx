import { useEffect, useRef, useState } from 'react'

export default function PortfolioFrame({ profile, previewUrl, getPreviewData, selection, onSelect, resumeExportUrl, uploadedPortrait }) {
  const frame = useRef(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    function receive(event) {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return
      if (event.data?.type === 'studio-preview-ready') setReady(true)
      if (event.data?.type === 'studio-preview-target' && typeof event.data.key === 'string') onSelect(event.data.key)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [onSelect])

  useEffect(() => {
    if (!ready) return
    frame.current?.contentWindow.postMessage({
      type: 'studio-preview',
      data: getPreviewData(profile, uploadedPortrait),
      resumeExportUrl,
    }, location.origin)
  }, [ready, profile, getPreviewData, resumeExportUrl, uploadedPortrait])

  useEffect(() => {
    if (ready && selection) {
      frame.current?.contentWindow.postMessage({ type: 'studio-editor-target', key: selection.key }, location.origin)
    }
  }, [ready, selection])

  return <iframe ref={frame} className="template-frame" title="Portfolio preview" src={previewUrl} />
}
