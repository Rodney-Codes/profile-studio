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
  const { discoverRevisionDocuments, revisionEnvelopeToProfile, syncNamedDocument } = await server.ssrLoadModule('/src/namedDocumentSync.js')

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
      return Response.json({ incompleteSearch: false, files: [...driveFiles.values()] })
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
})
