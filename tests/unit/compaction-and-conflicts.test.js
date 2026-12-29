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

function setupMockDrive(files, folderId = 'folder-1', { failTrashAt = Infinity } = {}) {
  let nextId = 1
  let trashCalls = 0
  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  globalThis.window = {
    google: {
      accounts: {
        oauth2: {
          hasGrantedAllScopes: () => true,
          initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }),
        },
      },
    },
  }
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(url)
    if (parsed.pathname.endsWith('/about')) {
      return new Response(JSON.stringify({ user: { permissionId: 'acct-1', displayName: 'Test' } }), { status: 200 })
    }
    if (parsed.pathname === '/drive/v3/files/generateIds') {
      return new Response(JSON.stringify({ ids: [`gen-cp-${nextId++}`] }), { status: 200 })
    }
    if (parsed.pathname === '/drive/v3/files') {
      const q = parsed.searchParams.get('q') || ''
      if (q.includes("value='folder'")) {
        return new Response(JSON.stringify({ incompleteSearch: false, files: [{ id: folderId, ownedByMe: true }] }), { status: 200 })
      }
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
      const rec = files.get(decodeURIComponent(match[1]))
      return rec ? new Response(rec.payload, { status: 200 }) : new Response('Not found', { status: 404 })
    }
    if (match && init.method === 'PATCH') {
      trashCalls++
      if (trashCalls === failTrashAt) return new Response('Simulated trash interruption', { status: 500 })
      const rec = files.get(decodeURIComponent(match[1]))
      rec.trashed = true
      return new Response(JSON.stringify({ id: rec.id, trashed: true }), { status: 200 })
    }
    return new Response('Unhandled', { status: 500 })
  }
  return () => {
    globalThis.window = originalWindow
    globalThis.fetch = originalFetch
  }
}

test('CB-4 & CB-5: rejects multi-way conflicts and stale conflict-review head sets', async t => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { buildRevisionAppProperties, createRevisionEnvelope } = await server.ssrLoadModule('/src/revisionGraph.js')
  const { loadNamedDocumentConflictHeads, resolveNamedDocumentConflict } = await server.ssrLoadModule('/src/namedDocumentSync.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const folderId = 'folder-1'
  const r1 = await createRevisionEnvelope({ documentId: docId, revisionId: '10000000-0000-4000-8000-000000000001', parentRevisionIds: [], op: 'save', name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'R1', blocks: [] } }, portfolio: null })
  const r2 = await createRevisionEnvelope({ documentId: docId, revisionId: '10000000-0000-4000-8000-000000000002', parentRevisionIds: [r1.revisionId], op: 'save', name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'R2', blocks: [] } }, portfolio: null })
  const r3 = await createRevisionEnvelope({ documentId: docId, revisionId: '10000000-0000-4000-8000-000000000003', parentRevisionIds: [r1.revisionId], op: 'save', name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'R3', blocks: [] } }, portfolio: null })
  const r4 = await createRevisionEnvelope({ documentId: docId, revisionId: '10000000-0000-4000-8000-000000000004', parentRevisionIds: [r1.revisionId], op: 'save', name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'R4', blocks: [] } }, portfolio: null })
  const r2Next = await createRevisionEnvelope({ documentId: docId, revisionId: '10000000-0000-4000-8000-000000000005', parentRevisionIds: [r2.revisionId], op: 'save', name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'R2B', blocks: [] } }, portfolio: null })
  const rTomb = await createRevisionEnvelope({ documentId: docId, revisionId: '10000000-0000-4000-8000-000000000006', parentRevisionIds: [r1.revisionId], op: 'tombstone', name: 'Doc', resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'R1', blocks: [] } }, portfolio: null })

  const makeFile = (id, env) => ({ id, name: env.name, mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(env), payload: JSON.stringify(env) })
  const files = new Map([['f1', makeFile('f1', r1)], ['f2', makeFile('f2', r2)], ['f3', makeFile('f3', r3)], ['f4', makeFile('f4', r4)]])

  const originalLocalStorage = globalThis.localStorage
  globalThis.localStorage = createMockLocalStorage()
  const restoreDrive = setupMockDrive(files, folderId)
  t.after(() => { restoreDrive(); globalThis.localStorage = originalLocalStorage })

  const store = await connectDrive()
  const prof = { name: 'Merged', email: '', phone: '', linkedin: '', details: [], blocks: [], headingStyles: {}, formatting: {}, nameStyle: {}, contactStyle: {}, resumeDesign: 'classic', resumeCompilation: null }

  // CB-4: 3-way fork is blocked in both load and resolve.
  await assert.rejects(
    () => loadNamedDocumentConflictHeads({ store, documentId: docId, folder: folderId, assertSessionActive: () => {} }),
    /more than two conflicting versions/,
  )
  await assert.rejects(
    () => resolveNamedDocumentConflict({ store, documentId: docId, expectedParentRevisionIds: [r2.revisionId, r3.revisionId, r4.revisionId], name: 'Doc', profile: prof, assertSessionActive: () => {} }),
    /more than two conflicting versions/,
  )

  // CB-4: tombstone-conflict with 2 edited heads + 1 tombstone head is blocked.
  files.delete('f4')
  files.set('f6', makeFile('f6', rTomb))
  await assert.rejects(
    () => loadNamedDocumentConflictHeads({ store, documentId: docId, folder: folderId, assertSessionActive: () => {} }),
    /multiple edited versions alongside a deletion/,
  )

  // CB-5: 2-way fork loaded, then one head advances remotely -> resolve rejects stale expectedParentRevisionIds.
  files.delete('f6')
  const loaded = await loadNamedDocumentConflictHeads({ store, documentId: docId, folder: folderId, assertSessionActive: () => {} })
  assert.equal(loaded.heads.length, 2)
  files.set('f5', makeFile('f5', r2Next))
  await assert.rejects(
    () => resolveNamedDocumentConflict({ store, documentId: docId, expectedParentRevisionIds: [r2.revisionId, r3.revisionId], name: 'Doc', profile: prof, assertSessionActive: () => {} }),
    /conflicting versions changed on Drive/,
  )

  // CB-5: tombstone introduced during review -> resolve rejects stale expectedParentRevisionIds.
  files.delete('f5')
  files.set('f6', makeFile('f6', rTomb))
  await assert.rejects(
    () => resolveNamedDocumentConflict({ store, documentId: docId, expectedParentRevisionIds: [r2.revisionId, r3.revisionId], name: 'Doc', profile: prof, assertSessionActive: () => {} }),
    /multiple edited versions|conflicting versions changed/,
  )
})

test('Stage 4: checkpoint compaction bounds revisions at 20, handles interruption, preserves versions, and blocks stale offline anchors', async t => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { analyzeRevisionGraph, buildRevisionAppProperties, createRevisionEnvelope } = await server.ssrLoadModule('/src/revisionGraph.js')
  const { compactNamedDocumentRevisions, syncNamedDocument } = await server.ssrLoadModule('/src/namedDocumentSync.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const folderId = 'folder-1'
  const files = new Map()
  const revs = []
  for (let i = 0; i < 20; i++) {
    const rev = await createRevisionEnvelope({
      documentId: docId,
      revisionId: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      parentRevisionIds: i === 0 ? [] : [revs[i - 1].revisionId],
      op: 'save',
      name: 'Compacted Resume',
      resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: `Rev ${i + 1}`, blocks: [] } },
      portfolio: null,
    })
    revs.push(rev)
    files.set(`r-${i}`, { id: `r-${i}`, name: rev.name, mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(rev), payload: JSON.stringify(rev) })
  }
  // Also store an explicit saved version that must remain untouched.
  files.set('ver-1', {
    id: 'ver-1', name: 'ver-1.json', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false,
    appProperties: { kind: 'folio-resume-version', documentId: docId, versionId: 'v1', savedAt: new Date().toISOString() },
    payload: '{}',
  })

  const originalLocalStorage = globalThis.localStorage
  globalThis.localStorage = createMockLocalStorage({
    [`folio-sync:acct-1:doc:${docId}`]: JSON.stringify({ revisionId: revs[19].revisionId }),
  })
  // Fail trash on the 4th PATCH call to simulate interrupted cleanup first!
  const restoreDrive = setupMockDrive(files, folderId, { failTrashAt: 4 })
  t.after(() => { restoreDrive(); globalThis.localStorage = originalLocalStorage })

  const store = await connectDrive()

  // Unresolved pending write blocks compaction.
  globalThis.localStorage.setItem(`folio-pending-rev:acct-1:${docId}`, JSON.stringify({ corrupt: true }))
  await assert.rejects(() => compactNamedDocumentRevisions({ store, documentId: docId, assertSessionActive: () => {} }))
  globalThis.localStorage.removeItem(`folio-pending-rev:acct-1:${docId}`)

  // Interrupted compaction: checkpoint is persisted and verified, 3 old files trashed before error, graph stays clean.
  const partial = await compactNamedDocumentRevisions({ store, documentId: docId, assertSessionActive: () => {} })
  assert.equal(partial.status, 'partial')
  const { records: midRecords } = await store.listRevisionDocuments({ documentId: docId })
  const midGraph = analyzeRevisionGraph(midRecords, { documentId: docId })
  assert.equal(midGraph.status, 'clean')
  assert.equal(midGraph.heads.length, 1)
  assert.equal(midGraph.heads[0].revisionId, partial.checkpointRevisionId)
  assert.equal(midGraph.heads[0].op, 'checkpoint')

  // Retry completes trashing remaining old revisions beyond keepRecent=10.
  const completed = await compactNamedDocumentRevisions({ store, documentId: docId, assertSessionActive: () => {} })
  assert.equal(completed.status, 'compacted')
  assert.equal(completed.trashedCount, 7) // 3 trashed earlier + 7 now = 10 oldest trashed; 10 recent + 1 checkpoint active.
  assert.equal(files.get('ver-1').trashed, false)

  const { records: finalRecords } = await store.listRevisionDocuments({ documentId: docId })
  const finalGraph = analyzeRevisionGraph(finalRecords, { documentId: docId })
  assert.equal(finalGraph.status, 'clean')
  assert.equal(finalGraph.heads[0].revisionId, completed.checkpointRevisionId)

  // Stale offline anchor (pointing to r18 instead of checkpoint) is blocked from silently overwriting.
  const prof = { name: 'Offline Edit', email: '', phone: '', linkedin: '', details: [], blocks: [], headingStyles: {}, formatting: {}, nameStyle: {}, contactStyle: {}, resumeDesign: 'classic', resumeCompilation: null }
  const staleSync = await syncNamedDocument({
    store, documentId: docId, name: 'Compacted Resume', baseRevisionId: revs[17].revisionId, profile: prof, assertSessionActive: () => {},
  })
  assert.equal(staleSync.status, 'conflict')
})

test('Stage 4 pre-activation: oldest-first trashing regardless of listing order, cp1->cp2 convergence, anchor hash update, and concurrent branch fork', async t => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { analyzeRevisionGraph, buildRevisionAppProperties, createRevisionEnvelope } = await server.ssrLoadModule('/src/revisionGraph.js')
  const { compactNamedDocumentRevisions } = await server.ssrLoadModule('/src/namedDocumentSync.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const folderId = 'folder-1'
  const files = new Map()
  const revs = []
  for (let i = 0; i < 20; i++) {
    const rev = await createRevisionEnvelope({
      documentId: docId,
      revisionId: `30000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      parentRevisionIds: i === 0 ? [] : [revs[i - 1].revisionId],
      op: 'save',
      name: 'Order Check',
      resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: `V${i + 1}`, blocks: [] } },
      portfolio: null,
    })
    revs.push(rev)
    files.set(`r-${i}`, { id: `r-${i}`, name: rev.name, mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(rev), payload: JSON.stringify(rev) })
  }

  let listingMode = 'newest-first'
  const trashOrder = []
  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  const originalLocalStorage = globalThis.localStorage
  const storage = createMockLocalStorage({
    [`folio-sync:acct-1:doc:${docId}`]: JSON.stringify({ revisionId: revs[19].revisionId, revisionHash: revs[19].revisionHash }),
  })
  globalThis.localStorage = storage
  globalThis.window = {
    google: { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }) } } },
  }
  let nextId = 1
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(url)
    if (parsed.pathname.endsWith('/about')) return new Response(JSON.stringify({ user: { permissionId: 'acct-1', displayName: 'Test' } }), { status: 200 })
    if (parsed.pathname === '/drive/v3/files/generateIds') return new Response(JSON.stringify({ ids: [`gen-ord-${nextId++}`] }), { status: 200 })
    if (parsed.pathname === '/drive/v3/files') {
      const q = parsed.searchParams.get('q') || ''
      if (q.includes("value='folder'")) return new Response(JSON.stringify({ incompleteSearch: false, files: [{ id: folderId, ownedByMe: true }] }), { status: 200 })
      let list = [...files.values()].filter(f => !f.trashed)
      if (listingMode === 'newest-first') list = list.reverse()
      else if (listingMode === 'shuffled') list = list.filter((_, idx) => idx % 2 === 1).concat(list.filter((_, idx) => idx % 2 === 0))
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
      const id = decodeURIComponent(match[1])
      trashOrder.push(id)
      files.get(id).trashed = true
      return new Response(JSON.stringify({ id, trashed: true }), { status: 200 })
    }
    return new Response('Unhandled', { status: 500 })
  }
  t.after(() => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; globalThis.localStorage = originalLocalStorage })

  const store = await connectDrive()
  // Generation 1 (cp1) under newest-first listing order -> trashes strictly oldest-first r-0..r-9.
  const cp1 = await compactNamedDocumentRevisions({ store, documentId: docId, assertSessionActive: () => {} })
  assert.equal(cp1.status, 'compacted')
  assert.deepEqual(trashOrder, Array.from({ length: 10 }, (_, i) => `r-${i}`))

  // Verify anchor.revisionId AND anchor.revisionHash were both updated to cp1.
  const updatedAnchor = JSON.parse(storage.getItem(`folio-sync:acct-1:doc:${docId}`))
  assert.equal(updatedAnchor.revisionId, cp1.checkpointRevisionId)
  assert.equal(updatedAnchor.revisionHash, JSON.parse(files.get('gen-ord-1').payload).revisionHash)

  // Add 9 more revisions on top of cp1 (total active = 10 old + cp1 + 9 new = 20) and compact under shuffled listing order (cp2).
  let prevId = cp1.checkpointRevisionId
  for (let i = 20; i < 29; i++) {
    const rev = await createRevisionEnvelope({
      documentId: docId,
      revisionId: `30000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      parentRevisionIds: [prevId],
      op: 'save',
      name: 'Order Check',
      resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: `V${i + 1}`, blocks: [] } },
      portfolio: null,
    })
    prevId = rev.revisionId
    files.set(`r-${i}`, { id: `r-${i}`, name: rev.name, mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(rev), payload: JSON.stringify(rev) })
  }
  listingMode = 'shuffled'
  trashOrder.length = 0
  const cp2 = await compactNamedDocumentRevisions({ store, documentId: docId, assertSessionActive: () => {} })
  assert.equal(cp2.status, 'compacted')
  // Oldest r-10..r-19 are trashed before gen-ord-1 (cp1), leaving 10 active (r-20..r-28 + cp2? Wait: 9 new + cp1 = 10 kept, plus cp2 = 11 active).
  assert.deepEqual(trashOrder, Array.from({ length: 10 }, (_, i) => `r-${i + 10}`))
  assert.equal([...files.values()].filter(f => !f.trashed).length, 11)

  // A legitimate concurrent branch alongside cp2 produces a fork.
  const branchRev = await createRevisionEnvelope({
    documentId: docId,
    revisionId: '30000000-0000-4000-8000-999999999999',
    parentRevisionIds: [cp1.checkpointRevisionId],
    op: 'save',
    name: 'Order Check',
    resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'Concurrent Branch', blocks: [] } },
    portfolio: null,
  })
  files.set('r-branch', { id: 'r-branch', name: branchRev.name, mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(branchRev), payload: JSON.stringify(branchRev) })
  const { records: forkRecords } = await store.listRevisionDocuments({ documentId: docId })
  const forkGraph = analyzeRevisionGraph(forkRecords, { documentId: docId })
  assert.equal(forkGraph.status, 'fork')
  assert.equal(forkGraph.heads.length, 2)
})
