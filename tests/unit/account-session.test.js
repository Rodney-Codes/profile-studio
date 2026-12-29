import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { createAccountSessionCoordinator, requireActiveSession } from '../../src/accountSession.js'
import { createRevisionEnvelope } from '../../src/revisionGraph.js'
import { createPendingRevisionStore } from '../../src/pendingRevisionStore.js'

function createMockLocks() {
  const held = new Set()
  return {
    held,
    async request(name, options, callback) {
      if (options?.ifAvailable && held.has(name)) {
        return callback(null)
      }
      held.add(name)
      try {
        return await callback({ name })
      } finally {
        held.delete(name)
      }
    },
  }
}

test('Stage 3C.2B: account-scoped Web Locks isolate accounts, block same-account tabs, and ignore unbacked BroadcastChannel hints', async () => {
  const locks = createMockLocks()
  const listeners = new Map()
  const createChannel = name => {
    const channel = {
      onmessage: null,
      postMessage(data) {
        for (const peer of listeners.get(name) ?? []) {
          if (peer !== channel && typeof peer.onmessage === 'function') peer.onmessage({ data })
        }
      },
      close() {
        listeners.get(name)?.delete(channel)
      },
    }
    if (!listeners.has(name)) listeners.set(name, new Set())
    listeners.get(name).add(channel)
    return channel
  }

  const tab1 = createAccountSessionCoordinator({ locks, createChannel })
  const tab2 = createAccountSessionCoordinator({ locks, createChannel })
  const otherAccount = createAccountSessionCoordinator({ locks, createChannel })

  const r1 = await tab1.acquire('acct-1')
  assert.equal(r1.status, 'active')
  assert.equal(r1.canMutate, true)
  tab1.assertActive('acct-1')

  // Same account in tab 2 is blocked.
  let externalReleaseCalls = 0
  const r2 = await tab2.acquire('acct-1', { onExternalRelease: () => { externalReleaseCalls += 1 } })
  assert.equal(r2.status, 'blocked')
  assert.equal(r2.canMutate, false)
  assert.throws(() => tab2.assertActive('acct-1'), { code: 'inactive-session' })

  // Different account is not blocked.
  const rOther = await otherAccount.acquire('acct-2')
  assert.equal(rOther.status, 'active')
  assert.equal(rOther.canMutate, true)

  // BroadcastChannel alone cannot grant authority while tab1 still holds the Web Lock.
  const spoofed = createChannel('folio-account-session:acct-1')
  spoofed.postMessage({ type: 'released', account: 'acct-1' })
  assert.equal(externalReleaseCalls, 1)
  const r2StillBlocked = await tab2.acquire('acct-1')
  assert.equal(r2StillBlocked.status, 'blocked')
  spoofed.close()

  // Releasing tab1 allows tab2 to acquire the lock.
  tab1.release()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.throws(() => tab1.assertActive('acct-1'), { code: 'inactive-session' })
  const r2NowActive = await tab2.acquire('acct-1')
  assert.equal(r2NowActive.status, 'active')
  tab2.assertActive('acct-1')

  tab2.release()
  otherAccount.release()
})

test('Stage 3C.2B: unavailable Web Locks fails closed; unavailable BroadcastChannel still enforces locks', async () => {
  const unsupported = createAccountSessionCoordinator({ locks: null })
  const res = await unsupported.acquire('acct-1')
  assert.equal(res.status, 'unsupported')
  assert.equal(res.canMutate, false)
  assert.throws(() => requireActiveSession(res), { code: 'inactive-session' })

  const locks = createMockLocks()
  const c1 = createAccountSessionCoordinator({ locks, createChannel: () => null })
  const c2 = createAccountSessionCoordinator({ locks, createChannel: () => null })
  assert.equal((await c1.acquire('acct-1')).status, 'active')
  assert.equal((await c2.acquire('acct-1')).status, 'blocked')
  c1.release()
})

test('Stage 3C.2B: inactive session cannot write or reconcile pending immutable revisions', async t => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  t.after(() => server.close())
  const { connectDrive } = await server.ssrLoadModule('/src/driveStorage.js')

  let fetchCalls = 0
  t.mock.method(globalThis, 'fetch', async input => {
    fetchCalls += 1
    if (String(input).includes('/about')) return Response.json({ user: { permissionId: 'acct-1' } })
    throw new Error('Drive must not be called by an inactive session: ' + input)
  })
  globalThis.window = {
    google: { accounts: { oauth2: {
      hasGrantedAllScopes: () => true,
      initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }),
    } } },
  }
  t.after(() => { delete globalThis.window })

  const store = await connectDrive()
  fetchCalls = 0

  const data = new Map()
  const pendingStore = createPendingRevisionStore({
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k),
  })
  const envelope = await createRevisionEnvelope({
    documentId: '11111111-1111-4111-8111-111111111111',
    revisionId: '22222222-2222-4222-8222-222222222222',
    parentRevisionIds: [],
    op: 'save',
    name: 'My Resume',
    resume: { templateId: 'blocks', appearanceId: 'classic', content: { name: 'Dana', blocks: [] } },
    portfolio: null,
  })

  const locks = createMockLocks()
  const activeTab = createAccountSessionCoordinator({ locks, createChannel: () => null })
  const staleTab = createAccountSessionCoordinator({ locks, createChannel: () => null })
  await activeTab.acquire('acct-1')
  await staleTab.acquire('acct-1')

  await assert.rejects(
    store.writeImmutableRevision({
      documentId: envelope.documentId,
      envelope,
      pendingStore,
      assertSessionActive: () => staleTab.assertActive('acct-1'),
    }),
    { code: 'inactive-session' },
  )
  assert.equal(data.size, 0)
  assert.equal(fetchCalls, 0)
  activeTab.release()
})

test('B2/B3/B5: serialized acquisitions, monotonic acquisitionId, stale release protection, and saveResumeVersion guard', async t => {
  const locks = createMockLocks()
  const coord = createAccountSessionCoordinator({ locks, createChannel: () => null })

  // Overlapping acquire calls serialize cleanly; older release(id1) cannot release newer id2; dotted account IDs supported.
  const p1 = coord.acquire('acct.1')
  const p2 = coord.acquire('acct.1')
  const [r1, r2] = await Promise.all([p1, p2])
  assert.equal(r1.status, 'released')
  assert.equal(r2.status, 'active')
  assert.ok(r2.acquisitionId > r1.acquisitionId)

  coord.release(r1.acquisitionId)
  coord.assertActive('acct.1', r2.acquisitionId)

  // Releasing and reacquiring for the same account invalidates the earlier acquisitionId.
  coord.release()
  await new Promise(resolve => setTimeout(resolve, 0))
  const r3 = await coord.acquire('acct.1')
  assert.equal(r3.status, 'active')
  assert.throws(() => coord.assertActive('acct.1', r2.acquisitionId), { code: 'inactive-session' })
  coord.assertActive('acct.1', r3.acquisitionId)
  coord.release()

  // B3: saveResumeVersion rejects when authority is lost before or after store.read.
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  t.after(() => server.close())
  const { saveResumeVersion } = await server.ssrLoadModule('/src/resumeHistory.js')

  let writeCalled = false
  let active = true
  const mockStore = {
    async read() {
      active = false // Authority lost during read
      return null
    },
    async write() {
      writeCalled = true
      return {}
    },
  }
  globalThis.FileReader = class {
    readAsDataURL() {
      this.result = 'data:application/pdf;base64,JVBERi0xLjclJUVPRg=='
      this.onload?.()
    }
  }
  t.after(() => { delete globalThis.FileReader })

  const pdfBlob = new Blob(['%PDF-1.7\n%%EOF'], { type: 'application/pdf' })
  await assert.rejects(
    saveResumeVersion(mockStore, 'blank', pdfBlob, { name: 'Dana', blocks: [] }, {
      assertSessionActive: () => {
        if (!active) throw Object.assign(new Error('Inactive'), { code: 'inactive-session' })
      },
    }),
    { code: 'inactive-session' },
  )
  assert.equal(writeCalled, false)
})
