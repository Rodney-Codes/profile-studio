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

export function cleanupOrphanedLocalSyncAnchors(account, knownDocumentIds) {
  if (!account || !(knownDocumentIds instanceof Set)) return 0
  let removed = 0
  const prefix = `folio-sync:${account}:doc:`
  try {
    const toRemove = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(prefix)) continue
      const documentId = key.slice(prefix.length)
      if (!documentId || knownDocumentIds.has(documentId)) continue
      const draftKey = `folio-draft:google:${account}:doc:${documentId}`
      if (localStorage.getItem(draftKey) === null) toRemove.push(key)
    }
    for (const key of toRemove) {
      localStorage.removeItem(key)
      removed++
    }
  } catch {
    return removed
  }
  return removed
}

export async function permanentlyDeleteNamedDocument({
  store,
  documentId,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  const account = store.user?.permissionId
  if (!account) throw new Error('Account identity is required to delete a document.')
  // Fail closed if an unresolved or corrupted pending write exists.
  const pending = pendingStore.read(account, documentId)
  if (pending) {
    throw new Error('Finish or reconcile the pending save before permanently deleting this document.')
  }
  const { records } = await store.listRevisionDocuments({ documentId })
  const graph = analyzeRevisionGraph(records, { documentId })
  const isCleanTombstone = graph.status === 'deleted'
  const isInterruptedTombstoneCleanup = graph.status === 'incomplete'
    && graph.heads.length > 0
    && graph.heads.every(head => head.op === 'tombstone')
    && !records.some(record => record.malformed)
    && graph.unavailable.length === 0
    && !graph.hasCycle
    && graph.selfReferences.length === 0
    && graph.crossDocumentParents.length === 0
    && graph.duplicateRevisions.length === 0
    && graph.missingAncestors.length > 0
  if (!isCleanTombstone && !isInterruptedTombstoneCleanup) {
    throw new Error('Only a cleanly deleted document can be permanently removed.')
  }
  const tombstoneHead = graph.heads[0]
  const localState = checkLocalNamedDraftState(documentId, account, tombstoneHead?.revisionId ?? null)
  if (localState.blocked || localState.hasUnsynced) {
    throw new Error(localState.reason || 'This deleted resume has unsynced or unverifiable local edits. Resolve or clear them before permanently deleting.')
  }
  const tombstoneFileIds = new Set(graph.heads.map(head => head.file?.id).filter(Boolean))
  const result = await store.trashNamedDocumentAssets(documentId, { tombstoneFileIds, assertSessionActive })
  pendingStore.clear(account, documentId)
  try {
    localStorage.removeItem(`folio-draft:google:${account}:doc:${documentId}`)
    localStorage.removeItem(`folio-sync:${account}:doc:${documentId}`)
  } catch { /* Best-effort local cleanup after confirmed Drive trash. */ }
  return { status: 'trashed', ...result }
}

export async function verifyNamedDocumentForPublishing({
  store,
  documentId,
  expectedRevisionId,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  if (!store?.user?.permissionId) {
    throw new Error('Sign in with Google before publishing this named resume.')
  }
  const pending = pendingStore.read(store.user.permissionId, documentId)
  if (pending) {
    throw new Error('Finish or reconcile the pending Drive save before publishing.')
  }
  const { records } = await store.listRevisionDocuments({ documentId })
  const graph = analyzeRevisionGraph(records, { documentId })
  if (graph.status === 'incomplete' || graph.status === 'corrupted') {
    throw new Error('Drive history is incomplete or unavailable. Refresh and resolve before publishing.')
  }
  if (graph.status === 'fork' || graph.status === 'tombstone-conflict') {
    throw new Error('This document has conflicting changes on Drive. Resolve before publishing.')
  }
  if (graph.status === 'deleted') {
    throw new Error('This document was deleted on Drive and cannot be published.')
  }
  if (graph.status !== 'clean' || graph.heads.length !== 1) {
    throw new Error('This document is not in a clean publishable state on Drive.')
  }
  if (graph.heads[0].revisionId !== expectedRevisionId) {
    throw new Error('Drive has a newer revision for this document. Reopen and review before publishing.')
  }
  return graph.heads[0]
}

export async function loadNamedDocumentConflictHeads({
  store,
  documentId,
  folder,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  await store.reconcilePendingRevision(documentId, pendingStore, { assertSessionActive })
  const { records } = await store.listRevisionDocuments({ documentId })
  const graph = analyzeRevisionGraph(records, { documentId })
  if (graph.status !== 'fork' && graph.status !== 'tombstone-conflict') {
    throw new Error('This document no longer has an unresolved conflict.')
  }
  if (graph.status === 'fork' && (graph.heads.length !== 2 || graph.heads.some(head => head.op === 'tombstone'))) {
    throw new Error('This resume has more than two conflicting versions and cannot be merged automatically.')
  }
  if (graph.status === 'tombstone-conflict' && graph.heads.filter(head => head.op !== 'tombstone').length !== 1) {
    throw new Error('This conflict has multiple edited versions alongside a deletion and cannot be resolved automatically.')
  }
  const heads = []
  for (const head of graph.heads) {
    if (!head.file) throw new Error('A conflicting revision is missing its Drive file.')
    const { envelope } = await store.readRevisionRecord(head.file, folder)
    heads.push({
      revisionId: envelope.revisionId,
      op: envelope.op,
      name: envelope.name,
      envelope,
      profile: revisionEnvelopeToProfile(envelope),
    })
  }
  return { graph, heads }
}

export async function resolveNamedDocumentConflict({
  store,
  documentId,
  expectedParentRevisionIds,
  resolution = 'save',
  name,
  profile,
  includePortfolio = false,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  if (!Array.isArray(expectedParentRevisionIds) || expectedParentRevisionIds.length < 2) {
    throw new Error('Reviewed conflict heads are required before resolving.')
  }
  await store.reconcilePendingRevision(documentId, pendingStore, { assertSessionActive })
  const { records } = await store.listRevisionDocuments({ documentId })
  const graph = analyzeRevisionGraph(records, { documentId })
  if (graph.status !== 'fork' && graph.status !== 'tombstone-conflict') {
    throw new Error('This document no longer has an unresolved conflict.')
  }
  if (graph.status === 'fork' && (graph.heads.length !== 2 || graph.heads.some(head => head.op === 'tombstone'))) {
    throw new Error('This resume has more than two conflicting versions and cannot be merged automatically.')
  }
  if (graph.status === 'tombstone-conflict' && graph.heads.filter(head => head.op !== 'tombstone').length !== 1) {
    throw new Error('This conflict has multiple edited versions alongside a deletion and cannot be resolved automatically.')
  }
  const parentRevisionIds = graph.heads.map(head => head.revisionId)
  const expectedSorted = [...new Set(expectedParentRevisionIds)].sort()
  const actualSorted = [...new Set(parentRevisionIds)].sort()
  if (expectedSorted.length !== actualSorted.length
    || expectedSorted.some((id, index) => id !== actualSorted[index])) {
    throw new Error('The conflicting versions changed on Drive while this review was open. Refresh and review the updated conflict.')
  }
  const { resume, portfolio } = profileToRevisionParts(profile, {
    includePortfolio: resolution === 'delete' ? false : includePortfolio,
  })
  const envelope = await createRevisionEnvelope({
    documentId,
    parentRevisionIds,
    op: resolution === 'delete' ? 'tombstone' : 'save',
    name: name.trim(),
    resume,
    portfolio: resolution === 'delete' ? null : portfolio,
  })
  const writeResult = await store.writeImmutableRevision({
    documentId,
    envelope,
    pendingStore,
    assertSessionActive,
  })
  return { status: 'resolved', envelope: writeResult.envelope, file: writeResult.file }
}

export async function compactNamedDocumentRevisions({
  store,
  documentId,
  keepRecent = 10,
  triggerCount = 20,
  pendingStore = createPendingRevisionStore(),
  assertSessionActive,
}) {
  assertSessionActive()
  const account = store.user?.permissionId
  if (!account) throw new Error('Account identity is required to compact revision history.')
  if (pendingStore.read(account, documentId)) {
    throw new Error('Finish or reconcile the pending save before compacting revision history.')
  }
  const { folder, records } = await store.listRevisionDocuments({ documentId })
  const graph = analyzeRevisionGraph(records, { documentId })
  if (graph.status !== 'clean' || graph.heads.length !== 1 || graph.heads[0].op === 'tombstone') {
    throw new Error('Revision compaction requires a complete, clean, single-head history.')
  }
  const head = graph.heads[0]
  const localState = checkLocalNamedDraftState(documentId, account, head.revisionId)
  if (localState.blocked || localState.hasUnsynced) {
    throw new Error('Sync or resolve unsynced local edits before compacting revision history.')
  }
  if (head.op !== 'checkpoint' && records.length < triggerCount) {
    return { status: 'skipped', reason: 'below-threshold', count: records.length }
  }

  let checkpointRevisionId = head.revisionId
  let checkpointOf = head.checkpointOf
  if (head.op !== 'checkpoint') {
    const { envelope: headEnvelope } = await store.readRevisionRecord(head.file, folder)
    const checkpointEnvelope = await createRevisionEnvelope({
      documentId,
      parentRevisionIds: [],
      op: 'checkpoint',
      checkpointOf: headEnvelope.revisionId,
      name: headEnvelope.name,
      resume: headEnvelope.resume,
      portfolio: headEnvelope.portfolio,
    })
    const writeResult = await store.writeImmutableRevision({
      documentId,
      envelope: checkpointEnvelope,
      pendingStore,
      assertSessionActive,
    })
    checkpointRevisionId = writeResult.envelope.revisionId
    checkpointOf = headEnvelope.revisionId
    try {
      const anchorKey = `folio-sync:${account}:doc:${documentId}`
      const anchorRaw = localStorage.getItem(anchorKey)
      if (anchorRaw !== null) {
        const anchor = JSON.parse(anchorRaw)
        if (anchor?.revisionId === headEnvelope.revisionId) {
          localStorage.setItem(anchorKey, JSON.stringify({
            ...anchor,
            revisionId: checkpointRevisionId,
            revisionHash: writeResult.envelope.revisionHash,
          }))
        }
      }
    } catch { /* Best-effort anchor refresh after verified checkpoint write. */ }
  }

  const orderedChain = []
  const seen = new Set([checkpointRevisionId])
  let cursorId = checkpointOf
  while (cursorId && !seen.has(cursorId)) {
    seen.add(cursorId)
    const node = graph.revisions.get(cursorId)
    if (!node) break
    orderedChain.push(node)
    cursorId = node.op === 'checkpoint' ? node.checkpointOf : node.parentRevisionIds?.[0]
  }
  const extraSuperseded = []
  for (const [revId, node] of graph.revisions.entries()) {
    if (revId !== checkpointRevisionId && !seen.has(revId) && graph.supersededIds.has(revId)) {
      extraSuperseded.push(node)
    }
  }
  const toTrash = [...extraSuperseded, ...orderedChain.slice(keepRecent).reverse()]
  const fileIds = toTrash.map(node => node.file?.id).filter(Boolean)
  if (!fileIds.length) return { status: 'compacted', checkpointRevisionId, trashedCount: 0 }
  try {
    const { trashedCount } = await store.trashRevisionFiles(documentId, fileIds, { assertSessionActive })
    return { status: 'compacted', checkpointRevisionId, trashedCount }
  } catch (error) {
    if (error?.code === 'expired') throw error
    return { status: 'partial', checkpointRevisionId, trashedCount: 0 }
  }
}
