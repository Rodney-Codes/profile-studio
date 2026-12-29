const validOps = new Set(['save', 'rename', 'tombstone', 'checkpoint'])
const validId = /^[\w-]{1,128}$/
const validSha256 = /^[a-f0-9]{64}$/
const maxAppPropertyBytes = 124
const allowedEnvelopeKeys = new Set([
  'schema', 'documentId', 'revisionId', 'parentRevisionIds', 'op',
  'checkpointOf', 'name', 'contentHash', 'revisionHash', 'resume', 'portfolio',
])
export const revisionKind = 'folio-document-revision'
export const parentsOverflowMarker = 'overflow'

function utf8Bytes(text) {
  return new TextEncoder().encode(text).length
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * Produce deterministic JSON for strictly JSON-compatible values.
 * Rejects unsupported types (Date, Map, Set, functions, non-finite numbers, class instances).
 */
export function canonicalJson(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value)
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Unsupported non-finite number in revision payload.')
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map(item => canonicalJson(item)).join(',')}]`
  }
  if (!isPlainObject(value)) {
    throw new TypeError('Unsupported non-plain value in revision payload.')
  }
  const entries = Object.keys(value)
    .sort()
    .filter(key => value[key] !== undefined)
    .map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
  return `{${entries.join(',')}}`
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

function isResumePayload(resume) {
  return isPlainObject(resume)
    && validId.test(resume.templateId ?? '')
    && validId.test(resume.appearanceId ?? '')
    && isPlainObject(resume.content)
    && typeof resume.content.name === 'string'
    && Array.isArray(resume.content.blocks)
    && resume.content.blocks.every(block =>
      isPlainObject(block) && typeof block.heading === 'string' && typeof block.body === 'string' && Array.isArray(block.fields))
}

function isPortfolioPayload(portfolio) {
  if (portfolio === null) return true
  return isPlainObject(portfolio) && validId.test(portfolio.templateId ?? '') && isPlainObject(portfolio.content)
}

function validateEnvelopeShape(envelope) {
  if (!isPlainObject(envelope) || envelope.schema !== 2) return 'Unsupported revision schema.'
  for (const key of Object.keys(envelope)) {
    if (!allowedEnvelopeKeys.has(key)) return `Unexpected revision property: ${key}.`
  }
  if (!validId.test(envelope.documentId ?? '')) return 'Invalid document identity.'
  if (!validId.test(envelope.revisionId ?? '')) return 'Invalid revision identity.'
  if (!validOps.has(envelope.op)) return 'Invalid revision operation.'
  if (typeof envelope.name !== 'string' || !envelope.name.trim()) return 'Invalid document name.'
  if (!Array.isArray(envelope.parentRevisionIds)) return 'Parent revisions must be an array.'
  const seenParents = new Set()
  for (const parentId of envelope.parentRevisionIds) {
    if (!validId.test(parentId ?? '')) return 'Invalid parent revision identity.'
    if (parentId === envelope.revisionId) return 'Revision cannot reference itself as a parent.'
    if (seenParents.has(parentId)) return 'Duplicate parent revision identity.'
    seenParents.add(parentId)
  }
  if (envelope.op === 'checkpoint') {
    if (envelope.parentRevisionIds.length !== 0) return 'Checkpoint revisions must not have parent revisions.'
    if (!validId.test(envelope.checkpointOf ?? '') || envelope.checkpointOf === envelope.revisionId) {
      return 'Invalid checkpoint target revision identity.'
    }
  } else if (envelope.checkpointOf !== undefined) {
    return 'Unexpected checkpoint target on non-checkpoint revision.'
  }
  if (envelope.op === 'tombstone') {
    if (envelope.contentHash !== null || envelope.resume !== null || envelope.portfolio !== null) {
      return 'Tombstone revisions must not carry content.'
    }
  } else {
    if (!validSha256.test(envelope.contentHash ?? '')) return 'Invalid content hash.'
    if (!isResumePayload(envelope.resume)) return 'Invalid resume payload.'
    if (!isPortfolioPayload(envelope.portfolio)) return 'Invalid portfolio payload.'
  }
  if (!validSha256.test(envelope.revisionHash ?? '')) return 'Invalid revision hash.'
  return null
}

/**
 * Compute contentHash (canonical { name, resume, portfolio }) and revisionHash (full envelope).
 */
export async function computeRevisionHashes(envelope) {
  const contentHash = envelope.op === 'tombstone'
    ? null
    : await sha256Hex(canonicalJson({ name: envelope.name, resume: envelope.resume, portfolio: envelope.portfolio }))
  const revisionHash = await sha256Hex(canonicalJson({
    schema: 2,
    documentId: envelope.documentId,
    revisionId: envelope.revisionId,
    parentRevisionIds: envelope.parentRevisionIds,
    op: envelope.op,
    ...(envelope.op === 'checkpoint' ? { checkpointOf: envelope.checkpointOf } : {}),
    name: envelope.name,
    contentHash,
    resume: envelope.resume,
    portfolio: envelope.portfolio,
  }))
  return { contentHash, revisionHash }
}

/**
 * Build and hash a complete immutable schema 2 revision envelope.
 */
export async function createRevisionEnvelope({
  documentId,
  revisionId = crypto.randomUUID(),
  parentRevisionIds = [],
  op = 'save',
  checkpointOf,
  name,
  resume = null,
  portfolio = null,
}) {
  const normalized = {
    schema: 2,
    documentId,
    revisionId,
    parentRevisionIds: [...parentRevisionIds],
    op,
    ...(op === 'checkpoint' ? { checkpointOf } : {}),
    name: typeof name === 'string' ? name.trim() : '',
    contentHash: null,
    revisionHash: '0'.repeat(64),
    resume: op === 'tombstone' ? null : resume,
    portfolio: op === 'tombstone' ? null : portfolio,
  }
  const shapePrecheck = validateEnvelopeShape(normalized)
  if (shapePrecheck && shapePrecheck !== 'Invalid content hash.') {
    throw new Error(shapePrecheck)
  }
  const { contentHash, revisionHash } = await computeRevisionHashes(normalized)
  const envelope = { ...normalized, contentHash, revisionHash }
  const error = validateEnvelopeShape(envelope)
  if (error) throw new Error(error)
  return envelope
}

/**
 * Validate a parsed schema 2 revision envelope and verify both cryptographic hashes.
 */
export async function validateRevisionEnvelope(envelope) {
  const shapeError = validateEnvelopeShape(envelope)
  if (shapeError) return { valid: false, reason: shapeError }
  try {
    const expected = await computeRevisionHashes(envelope)
    if (envelope.contentHash !== expected.contentHash) {
      return { valid: false, reason: 'Content hash mismatch.' }
    }
    if (envelope.revisionHash !== expected.revisionHash) {
      return { valid: false, reason: 'Revision hash mismatch.' }
    }
    return { valid: true }
  } catch (error) {
    return { valid: false, reason: error.message }
  }
}

/**
 * Encode Drive appProperties within Google Drive's 124-byte UTF-8 key+value limit without truncating parents.
 */
export function buildRevisionAppProperties(envelope) {
  const joinedParents = envelope.parentRevisionIds.join(',')
  const parents = utf8Bytes('parents') + utf8Bytes(joinedParents) <= maxAppPropertyBytes
    ? joinedParents
    : parentsOverflowMarker
  const props = {
    kind: revisionKind,
    documentId: envelope.documentId,
    revisionId: envelope.revisionId,
    op: envelope.op,
    ...(envelope.op === 'checkpoint' ? { checkpointOf: envelope.checkpointOf } : {}),
    revisionHash: envelope.revisionHash,
    parents,
  }
  for (const [key, value] of Object.entries(props)) {
    if (utf8Bytes(key) + utf8Bytes(String(value)) > maxAppPropertyBytes) {
      throw new Error(`Drive appProperty "${key}" exceeds ${maxAppPropertyBytes} UTF-8 bytes.`)
    }
  }
  return props
}

/**
 * Parse parentRevisionIds from Drive appProperties.
 * Only an explicit empty string '' denotes a root revision's empty parent list;
 * missing (undefined) or malformed metadata returns parentRevisionIds: null.
 */
export function parseAppPropertyParents(appProperties) {
  const raw = appProperties?.parents
  if (raw === '') return { overflow: false, parentRevisionIds: [] }
  if (raw === parentsOverflowMarker) return { overflow: true, parentRevisionIds: null }
  if (typeof raw !== 'string') return { overflow: false, parentRevisionIds: null }
  const ids = raw.split(',')
  if (ids.some(id => !validId.test(id))) return { overflow: false, parentRevisionIds: null }
  return { overflow: false, parentRevisionIds: ids }
}

/**
 * Verify Drive file metadata agrees with the verified revision envelope.
 */
export function verifyRevisionMetadataConsistency(fileMeta, envelope) {
  const props = fileMeta?.appProperties
  if (!isPlainObject(props) || props.kind !== revisionKind) return 'Missing revision metadata kind.'
  if (props.documentId !== envelope.documentId) return 'Metadata documentId mismatch.'
  if (props.revisionId !== envelope.revisionId) return 'Metadata revisionId mismatch.'
  if (props.op !== envelope.op) return 'Metadata operation mismatch.'
  if (envelope.op === 'checkpoint') {
    if (props.checkpointOf !== envelope.checkpointOf) return 'Metadata checkpointOf mismatch.'
  } else if (props.checkpointOf !== undefined) {
    return 'Unexpected metadata checkpointOf.'
  }
  if (props.revisionHash !== envelope.revisionHash) return 'Metadata revisionHash mismatch.'
  if (typeof fileMeta?.name !== 'string' || fileMeta.name.trim() !== envelope.name) {
    return 'Metadata display name mismatch.'
  }
  const parsedParents = parseAppPropertyParents(props)
  if (!parsedParents.overflow) {
    if (!parsedParents.parentRevisionIds || parsedParents.parentRevisionIds.length !== envelope.parentRevisionIds.length
      || parsedParents.parentRevisionIds.some((id, idx) => id !== envelope.parentRevisionIds[idx])) {
      return 'Metadata parentRevisionIds mismatch.'
    }
  }
  return null
}

/**
 * Validate and analyze a document's revision DAG without using timestamps for authority.
 */
export function analyzeRevisionGraph(records, {
  documentId,
  otherDocumentRevisionIds = new Set(),
  incompleteDiscovery = false,
} = {}) {
  const malformed = []
  const unavailable = []
  const duplicateRevisions = []
  const selfReferences = []
  const crossDocumentParents = []
  const missingAncestors = []
  const byRevision = new Map()

  const sortedRecords = [...records].sort((a, b) =>
    String(a?.revisionId ?? '').localeCompare(String(b?.revisionId ?? ''))
    || String(a?.fileId ?? '').localeCompare(String(b?.fileId ?? '')))

  for (const record of sortedRecords) {
    if (record?.unavailable) {
      unavailable.push(record)
      continue
    }
    if (!record || record.malformed || !validId.test(record.revisionId ?? '') || !validOps.has(record.op)
      || !Array.isArray(record.parentRevisionIds)
      || (record.op === 'checkpoint' && (!validId.test(record.checkpointOf ?? '') || record.parentRevisionIds.length !== 0))
      || (documentId && record.documentId !== documentId)) {
      malformed.push(record)
      continue
    }
    if (record.parentRevisionIds.some(parentId => !validId.test(parentId ?? ''))) {
      malformed.push(record)
      continue
    }
    if (record.parentRevisionIds.includes(record.revisionId)) {
      selfReferences.push(record)
      continue
    }
    const existing = byRevision.get(record.revisionId)
    if (existing) {
      duplicateRevisions.push({ first: existing, duplicate: record })
      continue
    }
    byRevision.set(record.revisionId, record)
  }

  const supersededIds = new Set()
  const cpQueue = []
  for (const record of byRevision.values()) {
    if (record.op === 'checkpoint' && record.checkpointOf) cpQueue.push(record.checkpointOf)
  }
  while (cpQueue.length) {
    const targetId = cpQueue.shift()
    if (supersededIds.has(targetId)) continue
    supersededIds.add(targetId)
    const target = byRevision.get(targetId)
    if (!target) continue
    for (const parentId of target.parentRevisionIds) cpQueue.push(parentId)
    if (target.op === 'checkpoint' && target.checkpointOf) cpQueue.push(target.checkpointOf)
  }

  for (const record of byRevision.values()) {
    for (const parentId of record.parentRevisionIds) {
      if (otherDocumentRevisionIds.has(parentId)) {
        crossDocumentParents.push({ revisionId: record.revisionId, parentId })
      } else if (!byRevision.has(parentId) && !supersededIds.has(record.revisionId)) {
        missingAncestors.push({ revisionId: record.revisionId, missingParentId: parentId })
      }
    }
  }

  const inDegree = new Map()
  const children = new Map()
  for (const id of byRevision.keys()) {
    inDegree.set(id, 0)
    children.set(id, [])
  }
  for (const record of byRevision.values()) {
    for (const parentId of record.parentRevisionIds) {
      if (!byRevision.has(parentId)) continue
      children.get(parentId).push(record.revisionId)
      inDegree.set(record.revisionId, inDegree.get(record.revisionId) + 1)
    }
  }
  const queue = []
  for (const [id, deg] of inDegree.entries()) if (deg === 0) queue.push(id)
  let visited = 0
  while (queue.length) {
    const id = queue.shift()
    visited += 1
    for (const childId of children.get(id)) {
      const next = inDegree.get(childId) - 1
      inDegree.set(childId, next)
      if (next === 0) queue.push(childId)
    }
  }
  const hasCycle = visited !== byRevision.size

  const referencedParents = new Set()
  for (const record of byRevision.values()) {
    for (const parentId of record.parentRevisionIds) referencedParents.add(parentId)
  }
  const heads = [...byRevision.values()].filter(record => !referencedParents.has(record.revisionId) && !supersededIds.has(record.revisionId))

  const corrupted = hasCycle || selfReferences.length > 0 || crossDocumentParents.length > 0
    || duplicateRevisions.length > 0 || malformed.length > 0
  const incomplete = incompleteDiscovery || unavailable.length > 0 || missingAncestors.length > 0

  let status
  if (corrupted) status = 'corrupted'
  else if (incomplete) status = 'incomplete'
  else if (heads.length === 0) status = 'empty'
  else if (heads.length === 1) status = heads[0].op === 'tombstone' ? 'deleted' : 'clean'
  else status = heads.some(head => head.op === 'tombstone') ? 'tombstone-conflict' : 'fork'

  return {
    status,
    heads,
    canWrite: status === 'empty' || status === 'clean',
    revisions: byRevision,
    supersededIds,
    hasCycle,
    malformed,
    unavailable,
    duplicateRevisions,
    selfReferences,
    crossDocumentParents,
    missingAncestors,
  }
}
