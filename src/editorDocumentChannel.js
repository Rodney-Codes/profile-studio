export function editorDocumentChannel(id) {
  return new BroadcastChannel(`folio-editor-document:${id}`)
}

export function editorDocumentId() {
  const id = new URLSearchParams(location.hash.slice(1)).get('editor')
  return /^[a-f0-9-]{36}$/i.test(id ?? '') ? id : null
}
