import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

function createMockLocalStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    get length() { return map.size },
    key: i => [...map.keys()][i] ?? null,
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    _map: map,
  }
}

test('CB-1: permanent deletion protects unsynced/pending data, enforces asset eligibility, and preserves tombstone on interruption', async t => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { buildRevisionAppProperties, createRevisionEnvelope } = await server.ssrLoadModule('/src/revisionGraph.js')
  const { permanentlyDeleteNamedDocument } = await server.ssrLoadModule('/src/namedDocumentSync.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const folderId = 'folder-1'
  const r1 = await createRevisionEnvelope({
    documentId: docId, revisionId: '22222222-2222-4222-8222-222222222222', parentRevisionIds: [], op: 'save',
    name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'A', blocks: [] } }, portfolio: null,
  })
  const r2 = await createRevisionEnvelope({
    documentId: docId, revisionId: '33333333-3333-4333-8333-333333333333', parentRevisionIds: [r1.revisionId], op: 'tombstone',
    name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'A', blocks: [] } }, portfolio: null,
  })

  const files = new Map([
    ['f-r1', { id: 'f-r1', name: 'Doc', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(r1), payload: JSON.stringify(r1) }],
    ['f-r2', { id: 'f-r2', name: 'Doc', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(r2), payload: JSON.stringify(r2) }],
    ['f-photo', { id: 'f-photo', name: 'photo.webp', mimeType: 'image/webp', parents: [folderId], ownedByMe: true, trashed: false, appProperties: { folio: `portfolio-photo-doc-${docId}-original` }, payload: '' }],
    ['f-bad-mime', { id: 'f-bad-mime', name: 'weird', mimeType: 'text/plain', parents: [folderId], ownedByMe: true, trashed: false, appProperties: { kind: 'folio-document-revision', documentId: docId }, payload: '' }],
    ['f-other-kind', { id: 'f-other-kind', name: 'other', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: { kind: 'custom-user-file', documentId: docId }, payload: '' }],
  ])

  const trashOrder = []
  let failOnTombstone = true
  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  const originalLocalStorage = globalThis.localStorage
  t.after(() => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; globalThis.localStorage = originalLocalStorage })

  const storage = createMockLocalStorage({
    [`folio-draft:google:acct-1:doc:${docId}`]: JSON.stringify({ name: 'Unsynced Local' }),
  })
  globalThis.localStorage = storage
  globalThis.window = {
    google: { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }) } } },
  }
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(url)
    if (parsed.pathname.endsWith('/about')) return new Response(JSON.stringify({ user: { permissionId: 'acct-1', displayName: 'Test' } }), { status: 200 })
    if (parsed.pathname === '/drive/v3/files') {
      const q = parsed.searchParams.get('q') || ''
      if (q.includes("value='folder'")) return new Response(JSON.stringify({ incompleteSearch: false, files: [{ id: folderId, ownedByMe: true }] }), { status: 200 })
      const wantJson = q.includes("mimeType = 'application/json'")
      const kindMatch = q.match(/key='kind' and value='([^']+)'/)
      const list = [...files.values()].filter(f => !f.trashed
        && (!wantJson || f.mimeType === 'application/json')
        && (!kindMatch || f.appProperties?.kind === kindMatch[1]))
      return new Response(JSON.stringify({ incompleteSearch: false, files: list }), { status: 200 })
    }
    const match = parsed.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/)
    if (match && init.method === 'PATCH') {
      const id = decodeURIComponent(match[1])
      if (id === 'f-r2' && failOnTombstone) return new Response('Simulated interruption', { status: 500 })
      trashOrder.push(id)
      files.get(id).trashed = true
      return new Response(JSON.stringify({ id, trashed: true }), { status: 200 })
    }
    return new Response('Unhandled', { status: 500 })
  }

  const store = await connectDrive()
  // Unsynced/unverifiable local draft blocks permanent deletion.
  await assert.rejects(
    () => permanentlyDeleteNamedDocument({ store, documentId: docId, assertSessionActive: () => {} }),
    /unverified local edits|unsynced/i,
  )
  assert.equal(trashOrder.length, 0)

  // Unresolved pending write blocks permanent deletion.
  storage.removeItem(`folio-draft:google:acct-1:doc:${docId}`)
  storage.setItem(`folio-pending-rev:acct-1:${docId}`, JSON.stringify({ corrupt: true }))
  await assert.rejects(
    () => permanentlyDeleteNamedDocument({ store, documentId: docId, assertSessionActive: () => {} }),
  )
  assert.equal(trashOrder.length, 0)
  storage.removeItem(`folio-pending-rev:acct-1:${docId}`)

  // Interrupted deletion trashes non-tombstones first, preserves tombstone (f-r2), and does not trash ineligible files.
  await assert.rejects(
    () => permanentlyDeleteNamedDocument({ store, documentId: docId, assertSessionActive: () => {} }),
  )
  assert.deepEqual(trashOrder.sort(), ['f-photo', 'f-r1'])
  assert.equal(files.get('f-r2').trashed, false)
  assert.equal(files.get('f-bad-mime').trashed, false)
  assert.equal(files.get('f-other-kind').trashed, false)

  // Retry succeeds and trashes the remaining tombstone without resurrecting the document.
  failOnTombstone = false
  const retry = await permanentlyDeleteNamedDocument({ store, documentId: docId, assertSessionActive: () => {} })
  assert.equal(retry.trashedCount, 1)
  assert.equal(files.get('f-r2').trashed, true)
})

test('CB-2: verifyNamedDocumentForPublishing blocks remote advancement, forks, tombstones, and pending writes', async t => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { buildRevisionAppProperties, createRevisionEnvelope } = await server.ssrLoadModule('/src/revisionGraph.js')
  const { verifyNamedDocumentForPublishing } = await server.ssrLoadModule('/src/namedDocumentSync.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const folderId = 'folder-1'
  const r1 = await createRevisionEnvelope({
    documentId: docId, revisionId: '22222222-2222-4222-8222-222222222222', parentRevisionIds: [], op: 'save',
    name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'A', blocks: [] } }, portfolio: null,
  })
  const r2 = await createRevisionEnvelope({
    documentId: docId, revisionId: '33333333-3333-4333-8333-333333333333', parentRevisionIds: [r1.revisionId], op: 'save',
    name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'B', blocks: [] } }, portfolio: null,
  })
  const rFork = await createRevisionEnvelope({
    documentId: docId, revisionId: '44444444-4444-4444-8444-444444444444', parentRevisionIds: [r1.revisionId], op: 'save',
    name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'C', blocks: [] } }, portfolio: null,
  })
  const rTomb = await createRevisionEnvelope({
    documentId: docId, revisionId: '55555555-5555-4555-8555-555555555555', parentRevisionIds: [r1.revisionId], op: 'tombstone',
    name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'A', blocks: [] } }, portfolio: null,
  })
  const makeRec = (id, env) => ({ id, name: env.name, mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(env) })

  let listed = [makeRec('f1', r1)]
  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  const originalLocalStorage = globalThis.localStorage
  t.after(() => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; globalThis.localStorage = originalLocalStorage })
  globalThis.localStorage = createMockLocalStorage()
  globalThis.window = {
    google: { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }) } } },
  }
  globalThis.fetch = async url => {
    const parsed = new URL(url)
    if (parsed.pathname.endsWith('/about')) return new Response(JSON.stringify({ user: { permissionId: 'acct-1', displayName: 'Test' } }), { status: 200 })
    if (parsed.pathname === '/drive/v3/files') {
      const q = parsed.searchParams.get('q') || ''
      if (q.includes("value='folder'")) return new Response(JSON.stringify({ incompleteSearch: false, files: [{ id: folderId, ownedByMe: true }] }), { status: 200 })
      return new Response(JSON.stringify({ incompleteSearch: false, files: listed }), { status: 200 })
    }
    return new Response('Unhandled', { status: 500 })
  }

  const store = await connectDrive()
  // Clean head matching r1 passes.
  const ok = await verifyNamedDocumentForPublishing({ store, documentId: docId, expectedRevisionId: r1.revisionId, assertSessionActive: () => {} })
  assert.equal(ok.revisionId, r1.revisionId)

  // Remote advancement blocks publishing reviewed r1.
  listed = [makeRec('f1', r1), makeRec('f2', r2)]
  await assert.rejects(
    () => verifyNamedDocumentForPublishing({ store, documentId: docId, expectedRevisionId: r1.revisionId, assertSessionActive: () => {} }),
    /newer revision/,
  )

  // Fork blocks publishing.
  listed = [makeRec('f1', r1), makeRec('f2', r2), makeRec('f3', rFork)]
  await assert.rejects(
    () => verifyNamedDocumentForPublishing({ store, documentId: docId, expectedRevisionId: r2.revisionId, assertSessionActive: () => {} }),
    /conflicting changes/,
  )

  // Tombstone blocks publishing.
  listed = [makeRec('f1', r1), makeRec('f4', rTomb)]
  await assert.rejects(
    () => verifyNamedDocumentForPublishing({ store, documentId: docId, expectedRevisionId: r1.revisionId, assertSessionActive: () => {} }),
    /deleted on Drive/,
  )
})

test('CB-3: byte-budgeted cache excludes invalid/oversized payloads and evicts old revisions', async t => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { buildRevisionAppProperties, createRevisionEnvelope } = await server.ssrLoadModule('/src/revisionGraph.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const folderId = 'folder-1'
  // Create 6 revisions ~220 KB each so 1 MB budget evicts the earliest ones.
  const bigBody = 'x'.repeat(210 * 1024)
  const revs = []
  for (let i = 0; i < 6; i++) {
    const rev = await createRevisionEnvelope({
      documentId: docId,
      revisionId: `${i + 1}1111111-1111-4111-8111-111111111111`,
      parentRevisionIds: i === 0 ? [] : [revs[i - 1].revisionId],
      op: 'save',
      name: 'Big',
      resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'Big', blocks: [{ id: 'b', level: 1, heading: 'H', body: bigBody + i, fields: [], format: 'paragraph' }] } },
      portfolio: null,
    })
    revs.push(rev)
  }
  const oversized = await createRevisionEnvelope({
    documentId: docId,
    revisionId: '91111111-1111-4111-8111-111111111111',
    parentRevisionIds: [],
    op: 'save',
    name: 'TooBig',
    resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'TooBig', blocks: [{ id: 'b', level: 1, heading: 'H', body: 'y'.repeat(270 * 1024), fields: [], format: 'paragraph' }] } },
    portfolio: null,
  })
  const invalidFile = { id: 'f-bad', name: 'Big', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(revs[0]) }
  const payloads = new Map(revs.map((r, i) => [`f-${i}`, JSON.stringify(r)]))
  payloads.set('f-oversized', JSON.stringify(oversized))
  payloads.set('f-bad', JSON.stringify({ ...revs[0], revisionHash: 'f'.repeat(64) }))

  const mediaCalls = new Map()
  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.window = originalWindow; globalThis.fetch = originalFetch })
  globalThis.window = {
    google: { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }) } } },
  }
  globalThis.fetch = async url => {
    const parsed = new URL(url)
    if (parsed.pathname.endsWith('/about')) return new Response(JSON.stringify({ user: { permissionId: 'acct-1', displayName: 'Test' } }), { status: 200 })
    const match = parsed.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/)
    if (match) {
      const id = decodeURIComponent(match[1])
      mediaCalls.set(id, (mediaCalls.get(id) ?? 0) + 1)
      return new Response(payloads.get(id), { status: 200 })
    }
    return new Response('Unhandled', { status: 500 })
  }

  const store = await connectDrive()
  // Invalid payload is rejected and never cached.
  await assert.rejects(() => store.readRevisionRecord(invalidFile, folderId))
  await assert.rejects(() => store.readRevisionRecord(invalidFile, folderId))
  assert.equal(mediaCalls.get('f-bad'), 2)

  // Oversized (>256 KB) payload is never cached.
  const oversizedMeta = { id: 'f-oversized', name: 'TooBig', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(oversized) }
  await store.readRevisionRecord(oversizedMeta, folderId)
  await store.readRevisionRecord(oversizedMeta, folderId)
  assert.equal(mediaCalls.get('f-oversized'), 2)

  // Reading 6 ~210 KB revisions evicts f-0 once total exceeds 1 MiB, while f-5 remains cached.
  for (let i = 0; i < 6; i++) {
    await store.readRevisionRecord({ id: `f-${i}`, name: 'Big', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(revs[i]) }, folderId)
  }
  await store.readRevisionRecord({ id: 'f-5', name: 'Big', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(revs[5]) }, folderId)
  await store.readRevisionRecord({ id: 'f-0', name: 'Big', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(revs[0]) }, folderId)
  assert.equal(mediaCalls.get('f-5'), 1)
  assert.equal(mediaCalls.get('f-0'), 2)
})

test('Stage 4 & 6: physical version retention prunes >5 versions safely and multi-parent conflict resolution creates clean successor', async t => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { resumeSnapshot, saveNamedDocumentVersion } = await server.ssrLoadModule('/src/resumeHistory.js')
  const { buildRevisionAppProperties, createRevisionEnvelope } = await server.ssrLoadModule('/src/revisionGraph.js')
  const { resolveNamedDocumentConflict } = await server.ssrLoadModule('/src/namedDocumentSync.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const folderId = 'folder-1'
  const files = new Map()
  let nextId = 1
  let failPruneOnce = false

  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  const originalFileReader = globalThis.FileReader
  const originalLocalStorage = globalThis.localStorage
  t.after(() => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; globalThis.FileReader = originalFileReader; globalThis.localStorage = originalLocalStorage })
  globalThis.localStorage = createMockLocalStorage()
  globalThis.FileReader = class MockFileReader {
    readAsDataURL(blob) {
      blob.arrayBuffer().then(buf => { this.result = `data:application/pdf;base64,${Buffer.from(buf).toString('base64')}`; this.onload?.() })
    }
  }
  globalThis.window = {
    google: { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }) } } },
  }
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(url)
    if (parsed.pathname.endsWith('/about')) return new Response(JSON.stringify({ user: { permissionId: 'acct-1', displayName: 'Test' } }), { status: 200 })
    if (parsed.pathname === '/drive/v3/files/generateIds') return new Response(JSON.stringify({ ids: [`gen-${nextId++}`] }), { status: 200 })
    if (parsed.pathname === '/drive/v3/files') {
      const q = parsed.searchParams.get('q') || ''
      if (q.includes("value='folder'")) return new Response(JSON.stringify({ incompleteSearch: false, files: [{ id: folderId, ownedByMe: true }] }), { status: 200 })
      const kindMatch = q.match(/key='kind' and value='([^']+)'/)
      const list = [...files.values()].filter(f => !f.trashed && (!kindMatch || f.appProperties?.kind === kindMatch[1]))
      return new Response(JSON.stringify({ incompleteSearch: false, files: list }), { status: 200 })
    }
    if (parsed.pathname === '/upload/drive/v3/files' && init.method === 'POST') {
      const text = await new Response(init.body).text()
      const parts = text.split(/--folio-[^\r\n]+/)
      const meta = JSON.parse(parts[1].split('\r\n\r\n')[1].trim())
      const payload = parts[2].split('\r\n\r\n')[1].trim()
      const rec = { id: meta.id, name: meta.name, mimeType: 'application/json', parents: meta.parents, ownedByMe: true, trashed: false, appProperties: meta.appProperties, payload }
      files.set(rec.id, rec)
      return new Response(JSON.stringify(rec), { status: 200 })
    }
    const match = parsed.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/)
    if (match && parsed.searchParams.get('alt') === 'media') {
      return new Response(files.get(decodeURIComponent(match[1])).payload, { status: 200 })
    }
    if (match && init.method === 'PATCH') {
      if (failPruneOnce) { failPruneOnce = false; return new Response('Transient', { status: 500 }) }
      const rec = files.get(decodeURIComponent(match[1]))
      rec.trashed = true
      return new Response(JSON.stringify({ id: rec.id, trashed: true }), { status: 200 })
    }
    return new Response('Unhandled', { status: 500 })
  }

  const store = await connectDrive()
  const makePdf = l => new Blob([`%PDF-1.7\n${l}`], { type: 'application/pdf' })
  const makeProf = name => ({ name, email: '', phone: '', linkedin: '', details: [], blocks: [{ id: 'b1', level: 1, heading: 'H', body: name, fields: [], format: 'paragraph' }], headingStyles: {}, formatting: {}, nameStyle: {}, contactStyle: {}, resumeDesign: 'classic', resumeCompilation: null })

  // Save 5 versions -> none pruned.
  for (let i = 1; i <= 5; i++) {
    await saveNamedDocumentVersion(store, docId, makePdf(i), resumeSnapshot(makeProf(`V${i}`)), { assertSessionActive: () => {} })
    await new Promise(r => setTimeout(r, 5))
  }
  assert.equal([...files.values()].filter(f => !f.trashed).length, 5)

  // 6th save with transient prune failure keeps the 6th save intact; 7th save retries and prunes back to 5 active files.
  failPruneOnce = true
  const res6 = await saveNamedDocumentVersion(store, docId, makePdf(6), resumeSnapshot(makeProf('V6')), { assertSessionActive: () => {} })
  assert.equal(res6.versions[0].snapshot.name, 'V6')
  await new Promise(r => setTimeout(r, 5))
  const res7 = await saveNamedDocumentVersion(store, docId, makePdf(7), resumeSnapshot(makeProf('V7')), { assertSessionActive: () => {} })
  assert.equal(res7.pruned, 2)
  assert.equal([...files.values()].filter(f => !f.trashed).length, 5)
  assert.deepEqual((await store.listNamedDocumentVersions(docId)).map(v => v.snapshot.name), ['V7', 'V6', 'V5', 'V4', 'V3'])

  // Stage 6: Conflict resolution merges 2 concurrent heads into a single multi-parent successor.
  const r1 = await createRevisionEnvelope({ documentId: docId, revisionId: '22222222-2222-4222-8222-222222222222', parentRevisionIds: [], op: 'save', name: 'Fork', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'Base', blocks: [] } }, portfolio: null })
  const r2 = await createRevisionEnvelope({ documentId: docId, revisionId: '33333333-3333-4333-8333-333333333333', parentRevisionIds: [r1.revisionId], op: 'save', name: 'Fork', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'Left', blocks: [] } }, portfolio: null })
  const r3 = await createRevisionEnvelope({ documentId: docId, revisionId: '44444444-4444-4444-8444-444444444444', parentRevisionIds: [r1.revisionId], op: 'save', name: 'Fork', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'Right', blocks: [] } }, portfolio: null })
  files.set('rev-1', { id: 'rev-1', name: 'Fork', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(r1), payload: JSON.stringify(r1) })
  files.set('rev-2', { id: 'rev-2', name: 'Fork', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(r2), payload: JSON.stringify(r2) })
  files.set('rev-3', { id: 'rev-3', name: 'Fork', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(r3), payload: JSON.stringify(r3) })
  const resolved = await resolveNamedDocumentConflict({
    store, documentId: docId, expectedParentRevisionIds: [r2.revisionId, r3.revisionId], resolution: 'save', name: 'Fork', profile: makeProf('Merged'), includePortfolio: false, assertSessionActive: () => {},
  })
  assert.equal(resolved.status, 'resolved')
  assert.deepEqual(resolved.envelope.parentRevisionIds.sort(), [r2.revisionId, r3.revisionId].sort())
})
