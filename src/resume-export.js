import { editorDocumentChannel, editorDocumentId } from './editorDocumentChannel'
import { resumeDocument } from './templates'

const id = editorDocumentId()
const exportButton = document.querySelector('.export-toolbar button')
const help = document.querySelector('.export-toolbar span')
const printHelp = help.textContent
help.textContent = 'Open Export Resume from the active Folio Studio editor.'

if (id) {
  let rendered = []
  const channel = editorDocumentChannel(id)
  channel.addEventListener('message', ({ data }) => {
    if (data !== null && !data?.profile) return
    rendered.forEach(node => node.remove())
    rendered = []
    exportButton.disabled = !data
    help.textContent = data ? printHelp : 'Open Export Resume from the active Folio Studio editor.'
    if (!data) return
    const source = new DOMParser().parseFromString(resumeDocument(data.profile), 'text/html')
    const styles = Array.from(source.head.querySelectorAll('style'))
    const content = Array.from(source.body.childNodes)
    document.head.append(...styles)
    document.body.append(...content)
    rendered = [...styles, ...content]
  })
  channel.postMessage('request')
  exportButton.addEventListener('click', () => window.print())
}
