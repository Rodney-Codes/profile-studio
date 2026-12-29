import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

test('named-document version history stores immutable Drive files, keeps 5-version display limit, and isolates by documentId', async t => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { resumeSnapshot, resumeVersionKind, saveNamedDocumentVersion } = await server.ssrLoadModule('/src/resumeHistory.js')

  const docA = '11111111-1111-4111-8111-111111111111'
  const docB = '22222222-2222-4222-8222-222222222222'
  const folderId = 'folder-1'
  const files = new Map()
  let nextId = 1

  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  const originalFileReader = globalThis.FileReader
  t.after(() => {
    globalThis.window = originalWindow
    globalThis.fetch = originalFetch
    globalThis.FileReader = originalFileReader
  })

  globalThis.FileReader = class MockFileReader {
    readAsDataURL(blob) {
      blob.arrayBuffer().then(buf => {
        this.result = `data:application/pdf;base64,${Buffer.from(buf).toString('base64')}`
        this.onload?.()
      }).catch(err => this.onerror?.(err))
    }
  }
  globalThis.window = {
    google: {
      accounts: {
        oauth2: {
          hasGrantedAllScopes: () => true,
          initTokenClient: ({ callback }) => ({
            requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }),
          }),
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
      return new Response(JSON.stringify({ ids: [`ver-file-${nextId++}`] }), { status: 200 })
    }
    if (parsed.pathname === '/drive/v3/files') {
      const q = parsed.searchParams.get('q') || ''
      if (q.includes("value='folder'")) {
        return new Response(JSON.stringify({ incompleteSearch: false, files: [{ id: folderId, ownedByMe: true }] }), { status: 200 })
      }
      const docMatch = q.match(/key='documentId' and value='([^']+)'/)
      const matching = [...files.values()].filter(f => !docMatch || f.appProperties?.documentId === docMatch[1])
      return new Response(JSON.stringify({ incompleteSearch: false, files: matching }), { status: 200 })
    }
    if (parsed.pathname === '/upload/drive/v3/files' && init.method === 'POST') {
      const text = await new Response(init.body).text()
      const parts = text.split(/--folio-[^\r\n]+/)
      const meta = JSON.parse(parts[1].split('\r\n\r\n')[1].trim())
      const payload = parts[2].split('\r\n\r\n')[1].trim()
      const rec = {
        id: meta.id,
        name: meta.name,
        mimeType: 'application/json',
        parents: meta.parents,
        ownedByMe: true,
        trashed: false,
        appProperties: meta.appProperties,
        payload,
      }
      files.set(rec.id, rec)
      return new Response(JSON.stringify(rec), { status: 200 })
    }
    const mediaMatch = parsed.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/)
    if (mediaMatch && parsed.searchParams.get('alt') === 'media') {
      const rec = files.get(decodeURIComponent(mediaMatch[1]))
      if (!rec) return new Response('Not found', { status: 404 })
      return new Response(rec.payload, { status: 200 })
    }
    return new Response('Unhandled', { status: 500 })
  }

  const store = await connectDrive()
  const makePdf = (label = '1') => new Blob([`%PDF-1.7\n${label}`], { type: 'application/pdf' })
  const makeProfile = name => ({
    name,
    email: 'test@example.com',
    phone: '',
    linkedin: '',
    details: [],
    blocks: [{ id: 'b1', level: 1, heading: 'Summary', body: name, fields: [], format: 'paragraph' }],
    headingStyles: {},
    formatting: {},
    nameStyle: {},
    contactStyle: {},
    resumeDesign: 'classic',
    resumeCompilation: null,
  })

  // Missing or inactive assertSessionActive fails closed.
  await assert.rejects(
    () => saveNamedDocumentVersion(store, docA, makePdf(), resumeSnapshot(makeProfile('No Auth'))),
    /Session authority verification is required/,
  )
  await assert.rejects(
    () => saveNamedDocumentVersion(store, docA, makePdf(), resumeSnapshot(makeProfile('Inactive')), {
      assertSessionActive: () => { throw new Error('Session inactive') },
    }),
    /Session inactive/,
  )

  // Invalid PDF header and oversized PDF fail.
  await assert.rejects(
    () => saveNamedDocumentVersion(store, docA, new Blob(['not-a-pdf']), resumeSnapshot(makeProfile('Bad PDF')), {
      assertSessionActive: () => {},
    }),
    /could not be generated/,
  )

  // Save 6 distinct versions for docA: display list keeps 5, Drive retains all 6 immutable files.
  for (let i = 1; i <= 6; i++) {
    const res = await saveNamedDocumentVersion(store, docA, makePdf(String(i)), resumeSnapshot(makeProfile(`Version ${i}`)), {
      assertSessionActive: () => {},
    })
    assert.equal(res.duplicate, false)
    assert.equal(res.versions.length, Math.min(i, 5))
    // Ensure savedAt order is monotonic even within the same millisecond.
    await new Promise(r => setTimeout(r, 5))
  }

  assert.equal(files.size, 6)
  for (const rec of files.values()) {
    assert.equal(rec.appProperties.kind, resumeVersionKind)
    assert.equal(rec.appProperties.documentId, docA)
  }

  const listedA = await store.listNamedDocumentVersions(docA)
  assert.equal(listedA.length, 5)
  assert.deepEqual(listedA.map(v => v.snapshot.name), ['Version 6', 'Version 5', 'Version 4', 'Version 3', 'Version 2'])

  // Duplicate snapshot is detected against the visible 5 versions and does not create a 7th file.
  const dup = await saveNamedDocumentVersion(store, docA, makePdf('dup'), resumeSnapshot(makeProfile('Version 6')), {
    assertSessionActive: () => {},
  })
  assert.equal(dup.duplicate, true)
  assert.equal(files.size, 6)

  // docB has an independent empty history; invalid documentId is rejected.
  assert.deepEqual(await store.listNamedDocumentVersions(docB), [])
  await assert.rejects(() => store.listNamedDocumentVersions("' or 1=1"), /Invalid document identifier/)
})

test('immutable media cache avoids repeat downloads and permanent deletion trashes only target tombstoned assets', async t => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { buildRevisionAppProperties, createRevisionEnvelope } = await server.ssrLoadModule('/src/revisionGraph.js')
  const { cleanupOrphanedLocalSyncAnchors, permanentlyDeleteNamedDocument } = await server.ssrLoadModule('/src/namedDocumentSync.js')

  const docDel = '33333333-3333-4333-8333-333333333333'
  const docKeep = '44444444-4444-4444-8444-444444444444'
  const folderId = 'folder-1'
  const revDel1 = await createRevisionEnvelope({
    documentId: docDel,
    revisionId: '55555555-5555-4555-8555-555555555555',
    parentRevisionIds: [],
    op: 'save',
    name: 'To Delete',
    resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'Del', blocks: [] } },
    portfolio: null,
  })
  const revDel2 = await createRevisionEnvelope({
    documentId: docDel,
    revisionId: '66666666-6666-4666-8666-666666666666',
    parentRevisionIds: [revDel1.revisionId],
    op: 'tombstone',
    name: 'To Delete',
    resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'Del', blocks: [] } },
    portfolio: null,
  })
  const revKeep = await createRevisionEnvelope({
    documentId: docKeep,
    revisionId: '77777777-7777-4777-8777-777777777777',
    parentRevisionIds: [],
    op: 'save',
    name: 'Keep Me',
    resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'Keep', blocks: [] } },
    portfolio: null,
  })

  const files = new Map([
    ['f-del-1', { id: 'f-del-1', name: 'To Delete', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(revDel1), payload: JSON.stringify(revDel1) }],
    ['f-del-2', { id: 'f-del-2', name: 'To Delete', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(revDel2), payload: JSON.stringify(revDel2) }],
    ['f-del-photo', { id: 'f-del-photo', name: 'photo.webp', mimeType: 'image/webp', parents: [folderId], ownedByMe: true, trashed: false, appProperties: { folio: `portfolio-photo-doc-${docDel}-original` }, payload: '' }],
    ['f-keep-1', { id: 'f-keep-1', name: 'Keep Me', mimeType: 'application/json', parents: [folderId], ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(revKeep), payload: JSON.stringify(revKeep) }],
  ])
  let mediaReads = 0
  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  const originalLocalStorage = globalThis.localStorage
  t.after(() => {
    globalThis.window = originalWindow
    globalThis.fetch = originalFetch
    globalThis.localStorage = originalLocalStorage
  })
  const storageMap = new Map([
    ['folio-sync:acct-1:doc:orphan-doc', '{}'],
    ['folio-sync:acct-1:doc:has-draft', '{}'],
    ['folio-draft:google:acct-1:doc:has-draft', '{}'],
    [`folio-sync:acct-1:doc:${docDel}`, JSON.stringify({ revisionId: revDel2.revisionId })],
  ])
  globalThis.localStorage = {
    get length() { return storageMap.size },
    key: i => [...storageMap.keys()][i] ?? null,
    getItem: k => storageMap.get(k) ?? null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k),
  }
  globalThis.window = {
    google: { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }) } } },
  }
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(url)
    if (parsed.pathname.endsWith('/about')) return new Response(JSON.stringify({ user: { permissionId: 'acct-1', displayName: 'Test' } }), { status: 200 })
    if (parsed.pathname === '/drive/v3/files') {
      const q = parsed.searchParams.get('q') || ''
      if (q.includes("value='folder'")) return new Response(JSON.stringify({ incompleteSearch: false, files: [{ id: folderId, ownedByMe: true }] }), { status: 200 })
      const docMatch = q.match(/key='documentId' and value='([^']+)'/)
      const list = [...files.values()].filter(f => !f.trashed && (!docMatch || f.appProperties?.documentId === docMatch[1] || q.includes(`portfolio-photo-doc-${docMatch[1]}-`)))
      return new Response(JSON.stringify({ incompleteSearch: false, files: list }), { status: 200 })
    }
    const mediaMatch = parsed.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/)
    if (mediaMatch && parsed.searchParams.get('alt') === 'media') {
      mediaReads++
      const rec = files.get(decodeURIComponent(mediaMatch[1]))
      return rec ? new Response(rec.payload, { status: 200 }) : new Response('Not found', { status: 404 })
    }
    if (mediaMatch && init.method === 'PATCH') {
      const rec = files.get(decodeURIComponent(mediaMatch[1]))
      const body = JSON.parse(init.body)
      if (rec && body.trashed === true) rec.trashed = true
      return new Response(JSON.stringify({ id: rec.id, trashed: true }), { status: 200 })
    }
    return new Response('Unhandled', { status: 500 })
  }

  const store = await connectDrive()
  // Second read of the same immutable revision uses the in-memory cache.
  await store.readRevisionRecord(files.get('f-keep-1'), folderId)
  await store.readRevisionRecord(files.get('f-keep-1'), folderId)
  assert.equal(mediaReads, 1)

  // Cannot permanently delete an active (non-tombstoned) document.
  await assert.rejects(
    () => permanentlyDeleteNamedDocument({ store, documentId: docKeep, assertSessionActive: () => {} }),
    /Only a cleanly deleted document/,
  )

  // Permanently deleting a tombstoned document trashes only its files and cleans its local state.
  const delRes = await permanentlyDeleteNamedDocument({ store, documentId: docDel, assertSessionActive: () => {} })
  assert.equal(delRes.trashedCount, 3)
  assert.equal(files.get('f-del-1').trashed, true)
  assert.equal(files.get('f-del-2').trashed, true)
  assert.equal(files.get('f-del-photo').trashed, true)
  assert.equal(files.get('f-keep-1').trashed, false)
  assert.equal(storageMap.has(`folio-sync:acct-1:doc:${docDel}`), false)

  // Orphaned sync anchor cleanup removes only anchors without local drafts or known Drive documents.
  const cleaned = cleanupOrphanedLocalSyncAnchors('acct-1', new Set([docKeep]))
  assert.equal(cleaned, 1)
  assert.equal(storageMap.has('folio-sync:acct-1:doc:orphan-doc'), false)
  assert.equal(storageMap.has('folio-sync:acct-1:doc:has-draft'), true)
})
