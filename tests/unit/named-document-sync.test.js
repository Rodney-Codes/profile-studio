import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { buildRevisionAppProperties, createRevisionEnvelope } from '../../src/revisionGraph.js'
import { createPendingRevisionStore } from '../../src/pendingRevisionStore.js'

test('Stage 3C.2C: discoverRevisionDocuments and syncNamedDocument enforce clean-head immutable sync', async t => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const {
    checkLocalNamedDraftState,
    createNamedDocument,
    deleteNamedDocument,
    discoverRevisionDocuments,
    duplicateNamedDocument,
    importFixedSlotAsNamedDocument,
    renameNamedDocument,
    restoreNamedDocument,
    revisionEnvelopeToProfile,
    syncNamedDocument,
  } = await server.ssrLoadModule('/src/namedDocumentSync.js')

  const docId = '11111111-1111-4111-8111-111111111111'
  const rev1 = await createRevisionEnvelope({
    documentId: docId,
    revisionId: '22222222-2222-4222-8222-222222222222',
    parentRevisionIds: [],
    op: 'save',
    name: 'Product Resume',
    resume: {
      templateId: 'blocks',
      appearanceId: 'modern',
      content: { name: 'Dana Test', blocks: [{ id: 's1', level: 1, heading: 'Summary', body: 'Initial', fields: [], format: 'paragraph' }] },
    },
    portfolio: null,
  })

  const driveFiles = new Map([
    ['file-rev1', {
      id: 'file-rev1', name: rev1.name, mimeType: 'application/json', parents: ['folder-1'],
      ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(rev1), payload: JSON.stringify(rev1),
    }],
  ])
  let seq = 1

  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input)
    if (url.pathname.endsWith('/about')) return Response.json({ user: { permissionId: 'acct-1', displayName: 'Dana' } })
    if (url.pathname === '/drive/v3/files' && (!init.method || init.method === 'GET')) {
      const q = url.searchParams.get('q') ?? ''
      if (q.includes("value='folder'")) return Response.json({ files: [{ id: 'folder-1', ownedByMe: true }] })
      if (q.includes("value='resume-portfolio-existing'")) {
        const slot = driveFiles.get('slot-existing')
        return Response.json({ files: slot ? [slot] : [] })
      }
      const docMatch = /key='documentId' and value='([^']+)'/.exec(q)
      const list = [...driveFiles.values()].filter(f => f.appProperties?.kind === 'folio-document-revision'
        && (!docMatch || f.appProperties?.documentId === docMatch[1]))
      return Response.json({ incompleteSearch: false, files: list })
    }
    if (url.pathname === '/drive/v3/files/generateIds') return Response.json({ ids: [`file-rev-${++seq}`] })
    if (url.pathname.startsWith('/upload/drive/v3/files') && init.method === 'POST') {
      const raw = await init.body.text()
      const parts = raw.split(/--folio-[^\r\n]+/)
      const meta = JSON.parse(parts[1].slice(parts[1].indexOf('\r\n\r\n') + 4).trim())
      const payload = parts[2].slice(parts[2].indexOf('\r\n\r\n') + 4).trim()
      const rec = { id: meta.id, name: meta.name, mimeType: 'application/json', parents: meta.parents, ownedByMe: true, trashed: false, appProperties: meta.appProperties, payload }
      driveFiles.set(meta.id, rec)
      return Response.json(rec)
    }
    if (url.pathname.startsWith('/drive/v3/files/') && (!init.method || init.method === 'GET')) {
      const rec = driveFiles.get(url.pathname.split('/').at(-1))
      if (!rec) return new Response(null, { status: 404 })
      if (url.searchParams.get('alt') === 'media') return new Response(rec.payload, { status: 200 })
      return Response.json(rec)
    }
    throw new Error('Unexpected fetch: ' + url.href)
  })
  globalThis.window = {
    google: { accounts: { oauth2: {
      hasGrantedAllScopes: () => true,
      initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }),
    } } },
  }
  t.after(() => { delete globalThis.window })

  const store = await connectDrive()
  const allow = () => {}
  const storage = new Map()
  const pendingStore = createPendingRevisionStore({
    getItem: k => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, v),
    removeItem: k => storage.delete(k),
  })

  const { documents } = await discoverRevisionDocuments(store)
  assert.equal(documents.length, 1)
  assert.equal(documents[0].graph.status, 'clean')

  const profile = revisionEnvelopeToProfile(rev1)
  assert.equal(profile.name, 'Dana Test')
  assert.equal(profile.resumeDesign, 'modern')
  assert.ok(profile.resumeCompilation)

  const edited = { ...profile, name: 'Dana Updated' }
  const synced = await syncNamedDocument({
    store,
    documentId: docId,
    name: 'Product Resume',
    baseRevisionId: rev1.revisionId,
    profile: edited,
    pendingStore,
    assertSessionActive: allow,
  })
  assert.equal(synced.status, 'synced')
  assert.deepEqual(synced.envelope.parentRevisionIds, [rev1.revisionId])
  assert.equal(synced.envelope.resume.content.name, 'Dana Updated')
  assert.deepEqual(synced.envelope.resume.content.resumeCompilation, profile.resumeCompilation)
  assert.equal(synced.envelope.portfolio, null)

  // Stale baseRevisionId is rejected as conflict without writing a third revision.
  const stale = await syncNamedDocument({
    store,
    documentId: docId,
    name: 'Product Resume',
    baseRevisionId: rev1.revisionId,
    profile: { ...edited, name: 'Dana Stale' },
    pendingStore,
    assertSessionActive: allow,
  })
  assert.equal(stale.status, 'conflict')
  assert.equal(driveFiles.size, 2)

  // Lifecycle operations: create, rename, duplicate, delete (tombstone), restore, and fixed-slot import.
  const created = await createNamedDocument({ store, name: 'Brand New', pendingStore, assertSessionActive: allow })
  assert.equal(created.envelope.op, 'save')
  assert.equal(created.envelope.portfolio, null)

  const renamed = await renameNamedDocument({
    store,
    documentId: created.envelope.documentId,
    newName: 'Renamed Resume',
    baseRevisionId: created.envelope.revisionId,
    pendingStore,
    assertSessionActive: allow,
  })
  assert.equal(renamed.envelope.op, 'rename')
  assert.equal(renamed.envelope.name, 'Renamed Resume')
  assert.deepEqual(renamed.envelope.parentRevisionIds, [created.envelope.revisionId])

  const duplicated = await duplicateNamedDocument({
    store,
    sourceDocumentId: created.envelope.documentId,
    newName: 'Copy Resume',
    pendingStore,
    assertSessionActive: allow,
  })
  assert.notEqual(duplicated.envelope.documentId, created.envelope.documentId)
  assert.equal(duplicated.envelope.name, 'Copy Resume')

  const deleted = await deleteNamedDocument({
    store,
    documentId: created.envelope.documentId,
    baseRevisionId: renamed.envelope.revisionId,
    pendingStore,
    assertSessionActive: allow,
  })
  assert.equal(deleted.envelope.op, 'tombstone')
  const afterDelete = await discoverRevisionDocuments(store)
  assert.equal(afterDelete.deletedDocuments.some(d => d.documentId === created.envelope.documentId), true)

  const restored = await restoreNamedDocument({
    store,
    documentId: created.envelope.documentId,
    pendingStore,
    assertSessionActive: allow,
  })
  assert.equal(restored.envelope.op, 'save')
  assert.equal(restored.envelope.name, 'Renamed Resume')
  assert.deepEqual(restored.envelope.parentRevisionIds, [deleted.envelope.revisionId])

  // Fixed-slot import preserves original fixed-slot Drive record.
  const fixedSlotPayload = JSON.stringify({
    schema: 1,
    profile: { name: 'Fixed Slot User', blocks: [], portfolioHero: { photo: { source: 'drive', upload: { id: 'p1', version: '1' } } } },
  })
  driveFiles.set('slot-existing', {
    id: 'slot-existing', version: '5', modifiedTime: '2026-01-01T00:00:00Z',
    appProperties: { folio: 'resume-portfolio-existing' }, payload: fixedSlotPayload,
  })
  const imported = await importFixedSlotAsNamedDocument({
    store,
    slot: 'existing',
    name: 'Imported Fixed',
    pendingStore,
    assertSessionActive: allow,
  })
  assert.equal(imported.envelope.resume.content.name, 'Fixed Slot User')
  assert.equal(imported.envelope.portfolio.content.portfolioHero.photo.source, 'none')
  assert.equal(imported.envelope.portfolio.content.portfolioHero.photo.upload, undefined)
  assert.equal(driveFiles.get('slot-existing').payload, fixedSlotPayload)

  // M2: Stale upload/driveCutout stripped even when photo.source is 'url' or 'none', preserving URL photo.
  const urlPhotoPayload = JSON.stringify({
    schema: 1,
    profile: {
      name: 'URL Photo User',
      blocks: [],
      portfolioHero: {
        photo: {
          source: 'url',
          url: 'https://images.example.test/avatar.png',
          upload: { id: 'stale-up', version: '2' },
          driveCutout: { id: 'stale-cut', version: '3' },
        },
      },
    },
  })
  driveFiles.set('slot-url', {
    id: 'slot-url', version: '1', modifiedTime: '2026-01-01T00:00:00Z',
    appProperties: { folio: 'resume-portfolio-blank' }, payload: urlPhotoPayload,
  })
  const origFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const q = new URL(input).searchParams.get('q') ?? ''
    if (q.includes('resume-portfolio-blank')) {
      return Response.json({ files: [driveFiles.get('slot-url')] })
    }
    return origFetch(input, init)
  })
  const importedUrl = await importFixedSlotAsNamedDocument({
    store,
    slot: 'blank',
    name: 'Imported URL Photo',
    pendingStore,
    assertSessionActive: allow,
  })
  const copiedPhoto = importedUrl.envelope.portfolio.content.portfolioHero.photo
  assert.equal(copiedPhoto.source, 'url')
  assert.equal(copiedPhoto.url, 'https://images.example.test/avatar.png')
  assert.equal(copiedPhoto.upload, undefined)
  assert.equal(copiedPhoto.driveCutout, undefined)
  assert.equal(driveFiles.get('slot-url').payload, urlPhotoPayload)

  // M1: checkLocalNamedDraftState protects unsynced, missing-anchor, corrupted-anchor, and stale-revision local drafts.
  const localMap = new Map()
  const localStore = {
    getItem: k => (localMap.has(k) ? localMap.get(k) : null),
    setItem: (k, v) => localMap.set(k, v),
  }
  assert.equal(checkLocalNamedDraftState(docId, 'acct-1', rev1.revisionId, localStore).blocked, false)
  localStore.setItem(`folio-draft:google:acct-1:doc:${docId}`, '{"name":"Unsynced"}')
  assert.equal(checkLocalNamedDraftState(docId, 'acct-1', rev1.revisionId, localStore).blocked, true) // missing anchor
  localStore.setItem(`folio-sync:acct-1:doc:${docId}`, '{bad-json')
  assert.equal(checkLocalNamedDraftState(docId, 'acct-1', rev1.revisionId, localStore).blocked, true) // corrupted anchor
  localStore.setItem(`folio-sync:acct-1:doc:${docId}`, JSON.stringify({ revisionId: 'old-rev', hash: '{"name":"Unsynced"}' }))
  assert.equal(checkLocalNamedDraftState(docId, 'acct-1', rev1.revisionId, localStore).blocked, true) // older revision
  localStore.setItem(`folio-sync:acct-1:doc:${docId}`, JSON.stringify({ revisionId: rev1.revisionId, hash: '{"name":"Synced"}' }))
  assert.equal(checkLocalNamedDraftState(docId, 'acct-1', rev1.revisionId, localStore).blocked, true) // unsynced edits
  localStore.setItem(`folio-sync:acct-1:doc:${docId}`, JSON.stringify({ revisionId: rev1.revisionId, hash: '{"name":"Unsynced"}' }))
  assert.equal(checkLocalNamedDraftState(docId, 'acct-1', rev1.revisionId, localStore).blocked, false) // clean match
})
