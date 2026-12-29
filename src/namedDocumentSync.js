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
  for (const [documentId, docRecords] of byDoc.entries()) {
    const otherDocumentRevisionIds = new Set()
    for (const [revId, ownerDoc] of allOtherIds.entries()) {
      if (ownerDoc !== documentId) otherDocumentRevisionIds.add(revId)
    }
    const graph = analyzeRevisionGraph(docRecords, { documentId, otherDocumentRevisionIds })
    if (graph.status === 'deleted') continue
    const head = graph.heads[0] ?? docRecords[0]
    documents.push({
      documentId,
      name: head?.name ?? 'Untitled resume',
      folder,
      graph,
      head,
    })
  }
  return { folder, documents }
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
