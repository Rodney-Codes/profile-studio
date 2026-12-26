export default function DownloadResume({ name, pdf }) {
  function download() {
    const initials = name.trim().split(/\s+/).map(word => word[0]).join('')
      .replace(/[^\p{L}\p{N}]/gu, '').toUpperCase()
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    const url = URL.createObjectURL(pdf)
    const link = document.createElement('a')
    link.href = url
    link.download = (initials || 'Resume') + '_' + timestamp + '.pdf'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  return <button type="button" className="editor-action editor-action-secondary" disabled={!pdf} onClick={download}>
    Download PDF
  </button>
}
