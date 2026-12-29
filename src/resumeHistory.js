const resumeKeys = ['name', 'email', 'phone', 'linkedin', 'details', 'blocks', 'headingStyles',
  'formatting', 'nameStyle', 'contactStyle', 'resumeDesign', 'resumeCompilation']
const maxPdfBytes = 4 * 1024 * 1024
export const resumeVersionKind = 'folio-resume-version'

export function resumeSnapshot(profile) {
  return Object.fromEntries(resumeKeys.map(key => [key, profile[key]]))
}

export function historyVersions(record) {
  const versions = record?.data?.schema === 1 && Array.isArray(record.data.versions) ? record.data.versions : []
  return versions.filter(version => typeof version?.id === 'string'
    && Number.isFinite(Date.parse(version.savedAt))
    && /^data:application\/pdf;base64,[a-z0-9+/]+=*$/i.test(version.pdf ?? '')
    && typeof version.snapshot?.name === 'string' && Array.isArray(version.snapshot.blocks)).slice(0, 5)
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(new Blob([file], { type: 'application/pdf' }))
  })
}

export async function saveResumeVersion(store, draft, file, snapshot, { assertSessionActive } = {}) {
  assertSessionActive?.()
  if (file.size > maxPdfBytes) throw new Error('The generated resume PDF exceeds the 4 MB limit for version history.')
  if (await file.slice(0, 5).text() !== '%PDF-') throw new Error('The resume PDF could not be generated.')
  const key = `resume-history-${draft}`
  assertSessionActive?.()
  const previous = await store.read(key)
  const versions = historyVersions(previous)
  if (versions.some(version => JSON.stringify(version.snapshot) === JSON.stringify(snapshot))) {
    return { versions, duplicate: true }
  }
  const pdf = await readAsDataUrl(file)
  const next = [{
    id: crypto.randomUUID(), savedAt: new Date().toISOString(), pdf, snapshot,
  }, ...versions].slice(0, 5)
  assertSessionActive?.()
  await store.write(key, { schema: 1, versions: next }, previous)
  return { versions: next, duplicate: false }
}

export async function saveNamedDocumentVersion(store, documentId, file, snapshot, { assertSessionActive } = {}) {
  if (typeof assertSessionActive !== 'function') throw new Error('Session authority verification is required.')
  assertSessionActive()
  if (file.size > maxPdfBytes) throw new Error('The generated resume PDF exceeds the 4 MB limit for version history.')
  if (await file.slice(0, 5).text() !== '%PDF-') throw new Error('The resume PDF could not be generated.')
  assertSessionActive()
  const versions = await store.listNamedDocumentVersions(documentId)
  if (versions.some(version => JSON.stringify(version.snapshot) === JSON.stringify(snapshot))) {
    return { versions, duplicate: true }
  }
  const pdf = await readAsDataUrl(file)
  const version = {
    id: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    pdf,
    snapshot,
  }
  assertSessionActive()
  await store.writeNamedDocumentVersion({ documentId, version, assertSessionActive })
  let pruned = 0
  if (versions.length >= 5 && typeof store.pruneNamedDocumentVersions === 'function') {
    try {
      const result = await store.pruneNamedDocumentVersions(documentId, { keepCount: 5, assertSessionActive })
      pruned = result?.trashedCount ?? 0
    } catch (error) {
      if (error?.code === 'expired') throw error
      // Interrupted pruning is non-fatal; the newly saved version is already persisted.
    }
  }
  return { versions: [version, ...versions].slice(0, 5), duplicate: false, pruned }
}
