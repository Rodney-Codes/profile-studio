import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import {
  analyzeRevisionGraph,
  buildRevisionAppProperties,
  canonicalJson,
  createRevisionEnvelope,
  parentsOverflowMarker,
  parseAppPropertyParents,
  validateRevisionEnvelope,
  verifyRevisionMetadataConsistency,
} from '../../src/revisionGraph.js'
import { createPendingRevisionStore, pendingRevisionKey } from '../../src/pendingRevisionStore.js'

const sampleResume = {
  templateId: 'blocks',
  appearanceId: 'classic',
  content: {
    name: 'Dana Test',
    blocks: [{ id: 'summary', level: 1, heading: 'Summary', body: 'Hello', fields: [], format: 'paragraph' }],
  },
}

function memoryStorage({ failWrite = false } = {}) {
  const data = new Map()
  return {
    data,
    getItem(key) { return data.has(key) ? data.get(key) : null },
    setItem(key, value) {
      if (failWrite) throw new Error('QuotaExceededError')
      data.set(key, String(value))
    },
    removeItem(key) { data.delete(key) },
  }
}

test('F2/F7: deterministic serialization distinguishes contentHash from revisionHash and validates metadata', async () => {
  const docId = '11111111-1111-4111-8111-111111111111'
  const revId = '22222222-2222-4222-8222-222222222222'
  const envA = await createRevisionEnvelope({
    documentId: docId,
    revisionId: revId,
    parentRevisionIds: [],
    op: 'save',
    name: 'Engineering Resume',
    resume: sampleResume,
    portfolio: null,
  })
  const reorderedResume = {
    appearanceId: 'classic',
    content: {
      blocks: [{ format: 'paragraph', fields: [], body: 'Hello', heading: 'Summary', level: 1, id: 'summary' }],
      name: 'Dana Test',
    },
    templateId: 'blocks',
  }
  const envB = await createRevisionEnvelope({
    documentId: docId,
    revisionId: '33333333-3333-4333-8333-333333333333',
    parentRevisionIds: [revId],
    op: 'save',
    name: 'Engineering Resume',
    resume: reorderedResume,
    portfolio: null,
  })

  assert.equal(canonicalJson({ b: 1, a: 2 }), '{"a":2,"b":1}')
  assert.equal(envA.contentHash, envB.contentHash)
  assert.notEqual(envA.revisionHash, envB.revisionHash)
  assert.equal((await validateRevisionEnvelope(envA)).valid, true)
  assert.equal((await validateRevisionEnvelope({ ...envA, name: 'Tampered' })).valid, false)

  const props = buildRevisionAppProperties(envB)
  assert.equal(verifyRevisionMetadataConsistency({ name: 'Engineering Resume', appProperties: props }, envB), null)
  assert.match(
    verifyRevisionMetadataConsistency({ name: 'Wrong Name', appProperties: props }, envB),
    /display name mismatch/,
  )

  // 4+ UUID parents exceed 124-byte appProperties limit and must use overflow marker without truncation.
  const manyParents = [
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
  ]
  const mergeEnv = await createRevisionEnvelope({
    documentId: docId,
    revisionId: '44444444-4444-4444-8444-444444444444',
    parentRevisionIds: manyParents,
    op: 'save',
    name: 'Engineering Resume',
    resume: sampleResume,
    portfolio: null,
  })
  const mergeProps = buildRevisionAppProperties(mergeEnv)
  assert.equal(mergeProps.parents, parentsOverflowMarker)
  assert.equal(verifyRevisionMetadataConsistency({ name: 'Engineering Resume', appProperties: mergeProps }, mergeEnv), null)
})

test('F3/F5/F13: revision graph detects forks, tombstone conflicts, 3-parent merges, missing ancestors, and corruption', () => {
  const docId = 'doc-1'
  const base = { fileId: 'f1', documentId: docId, revisionId: 'r1', parentRevisionIds: [], op: 'save' }
  const left = { fileId: 'f2', documentId: docId, revisionId: 'r2', parentRevisionIds: ['r1'], op: 'save' }
  const right = { fileId: 'f3', documentId: docId, revisionId: 'r3', parentRevisionIds: ['r1'], op: 'rename' }
  const third = { fileId: 'f4', documentId: docId, revisionId: 'r4', parentRevisionIds: ['r1'], op: 'save' }
  const tomb = { fileId: 'f5', documentId: docId, revisionId: 'r5', parentRevisionIds: ['r1'], op: 'tombstone' }

  // Clean linear
  const linear = analyzeRevisionGraph([base, left], { documentId: docId })
  assert.equal(linear.status, 'clean')
  assert.equal(linear.canWrite, true)
  assert.deepEqual(linear.heads.map(h => h.revisionId), ['r2'])

  // Concurrent fork
  const fork = analyzeRevisionGraph([base, left, right], { documentId: docId })
  assert.equal(fork.status, 'fork')
  assert.equal(fork.canWrite, false)
  assert.equal(fork.heads.length, 2)

  // 3-parent resolution (no arbitrary 2-parent limit)
  const threeWayMerge = { fileId: 'f6', documentId: docId, revisionId: 'r6', parentRevisionIds: ['r2', 'r3', 'r4'], op: 'save' }
  const merged = analyzeRevisionGraph([base, left, right, third, threeWayMerge], { documentId: docId })
  assert.equal(merged.status, 'clean')
  assert.deepEqual(merged.heads.map(h => h.revisionId), ['r6'])

  // Tombstone vs edit conflict
  const tombConflict = analyzeRevisionGraph([base, left, tomb], { documentId: docId })
  assert.equal(tombConflict.status, 'tombstone-conflict')
  assert.equal(tombConflict.canWrite, false)

  // Tombstone resolved by restore
  const restored = { fileId: 'f7', documentId: docId, revisionId: 'r7', parentRevisionIds: ['r2', 'r5'], op: 'save' }
  assert.equal(analyzeRevisionGraph([base, left, tomb, restored], { documentId: docId }).status, 'clean')

  // Missing ancestor & incomplete discovery
  assert.equal(analyzeRevisionGraph([left], { documentId: docId }).status, 'incomplete')
  assert.equal(analyzeRevisionGraph([base, left], { documentId: docId, incompleteDiscovery: true }).status, 'incomplete')

  // Self-reference, cycle, cross-document parent, duplicate revisionId
  assert.equal(analyzeRevisionGraph([{ fileId: 'fx', documentId: docId, revisionId: 'rx', parentRevisionIds: ['rx'], op: 'save' }], { documentId: docId }).status, 'corrupted')
  assert.equal(analyzeRevisionGraph([
    { fileId: 'fa', documentId: docId, revisionId: 'ra', parentRevisionIds: ['rb'], op: 'save' },
    { fileId: 'fb', documentId: docId, revisionId: 'rb', parentRevisionIds: ['ra'], op: 'save' },
  ], { documentId: docId }).status, 'corrupted')
  assert.equal(analyzeRevisionGraph([
    { fileId: 'fx', documentId: docId, revisionId: 'rx', parentRevisionIds: ['other-doc-rev'], op: 'save' },
  ], { documentId: docId, otherDocumentRevisionIds: new Set(['other-doc-rev']) }).status, 'corrupted')
  assert.equal(analyzeRevisionGraph([base, { ...base, fileId: 'f1-dup' }], { documentId: docId }).status, 'corrupted')
})

test('F6/F10: Drive immutable write persists pending payload first and reconciles 404 retry, 409, trashed, and mismatch', async t => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const envelope = await createRevisionEnvelope({
    documentId: docId,
    revisionId: '22222222-2222-4222-8222-222222222222',
    parentRevisionIds: [],
    op: 'save',
    name: 'My Resume',
    resume: sampleResume,
    portfolio: null,
  })

  const driveFiles = new Map()
  let nextIdSeq = 1
  let uploadBehavior = 'ok'

  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input)
    if (url.pathname.endsWith('/about')) {
      return Response.json({ user: { permissionId: 'acct-1', displayName: 'User One' } })
    }
    if (url.pathname === '/drive/v3/files' && (!init.method || init.method === 'GET')) {
      const q = url.searchParams.get('q') ?? ''
      if (q.includes("value='folder'")) return Response.json({ files: [{ id: 'folder-1', ownedByMe: true }] })
      return Response.json({ incompleteSearch: false, files: [...driveFiles.values()] })
    }
    if (url.pathname === '/drive/v3/files/generateIds') {
      return Response.json({ ids: [`reserved-${nextIdSeq++}`] })
    }
    if (url.pathname.startsWith('/upload/drive/v3/files') && init.method === 'POST') {
      if (uploadBehavior === 'drop-before-create') throw new Error('Network dropped')
      const raw = await init.body.text()
      const parts = raw.split(/--folio-[^\r\n]+/)
      const meta = JSON.parse(parts[1].slice(parts[1].indexOf('\r\n\r\n') + 4).trim())
      const payload = parts[2].slice(parts[2].indexOf('\r\n\r\n') + 4).trim()
      if (uploadBehavior === '409-existing') {
        driveFiles.set(meta.id, {
          id: meta.id, name: meta.name, mimeType: 'application/json', parents: meta.parents,
          ownedByMe: true, trashed: false, appProperties: meta.appProperties, payload,
        })
        return new Response(JSON.stringify({ error: { code: 409 } }), { status: 409 })
      }
      const record = {
        id: meta.id, name: meta.name, mimeType: 'application/json', parents: meta.parents,
        ownedByMe: true, trashed: false, appProperties: meta.appProperties, payload,
      }
      driveFiles.set(meta.id, record)
      return Response.json(record)
    }
    if (url.pathname.startsWith('/drive/v3/files/') && (!init.method || init.method === 'GET')) {
      const id = url.pathname.split('/').at(-1)
      const record = driveFiles.get(id)
      if (!record) return new Response(null, { status: 404 })
      if (url.searchParams.get('alt') === 'media') {
        return new Response(record.payload, { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return Response.json(record)
    }
    throw new Error('Unexpected fetch: ' + url.href)
  })

  globalThis.window = {
    google: {
      accounts: {
        oauth2: {
          hasGrantedAllScopes: () => true,
          initTokenClient: ({ callback }) => ({
            requestAccessToken: () => callback({ access_token: 'tok-1', expires_in: 3600 }),
          }),
        },
      },
    },
  }
  t.after(() => { delete globalThis.window })

  const store = await connectDrive()

  const allow = () => {}

  // 1. Failing local pending-write persistence aborts before calling Drive.
  const failingPending = createPendingRevisionStore(memoryStorage({ failWrite: true }))
  await assert.rejects(store.writeImmutableRevision({ documentId: docId, envelope, pendingStore: failingPending, assertSessionActive: allow }), /Could not persist pending revision/)
  assert.equal(driveFiles.size, 0)

  // 2. Network drop before create -> 404 on reconcile -> retries with same reservedId & exact payload.
  const storage = memoryStorage()
  const pendingStore = createPendingRevisionStore(storage)
  uploadBehavior = 'drop-before-create'
  await assert.rejects(store.writeImmutableRevision({ documentId: docId, envelope, pendingStore, assertSessionActive: allow }), /Network dropped/)
  const savedPending = pendingStore.read('acct-1', docId)
  assert.equal(savedPending.fileId, 'reserved-2')
  assert.equal(pendingStore.read('acct-2', docId), null) // Account-scoped recovery

  uploadBehavior = 'ok'
  const retried = await store.reconcilePendingRevision(docId, pendingStore, { assertSessionActive: allow })
  assert.equal(retried.status, 'retried')
  assert.equal(retried.file.id, 'reserved-2')
  assert.equal(pendingStore.read('acct-1', docId), null)

  // 3. 409 conflict reconciles against existing matching file without creating duplicate.
  uploadBehavior = '409-existing'
  const reconciled = await store.writeImmutableRevision({ documentId: docId, envelope, pendingStore, assertSessionActive: allow })
  assert.equal(reconciled.status, 'reconciled')
  assert.equal(pendingStore.read('acct-1', docId), null)

  // 4. Trashed reserved file and mismatched content fail safely without clearing pending record.
  pendingStore.save({
    account: 'acct-1', documentId: docId, revisionId: envelope.revisionId, fileId: 'reserved-trashed',
    revisionHash: envelope.revisionHash, contentHash: envelope.contentHash,
    name: envelope.name, appProperties: buildRevisionAppProperties(envelope), envelopeJson: JSON.stringify(envelope),
  })
  driveFiles.set('reserved-trashed', {
    id: 'reserved-trashed', name: envelope.name, ownedByMe: true, trashed: true,
    appProperties: buildRevisionAppProperties(envelope), payload: JSON.stringify(envelope),
  })
  await assert.rejects(store.reconcilePendingRevision(docId, pendingStore, { assertSessionActive: allow }), { code: 'trashed-revision' })
  assert.ok(pendingStore.read('acct-1', docId))

  driveFiles.set('reserved-trashed', {
    id: 'reserved-trashed', name: envelope.name, ownedByMe: true, trashed: false,
    appProperties: { ...buildRevisionAppProperties(envelope), revisionHash: 'f'.repeat(64) },
    payload: JSON.stringify(envelope),
  })
  await assert.rejects(store.reconcilePendingRevision(docId, pendingStore, { assertSessionActive: allow }), { code: 'revision-mismatch' })
  assert.ok(pendingStore.read('acct-1', docId))
  pendingStore.clear('acct-1', docId)

  // 5. Discovery returns valid records.
  const listed = await store.listRevisionDocuments({ documentId: docId })
  assert.equal(listed.records.length, 3)
})

test('S1/S3/S4/S7/S9: strict envelope, missing parent metadata, byte limits, corrupted pending store, and graph order independence', async () => {
  const docId = '11111111-1111-4111-8111-111111111111'
  const revId = '22222222-2222-4222-8222-222222222222'

  // S7: Reject unsupported JSON values (Date, Map, NaN) and unknown top-level properties.
  assert.throws(() => canonicalJson({ when: new Date() }), TypeError)
  assert.throws(() => canonicalJson({ map: new Map() }), TypeError)
  assert.throws(() => canonicalJson({ num: Number.NaN }), TypeError)

  const validSave = await createRevisionEnvelope({
    documentId: docId, revisionId: revId, parentRevisionIds: [], op: 'save', name: 'R1', resume: sampleResume, portfolio: null,
  })
  assert.equal((await validateRevisionEnvelope({ ...validSave, extraField: 'bad' })).valid, false)
  assert.match(verifyRevisionMetadataConsistency({ name: '', appProperties: buildRevisionAppProperties(validSave) }, validSave), /display name/)

  // S7: Tombstone & rename envelope validation.
  const validRename = await createRevisionEnvelope({
    documentId: docId, revisionId: '33333333-3333-4333-8333-333333333333',
    parentRevisionIds: [revId], op: 'rename', name: 'Renamed Resume', resume: sampleResume, portfolio: null,
  })
  assert.equal((await validateRevisionEnvelope(validRename)).valid, true)
  const validTomb = await createRevisionEnvelope({
    documentId: docId, revisionId: '44444444-4444-4444-8444-444444444444',
    parentRevisionIds: [validRename.revisionId], op: 'tombstone', name: 'Renamed Resume',
  })
  assert.equal((await validateRevisionEnvelope(validTomb)).valid, true)
  assert.equal((await validateRevisionEnvelope({ ...validTomb, resume: sampleResume })).valid, false)

  // S3: Missing parent metadata (undefined) != explicit empty string ''.
  assert.deepEqual(parseAppPropertyParents({}), { overflow: false, parentRevisionIds: null })
  assert.deepEqual(parseAppPropertyParents({ parents: '' }), { overflow: false, parentRevisionIds: [] })

  // S4: Actual UTF-8 byte boundary (124 bytes key+value).
  const longDocId = 'a'.repeat(120) // 'documentId' (10) + 120 = 130 > 124
  assert.throws(() => buildRevisionAppProperties({ ...validSave, documentId: longDocId }), /exceeds 124 UTF-8 bytes/)

  // S1: Corrupted pending record fails closed and cannot be overwritten.
  const storage = memoryStorage()
  const pendingStore = createPendingRevisionStore(storage)
  const key = pendingRevisionKey('acct-1', docId)
  storage.setItem(key, '{not-valid-json')
  assert.throws(() => pendingStore.read('acct-1', docId), { code: 'corrupted-pending' })
  assert.equal(storage.getItem(key), '{not-valid-json') // Preserved!
  assert.throws(() => pendingStore.save({
    account: 'acct-1', documentId: docId, revisionId: revId, fileId: 'f-1',
    revisionHash: validSave.revisionHash, contentHash: validSave.contentHash,
    name: validSave.name, appProperties: buildRevisionAppProperties(validSave), envelopeJson: JSON.stringify(validSave),
  }), { code: 'pending-exists' })

  // Empty, deleted, and order-independent graph states.
  assert.equal(analyzeRevisionGraph([], { documentId: docId }).status, 'empty')
  assert.equal(analyzeRevisionGraph([
    { fileId: 'f1', documentId: docId, revisionId: 'r1', parentRevisionIds: [], op: 'save' },
    { fileId: 'f2', documentId: docId, revisionId: 'r2', parentRevisionIds: ['r1'], op: 'tombstone' },
  ], { documentId: docId }).status, 'deleted')

  const g1 = analyzeRevisionGraph([
    { fileId: 'f2', documentId: docId, revisionId: 'r2', parentRevisionIds: ['r1'], op: 'save' },
    { fileId: 'f1', documentId: docId, revisionId: 'r1', parentRevisionIds: [], op: 'save' },
  ], { documentId: docId })
  const g2 = analyzeRevisionGraph([
    { fileId: 'f1', documentId: docId, revisionId: 'r1', parentRevisionIds: [], op: 'save' },
    { fileId: 'f2', documentId: docId, revisionId: 'r2', parentRevisionIds: ['r1'], op: 'save' },
  ], { documentId: docId })
  assert.deepEqual(g1.heads, g2.heads)
})

test('S2/S5/S6/S9: query validation, tampered pending payload, folder/MIME mismatch, overflow failures, 409 retry, and expiry', async t => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const otherDocId = '99999999-9999-4999-8999-999999999999'
  const envelope = await createRevisionEnvelope({
    documentId: docId,
    revisionId: '22222222-2222-4222-8222-222222222222',
    parentRevisionIds: [],
    op: 'save',
    name: 'My Resume',
    resume: sampleResume,
    portfolio: null,
  })
  const overflowEnv = await createRevisionEnvelope({
    documentId: docId,
    revisionId: '33333333-3333-4333-8333-333333333333',
    parentRevisionIds: [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
    ],
    op: 'save',
    name: 'My Resume',
    resume: sampleResume,
    portfolio: null,
  })
  const otherDocEnv = await createRevisionEnvelope({
    documentId: otherDocId,
    revisionId: '44444444-4444-4444-8444-444444444444',
    parentRevisionIds: [],
    op: 'save',
    name: 'Other Resume',
    resume: sampleResume,
    portfolio: null,
  })

  let incompleteSearch = false
  let overflowStatus = 200
  let retryPostStatus = 200
  let expireSession = false
  const files = new Map()

  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input)
    if (url.pathname.endsWith('/about')) {
      return Response.json({ user: { permissionId: 'acct-1', displayName: 'User One' } })
    }
    if (expireSession) return new Response(null, { status: 401 })
    if (url.pathname === '/drive/v3/files' && (!init.method || init.method === 'GET')) {
      const q = url.searchParams.get('q') ?? ''
      if (q.includes("value='folder'")) return Response.json({ files: [{ id: 'folder-1', ownedByMe: true }] })
      return Response.json({ incompleteSearch, files: [...files.values()] })
    }
    if (url.pathname.startsWith('/upload/drive/v3/files') && init.method === 'POST') {
      if (retryPostStatus === 409) return new Response(JSON.stringify({ error: { code: 409 } }), { status: 409 })
      return Response.json(files.get('reserved-retry'))
    }
    if (url.pathname.startsWith('/drive/v3/files/') && (!init.method || init.method === 'GET')) {
      const id = url.pathname.split('/').at(-1)
      if (id === 'overflow-file' && url.searchParams.get('alt') === 'media' && overflowStatus !== 200) {
        return new Response(null, { status: overflowStatus })
      }
      const record = files.get(id)
      if (!record) return new Response(null, { status: 404 })
      if (url.searchParams.get('alt') === 'media') {
        return new Response(record.payload, { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return Response.json(record)
    }
    throw new Error('Unexpected fetch: ' + url.href)
  })

  globalThis.window = {
    google: { accounts: { oauth2: {
      hasGrantedAllScopes: () => true,
      initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok-1', expires_in: 3600 }) }),
    } } },
  }
  t.after(() => { delete globalThis.window })
  const store = await connectDrive()

  // S2: Invalid documentId rejected before Drive request.
  await assert.rejects(store.listRevisionDocuments({ documentId: "' or 1=1" }), /Invalid document identity/)

  // S6: Incomplete discovery throws.
  incompleteSearch = true
  await assert.rejects(store.listRevisionDocuments({ documentId: docId }), /incomplete document list/)
  incompleteSearch = false

  // S6: Overflow media-read failure marks only affected record unavailable; unrelated doc succeeds; 401 propagates.
  files.set('overflow-file', {
    id: 'overflow-file', name: overflowEnv.name, mimeType: 'application/json', parents: ['folder-1'],
    ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(overflowEnv), payload: JSON.stringify(overflowEnv),
  })
  files.set('other-file', {
    id: 'other-file', name: otherDocEnv.name, mimeType: 'application/json', parents: ['folder-1'],
    ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(otherDocEnv), payload: JSON.stringify(otherDocEnv),
  })
  overflowStatus = 503
  const listed = await store.listRevisionDocuments()
  const overflowRec = listed.records.find(r => r.fileId === 'overflow-file')
  const otherRec = listed.records.find(r => r.fileId === 'other-file')
  assert.equal(overflowRec.unavailable, true)
  assert.equal(otherRec.parentRevisionIds.length, 0)
  assert.equal(analyzeRevisionGraph([overflowRec], { documentId: docId }).status, 'incomplete')

  overflowStatus = 401
  await assert.rejects(store.listRevisionDocuments(), { code: 'expired' })
  overflowStatus = 200

  // Direct readRevisionRecord verification (valid + MIME/folder mismatch).
  const readOk = await store.readRevisionRecord(files.get('other-file'), 'folder-1')
  assert.equal(readOk.envelope.revisionId, otherDocEnv.revisionId)
  await assert.rejects(store.readRevisionRecord({ ...files.get('other-file'), mimeType: 'text/plain' }, 'folder-1'), /unavailable/)
  await assert.rejects(store.readRevisionRecord({ ...files.get('other-file'), parents: ['foreign-folder'] }, 'folder-1'), /unavailable/)

  const allow = () => {}

  // S5: Tampered pending payload rejected before upload.
  const storage = memoryStorage()
  const pendingStore = createPendingRevisionStore(storage)
  pendingStore.save({
    account: 'acct-1', documentId: docId, revisionId: envelope.revisionId, fileId: 'reserved-tampered',
    revisionHash: envelope.revisionHash, contentHash: envelope.contentHash,
    name: envelope.name, appProperties: buildRevisionAppProperties(envelope),
    envelopeJson: JSON.stringify({ ...envelope, name: 'Tampered' }),
  })
  await assert.rejects(store.reconcilePendingRevision(docId, pendingStore, { assertSessionActive: allow }), { code: 'corrupted-pending' })
  pendingStore.clear('acct-1', docId)

  // S5: Retry POST returning 409 reconciles against existing file; wrong folder/MIME rejected; 401 preserves pending state.
  pendingStore.save({
    account: 'acct-1', documentId: docId, revisionId: envelope.revisionId, fileId: 'reserved-retry',
    revisionHash: envelope.revisionHash, contentHash: envelope.contentHash,
    name: envelope.name, appProperties: buildRevisionAppProperties(envelope), envelopeJson: JSON.stringify(envelope),
  })
  retryPostStatus = 409
  // First 404 triggers POST retry -> 409 -> second reconcile finds file in Drive (simulate race).
  let getCount = 0
  const origFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input)
    if (url.pathname.endsWith('/reserved-retry') && (!init.method || init.method === 'GET') && !url.searchParams.get('alt')) {
      getCount += 1
      if (getCount === 1) return new Response(null, { status: 404 })
      return Response.json({
        id: 'reserved-retry', name: envelope.name, mimeType: 'application/json', parents: ['folder-1'],
        ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(envelope),
      })
    }
    if (url.pathname.endsWith('/reserved-retry') && url.searchParams.get('alt') === 'media') {
      return new Response(JSON.stringify(envelope), { status: 200 })
    }
    return origFetch(input, init)
  })
  const reconciled409 = await store.reconcilePendingRevision(docId, pendingStore, { assertSessionActive: allow })
  assert.equal(reconciled409.status, 'reconciled')
  assert.equal(pendingStore.read('acct-1', docId), null)

  // Auth expiry preserves pending state.
  pendingStore.save({
    account: 'acct-1', documentId: docId, revisionId: envelope.revisionId, fileId: 'reserved-exp',
    revisionHash: envelope.revisionHash, contentHash: envelope.contentHash,
    name: envelope.name, appProperties: buildRevisionAppProperties(envelope), envelopeJson: JSON.stringify(envelope),
  })
  expireSession = true
  await assert.rejects(store.reconcilePendingRevision(docId, pendingStore, { assertSessionActive: allow }), { code: 'expired' })
  assert.ok(pendingStore.read('acct-1', docId))
  expireSession = false
  pendingStore.clear('acct-1', docId)

  // B4: Omitting mandatory assertSessionActive fails closed; authority loss before 404 retry POST preserves pending state.
  await assert.rejects(store.writeImmutableRevision({ documentId: docId, envelope, pendingStore }), { code: 'inactive-session' })
  await assert.rejects(store.reconcilePendingRevision(docId, pendingStore), { code: 'inactive-session' })

  pendingStore.save({
    account: 'acct-1', documentId: docId, revisionId: envelope.revisionId, fileId: 'reserved-lost-auth',
    revisionHash: envelope.revisionHash, contentHash: envelope.contentHash,
    name: envelope.name, appProperties: buildRevisionAppProperties(envelope), envelopeJson: JSON.stringify(envelope),
  })
  let active = true
  let retryPostCalled = false
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input)
    if (url.pathname.endsWith('/reserved-lost-auth') && (!init.method || init.method === 'GET')) {
      active = false // Authority lost while metadata GET was in flight
      return new Response(null, { status: 404 })
    }
    if (url.pathname.startsWith('/upload/drive/v3/files') && init.method === 'POST') {
      retryPostCalled = true
      return Response.json({})
    }
    return origFetch(input, init)
  })
  await assert.rejects(
    store.reconcilePendingRevision(docId, pendingStore, {
      assertSessionActive: () => {
        if (!active) throw Object.assign(new Error('Inactive'), { code: 'inactive-session' })
      },
    }),
    { code: 'inactive-session' },
  )
  assert.equal(retryPostCalled, false)
  assert.ok(pendingStore.read('acct-1', docId))
})
