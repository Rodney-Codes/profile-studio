import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

test('current Drive adapter locates exact keys and checks independent revisions against local responses', async t => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')
  const { draftStorageKey } = await server.ssrLoadModule('/src/profileDrafts.js')
  const records = new Map([
    ['resume-portfolio-blank', { id: 'file-one', version: '3' }],
    ['resume-portfolio-existing', { id: 'file-two', version: '7' }],
  ])
  let account = 'owner-one'
  let authorized = true
  let writeStatus = 200
  const writes = []
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input)
    assert.equal(init.headers.Authorization, 'Bearer fixture-token')
    assert.equal(url.hostname, 'www.googleapis.com')
    if (url.pathname.endsWith('/about')) {
      return authorized ? Response.json({ user: { permissionId: account } }) : new Response(null, { status: 401 })
    }
    if (url.pathname === '/drive/v3/files') {
      const key = /key='folio' and value='([^']+)'/.exec(url.searchParams.get('q'))[1]
      const record = key === 'folder' ? { id: 'folio-folder' } : records.get(key)
      assert.equal(url.searchParams.get('pageSize'), '2')
      assert.equal(url.searchParams.has('pageToken'), false)
      assert.match(url.searchParams.get('q'), /^trashed = false/)
      if (key !== 'folder') assert.match(url.searchParams.get('q'), /'folio-folder' in parents/)
      return Response.json({ files: record ? [record] : [], nextPageToken: key === 'later-page' ? 'continuation' : undefined })
    }
    if (url.pathname.startsWith('/upload/')) {
      writes.push({ file: url.pathname.split('/').at(-1), method: init.method, etag: init.headers['If-Match'] })
      if (writeStatus === 0) throw new Error('Fixture response lost')
      return writeStatus === 200 ? Response.json({ id: 'file-one', version: '4' }) : new Response(null, { status: writeStatus })
    }
    assert.ok(url.pathname.startsWith('/drive/v3/files/'))
    return Response.json({ fixture: url.pathname.split('/').at(-1) }, { headers: { ETag: '"fixture-revision"' } })
  })
  const previousWindow = globalThis.window
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  })
  globalThis.window = { google: { accounts: { oauth2: {
    hasGrantedAllScopes: (_, value) => value === 'https://www.googleapis.com/auth/drive.file',
    initTokenClient({ scope, include_granted_scopes, callback }) {
      assert.equal(scope, 'https://www.googleapis.com/auth/drive.file')
      assert.equal(include_granted_scopes, false)
      return { requestAccessToken: () => callback({ access_token: 'fixture-token', expires_in: 3600 }) }
    },
  } } } }

  const store = await connectDrive()
  const one = await store.read('resume-portfolio-blank')
  const two = await store.read('resume-portfolio-existing')
  assert.equal(await store.read('later-page'), null, 'the current locator ignores continuation tokens')
  await store.write('resume-portfolio-blank', { fixture: 'updated' }, one)
  assert.deepEqual(writes, [{ file: 'file-one', method: 'PATCH', etag: '"fixture-revision"' }])
  assert.deepEqual(await store.read('resume-portfolio-existing'), two)
  await assert.rejects(store.write('resume-portfolio-existing', {}, { ...two, version: undefined }), { code: 'conflict' })
  records.set('resume-portfolio-blank', { ...one, version: '5' })
  await assert.rejects(store.write('resume-portfolio-blank', {}, one), { code: 'conflict' })
  records.delete('resume-portfolio-blank')
  await assert.rejects(store.write('resume-portfolio-blank', {}, one), { code: 'conflict' })
  assert.equal(writes.length, 1)
  writeStatus = 412
  await assert.rejects(store.write('resume-portfolio-existing', {}, two), { code: 'conflict' })
  writeStatus = 403
  await assert.rejects(store.write('resume-portfolio-existing', {}, two), /403/)
  writeStatus = 0
  await assert.rejects(store.write('resume-portfolio-existing', {}, two), /response lost/)
  assert.equal(writes.length, 4, 'the adapter does not retry an uncertain upload')
  account = 'owner-two'
  const other = await connectDrive()
  assert.notEqual(draftStorageKey('blank', store.user.permissionId), draftStorageKey('blank', other.user.permissionId))
  authorized = false
  await assert.rejects(connectDrive(), { code: 'expired' })
  other.close()
  store.close()
})

// Proposed response interpretation examples. This is not the production Drive locator.
async function interpretFixturePages(loadPage) {
  const documents = new Map()
  const invalid = []
  let cursor
  do {
    const page = await loadPage(cursor)
    if (page.incompleteSearch) throw new Error('Incomplete discovery')
    for (const file of page.files) {
      if (file.appProperties?.kind !== 'folio-document' || file.trashed || !file.parents?.includes('folio-folder')) continue
      const id = file.appProperties.documentId
      if (!id || !file.id || !file.name || !file.version) invalid.push(file)
      else if (documents.has(id) && documents.get(id).id !== file.id) throw new Error('Ambiguous document identity')
      else documents.set(id, file)
    }
    cursor = page.nextPageToken
  } while (cursor)
  return { documents: [...documents.values()], invalid }
}

const fixtureFile = (id, documentId) => ({
  id, name: 'Same display name', version: '1', parents: ['folio-folder'],
  appProperties: { kind: 'folio-document', documentId },
})

test('proposed Drive response fixtures distinguish complete discovery from unavailable or ambiguous results', async () => {
  const one = fixtureFile('file-one', 'document-one')
  const two = fixtureFile('file-two', 'future-document')
  const invalid = fixtureFile('file-invalid')
  assert.deepEqual((await interpretFixturePages(() => ({ files: [] }))).documents, [])
  assert.deepEqual((await interpretFixturePages(() => ({ files: [one] }))).documents, [one])
  const cursors = []
  const result = await interpretFixturePages(cursor => {
    cursors.push(cursor)
    if (!cursor) return { files: [], nextPageToken: 'next' }
    assert.equal(cursor, 'next')
    return { files: [one, two, invalid, { id: 'unrelated' }, { ...one, trashed: true }, { ...two, parents: ['elsewhere'] }] }
  })
  assert.deepEqual(cursors, [undefined, 'next'])
  assert.deepEqual(result, { documents: [one, two], invalid: [invalid] })
  await assert.rejects(interpretFixturePages(() => ({ files: [], incompleteSearch: true })), /Incomplete/)
  await assert.rejects(interpretFixturePages(cursor => {
    if (cursor) throw new Error('Fixture page token rejected')
    return { files: [one], nextPageToken: 'rejected' }
  }), /token rejected/)
  await assert.rejects(interpretFixturePages(() => ({
    files: [one, fixtureFile('different-file', 'document-one')],
  })), /Ambiguous/)
})
