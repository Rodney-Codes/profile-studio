import { analyzeRevisionGraph, createRevisionEnvelope } from './revisionGraph.js'
import { createPendingRevisionStore } from './pendingRevisionStore.js'
import { loadProfile } from './templates.js'
import { preparePortfolio } from './profileDrafts.js'

const resumeContentKeys = [
  'name', 'email', 'phone', 'linkedin', 'details', 'blocks',
  'headingStyles', 'formatting', 'nameStyle', 'contactStyle', 'resumeCompilation',
]
const portfolioContentKeys = [
  'portfolioHero', 'portfolioAbout', 'portfolioSkills', 'portfolioApproach',
  'portfolioProjects', 'portfolioExperience', 'portfolioContacts', 'resumeConnections',
]

function pickDefined(source, keys) {
  const out = {}
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key]
  }
  return out
}

export function profileToRevisionParts(profile, { includePortfolio = Boolean(profile.portfolioTemplate) } = {}) {
  const appearanceId = profile.resumeDesign || 'classic'
  return {
    appearanceId,
    resume: {
      templateId: 'blocks',
      appearanceId,
      content: pickDefined(profile, resumeContentKeys),
    },
    portfolio: includePortfolio
      ? {
          templateId: 'data',
          content: pickDefined(profile, portfolioContentKeys),
        }
      : null,
  }
}

export function revisionEnvelopeToProfile(envelope) {
  const resume = envelope.resume
  const hasPortfolio = envelope.portfolio?.templateId === 'data' && Boolean(envelope.portfolio.content)
  const portfolio = hasPortfolio ? envelope.portfolio.content : {}
  const loaded = loadProfile({
    ...resume.content,
    resumeDesign: resume.appearanceId,
    ...portfolio,
    portfolioTemplate: hasPortfolio ? 'data' : undefined,
    blankDraft: false,
  })
  return hasPortfolio ? preparePortfolio(loaded) : loaded
}

export function groupRevisionDocuments(folder, records) {
  const byDoc = new Map()
  const allOtherIds = new Map()
  for (const record of records) {
    if (!record.documentId) continue
    if (!byDoc.has(record.documentId)) byDoc.set(record.documentId, [])
    byDoc.get(record.documentId).push(record)
    if (record.revisionId) allOtherIds.set(record.revisionId, record.documentId)
  }

  const documents = []
  const deletedDocuments = []
  for (const [documentId, docRecords] of byDoc.entries()) {
    const otherDocumentRevisionIds = new Set()
    for (const [revId, ownerDoc] of allOtherIds.entries()) {
      if (ownerDoc !== documentId) otherDocumentRevisionIds.add(revId)
    }
    const graph = analyzeRevisionGraph(docRecords, { documentId, otherDocumentRevisionIds })
    const head = graph.heads[0] ?? docRecords[0]
    const entry = {
      documentId,
      name: head?.name ?? 'Untitled resume',
      folder,
      graph,
      head,
    }
    if (graph.status === 'deleted') deletedDocuments.push(entry)
    else documents.push(entry)
  }
  return { folder, documents, deletedDocuments }
}

function sanitizeCopiedPortfolio(portfolio) {
  if (!portfolio) return null
  const cloned = structuredClone(portfolio)
  const photo = cloned.content?.portfolioHero?.photo
  if (photo && typeof photo === 'object') {
    const { upload: _upload, driveCutout: _cutout, ...rest } = photo
    cloned.content.portfolioHero.photo = photo.source === 'drive'
      ? { ...rest, source: 'none' }
      : rest
  }
  return cloned
}

export function checkLocalNamedDraftState(documentId, account, remoteRevisionId, storage = globalThis.localStorage) {
  if (!documentId || !account || !storage) return { blocked: false }
  let localRaw = null
  let anchorRaw = null
  try {
    localRaw = storage.getItem(`folio-draft:google:${account}:doc:${documentId}`)
    if (localRaw === null) return { blocked: false }
    anchorRaw = storage.getItem(`folio-sync:${account}:doc:${documentId}`)
  } catch {
    return { blocked: true, reason: 'Local draft state could not be verified. Open the document before renaming or deleting.' }
  }
  if (anchorRaw === null) {
    return { blocked: true, reason: 'This document has unverified local edits. Open it before renaming or deleting.' }
  }
  let anchor
  try {
    anchor = JSON.parse(anchorRaw)
  } catch {
    return { blocked: true, reason: 'This document has unverified local edits. Open it before renaming or deleting.' }
  }
  if (!anchor || typeof anchor.revisionId !== 'string' || typeof anchor.hash !== 'string') {
    return { blocked: true, reason: 'This document has unverified local edits. Open it before renaming or deleting.' }
  }
  if (remoteRevisionId && anchor.revisionId !== remoteRevisionId) {
    return { blocked: true, reason: 'This document has unsynced local edits against an older revision. Open it before renaming or deleting.' }
  }
  if (localRaw !== anchor.hash) {
    return { blocked: true, reason: 'This document has unsynced local edits. Sync or discard local edits before renaming or deleting.' }
  }
  return { blocked: false }
}

export async function createNamedDocument({
  store,
  name,
  profile = loadProfile({ blankDraft: false }),
  includePortfolio = false,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (!trimmed) throw new Error('Enter a name for the new resume.')
  const documentId = crypto.randomUUID()
  const { resume, portfolio } = profileToRevisionParts(profile, { includePortfolio })
  const envelope = await createRevisionEnvelope({
    documentId,
    parentRevisionIds: [],
    op: 'save',
    name: trimmed,
    resume,
    portfolio: sanitizeCopiedPortfolio(portfolio),
  })
  const result = await store.writeImmutableRevision({ documentId, envelope, pendingStore, assertSessionActive })
  return { status: 'created', envelope: result.envelope, file: result.file }
}

export async function renameNamedDocument({
  store,
  documentId,
  newName,
  baseRevisionId,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  const trimmed = typeof newName === 'string' ? newName.trim() : ''
  if (!trimmed) throw new Error('Enter a new name for this resume.')
  await store.reconcilePendingRevision(documentId, pendingStore, { assertSessionActive })
  const { folder, records } = await store.listRevisionDocuments({ documentId })
  const graph = analyzeRevisionGraph(records, { documentId })
  if (graph.status !== 'clean' || !graph.heads[0]?.file) {
    throw new Error('This document cannot be renamed while its Drive history has conflicts or is incomplete.')
  }
  const head = graph.heads[0]
  if (baseRevisionId && head.revisionId !== baseRevisionId) {
    throw new Error('Drive has a newer revision. Reopen the document before renaming.')
  }
  const { envelope: current } = await store.readRevisionRecord(head.file, folder)
  const envelope = await createRevisionEnvelope({
    documentId,
    parentRevisionIds: [current.revisionId],
    op: 'rename',
    name: trimmed,
    resume: current.resume,
    portfolio: current.portfolio,
  })
  const result = await store.writeImmutableRevision({ documentId, envelope, pendingStore, assertSessionActive })
  return { status: 'renamed', envelope: result.envelope, file: result.file }
}

export async function duplicateNamedDocument({
  store,
  sourceDocumentId,
  newName,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  await store.reconcilePendingRevision(sourceDocumentId, pendingStore, { assertSessionActive })
  const { folder, records } = await store.listRevisionDocuments({ documentId: sourceDocumentId })
  const graph = analyzeRevisionGraph(records, { documentId: sourceDocumentId })
  if (graph.status !== 'clean' || !graph.heads[0]?.file) {
    throw new Error('This document cannot be duplicated while its Drive history has conflicts or is incomplete.')
  }
  const { envelope: source } = await store.readRevisionRecord(graph.heads[0].file, folder)
  const trimmed = typeof newName === 'string' && newName.trim() ? newName.trim() : `${source.name} (Copy)`
  const newDocumentId = crypto.randomUUID()
  const envelope = await createRevisionEnvelope({
    documentId: newDocumentId,
    parentRevisionIds: [],
    op: 'save',
    name: trimmed,
    resume: structuredClone(source.resume),
    portfolio: sanitizeCopiedPortfolio(source.portfolio),
  })
  const result = await store.writeImmutableRevision({ documentId: newDocumentId, envelope, pendingStore, assertSessionActive })
  return { status: 'duplicated', envelope: result.envelope, file: result.file }
}

export async function deleteNamedDocument({
  store,
  documentId,
  baseRevisionId,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  await store.reconcilePendingRevision(documentId, pendingStore, { assertSessionActive })
  const { records } = await store.listRevisionDocuments({ documentId })
  const graph = analyzeRevisionGraph(records, { documentId })
  if (graph.status !== 'clean' || !graph.heads[0]) {
    throw new Error('This document cannot be deleted while its Drive history has conflicts or is incomplete.')
  }
  const head = graph.heads[0]
  if (baseRevisionId && head.revisionId !== baseRevisionId) {
    throw new Error('Drive has a newer revision. Refresh the list before deleting.')
  }
  const envelope = await createRevisionEnvelope({
    documentId,
    parentRevisionIds: [head.revisionId],
    op: 'tombstone',
    name: head.name,
  })
  const result = await store.writeImmutableRevision({ documentId, envelope, pendingStore, assertSessionActive })
  return { status: 'deleted', envelope: result.envelope, file: result.file }
}

export async function restoreNamedDocument({
  store,
  documentId,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  await store.reconcilePendingRevision(documentId, pendingStore, { assertSessionActive })
  const { folder, records } = await store.listRevisionDocuments({ documentId })
  const graph = analyzeRevisionGraph(records, { documentId })
  if (graph.status !== 'deleted' || !graph.heads[0]) {
    throw new Error('Only a cleanly deleted document can be restored.')
  }
  const tombstone = graph.heads[0]
  const parentId = tombstone.parentRevisionIds?.[0]
  const priorRecord = parentId ? graph.revisions.get(parentId) : null
  if (!priorRecord?.file) {
    throw new Error('The previous revision for this deleted document is unavailable.')
  }
  const { envelope: previous } = await store.readRevisionRecord(priorRecord.file, folder)
  const envelope = await createRevisionEnvelope({
    documentId,
    parentRevisionIds: [tombstone.revisionId],
    op: 'save',
    name: previous.name,
    resume: previous.resume,
    portfolio: previous.portfolio,
  })
  const result = await store.writeImmutableRevision({ documentId, envelope, pendingStore, assertSessionActive })
  return { status: 'restored', envelope: result.envelope, file: result.file }
}

export async function importFixedSlotAsNamedDocument({
  store,
  slot,
  name,
  localProfile,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (!trimmed) throw new Error('Enter a name for the imported resume.')
  let sourceProfile = localProfile
  if (!sourceProfile) {
    const remote = await store.read(`resume-portfolio-${slot}`)
    if (!remote?.data?.profile) throw new Error('No saved draft was found in that slot.')
    sourceProfile = loadProfile({ ...remote.data.profile, blankDraft: false })
  }
  const includePortfolio = Boolean(sourceProfile.portfolioTemplate || sourceProfile.resumeCompilation)
  return createNamedDocument({
    store,
    name: trimmed,
    profile: sourceProfile,
    includePortfolio,
    pendingStore,
    assertSessionActive,
  })
}

export async function discoverRevisionDocuments(store) {
  const { folder, records } = await store.listRevisionDocuments()
  return groupRevisionDocuments(folder, records)
}

export async function syncNamedDocument({
  store,
  documentId,
  name,
  baseRevisionId,
  profile,
  includePortfolio,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  await store.reconcilePendingRevision(documentId, pendingStore, { assertSessionActive })

  const { records } = await store.listRevisionDocuments({ documentId })
  const graph = analyzeRevisionGraph(records, { documentId })
  if (graph.status === 'incomplete' || graph.status === 'corrupted') {
    return { status: graph.status, reason: 'Drive history is incomplete or unavailable. Try again before syncing.', graph }
  }
  if (graph.status === 'fork' || graph.status === 'tombstone-conflict') {
    return { status: 'conflict', reason: 'This document has conflicting changes on Drive. Resolve before syncing.', graph }
  }
  if (graph.status === 'deleted') {
    return { status: 'deleted', reason: 'This document was deleted on Drive.', graph }
  }
  const currentHead = graph.heads[0] ?? null
  if ((currentHead?.revisionId ?? null) !== (baseRevisionId ?? null)) {
    return { status: 'conflict', reason: 'Drive has a newer revision. Reopen the document before syncing.', graph }
  }

  const { resume, portfolio } = profileToRevisionParts(profile, { includePortfolio })
  const envelope = await createRevisionEnvelope({
    documentId,
    parentRevisionIds: currentHead ? [currentHead.revisionId] : [],
    op: 'save',
    name,
    resume,
    portfolio,
  })
  const writeResult = await store.writeImmutableRevision({
    documentId,
    envelope,
    pendingStore,
    assertSessionActive,
  })
  return { status: 'synced', envelope: writeResult.envelope, file: writeResult.file }
}
