import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'
import { githubPublishStatus, publishToGithub } from '../../server/publishing/githubPublisher.js'
import { cloudflarePublishStatus, publishToCloudflare, validateCloudflareFiles } from '../../server/publishing/cloudflarePublisher.js'
import { createGithubRoutes } from '../../server/publishing/githubRoutes.js'
import { createCloudflareRoutes } from '../../server/publishing/cloudflareRoutes.js'

const siteFiles = {
  'index.html': Buffer.from('<main>Portfolio</main>').toString('base64'),
  'portfolio.css': Buffer.from('main { color: black }').toString('base64'),
  'portfolio.js': Buffer.from('console.log("Portfolio")').toString('base64'),
}
const account = 'a'.repeat(32)

test('GitHub publishes only managed repos and commits a Pages workflow before dispatching it', async () => {
  const user = { id: 17, login: 'test-user' }
  const path = '/repos/test-user/portfolio'
  const calls = []
  const github = async (endpoint, options = {}) => {
    calls.push({ endpoint, ...options })
    if (endpoint === path || (endpoint === path + '/pages' && !options.method)) return null
    if (endpoint === '/user/repos') return {
      description: options.data.description, owner: user, private: false, default_branch: 'main', html_url: 'https://github.com/test-user/portfolio',
    }
    if (endpoint.includes('/git/ref/heads/')) return { object: { sha: 'parent' } }
    if (endpoint.endsWith('/commits/parent')) return { sha: 'parent', tree: { sha: 'base' } }
    if (endpoint.includes('/contents/site/')) return { sha: 'old-resume' }
    if (endpoint.endsWith('/git/blobs')) return { sha: 'blob' }
    if (endpoint.endsWith('/git/trees')) return { sha: 'tree' }
    if (endpoint.endsWith('/git/commits')) return { sha: 'published' }
    if (options.method) return null
    throw new Error('Unexpected GitHub request: ' + endpoint)
  }
  const result = await publishToGithub(github, user, 'portfolio', siteFiles)
  assert.equal(result.sha, 'published')
  assert.equal(calls.find(call => call.endpoint === '/user/repos').data.private, false)
  const tree = calls.find(call => call.endpoint.endsWith('/git/trees')).data.tree
  assert.deepEqual(tree.map(file => file.path).sort(), [
    '.github/workflows/folio-pages.yml', 'site/index.html', 'site/portfolio.css', 'site/portfolio.js', 'site/resume.pdf',
  ])
  assert.equal(tree.find(file => file.path === 'site/resume.pdf').sha, null)
  assert.equal(calls.find(call => call.endpoint.includes('/git/refs/heads/')).data.force, false)
  assert.deepEqual(calls.find(call => call.endpoint === path + '/pages' && call.method === 'POST').data, { build_type: 'workflow' })
  assert.equal(calls.at(-1).endpoint, path + '/actions/workflows/folio-pages.yml/dispatches')
  assert.deepEqual(calls.at(-1).data, { ref: 'main' })
})

test('GitHub rejects a repo owned by someone else or managed outside Folio Studio', async () => {
  for (const [description, owner] of [
    ['Portfolio website managed by Folio Studio.', { id: 18 }],
    ['Personal repository', { id: 17 }],
  ]) {
    const calls = []
    const github = async endpoint => {
      calls.push(endpoint)
      return { description, owner, private: false }
    }
    await assert.rejects(publishToGithub(github, { id: 17, login: 'test-user' }, 'portfolio', siteFiles), { status: 409 })
    assert.equal(calls.length, 1)
  }
})

test('F9: GitHub workflow dispatch failure preserves committed SHA and repo metadata', async () => {
  const user = { id: 17, login: 'test-user' }
  const github = async (endpoint, options = {}) => {
    if (endpoint === '/repos/test-user/portfolio') return null
    if (endpoint === '/user/repos') {
      return { description: options.data.description, owner: user, private: false, default_branch: 'main', html_url: 'https://github.com/test-user/portfolio' }
    }
    if (endpoint.endsWith('/git/ref/heads/main')) return { object: { sha: 'head-1' } }
    if (endpoint.endsWith('/git/commits/head-1')) return { sha: 'head-1', tree: { sha: 'tree-0' } }
    if (endpoint.endsWith('/git/blobs')) return { sha: 'blob-1' }
    if (endpoint.endsWith('/git/trees')) return { sha: 'tree-1' }
    if (endpoint.endsWith('/git/commits')) return { sha: 'commit-1' }
    if (endpoint.endsWith('/pages')) return { build_type: 'workflow' }
    if (endpoint.endsWith('/dispatches')) throw Object.assign(new Error('Actions disabled'), { status: 403 })
    return null
  }
  await assert.rejects(
    publishToGithub(github, user, 'portfolio', siteFiles),
    err => err.status === 502 && err.sha === 'commit-1' && err.repo === 'portfolio' && err.repositoryUrl === 'https://github.com/test-user/portfolio',
  )
})

test('GitHub reports queued, failed, and successful workflow deployments', async () => {
  for (const [status, conclusion, expected] of [
    ['in_progress', null, 'publishing'],
    ['completed', 'failure', 'failed'],
    ['completed', 'success', 'live'],
  ]) {
    const pagesUrl = 'https://test-user.github.io/portfolio/'
    const github = async endpoint => endpoint.endsWith('/pages')
      ? { html_url: pagesUrl }
      : { workflow_runs: [{ status, conclusion }] }
    const result = await githubPublishStatus(github, { login: 'test-user' }, 'portfolio', 'published')
    assert.equal(result.state, expected)
    if (expected === 'live') assert.equal(result.url, pagesUrl)
  }
})

test('Cloudflare publishes the expected static assets and manifest to a managed project', async t => {
  const path = '/accounts/' + account + '/pages/projects'
  const project = path + '/portfolio'
  const deploymentId = '12345678-1234-1234-1234-123456789abc'
  const uploaded = new Map()
  let deployed = false
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const endpoint = new URL(input).pathname.replace('/client/v4', '')
    const ok = result => Response.json({ success: true, result })
    if (endpoint === project) return Response.json({ success: false }, { status: 404 })
    if (endpoint === path) {
      assert.equal(init.method, 'POST')
      assert.deepEqual(JSON.parse(init.body), { name: 'portfolio', production_branch: 'folio-studio' })
      return ok({ production_branch: 'folio-studio', subdomain: 'portfolio.pages.dev' })
    }
    if (endpoint === project + '/upload-token') return ok({ jwt: 'test-upload-token' })
    if (endpoint === '/pages/assets/check-missing') return ok(JSON.parse(init.body).hashes)
    if (endpoint === '/pages/assets/upload') {
      assert.equal(init.headers.Authorization, 'Bearer test-upload-token')
      const [file] = JSON.parse(init.body)
      uploaded.set(file.key, file.value)
      return ok(null)
    }
    if (endpoint === '/pages/assets/upsert-hashes') return ok(null)
    if (endpoint === project + '/deployments') {
      assert.equal(init.method, 'POST')
      assert.equal(init.body.get('branch'), 'folio-studio')
      const manifest = JSON.parse(init.body.get('manifest'))
      assert.deepEqual(Object.fromEntries(Object.entries(manifest).map(([file, key]) =>
        [file.slice(1), uploaded.get(key)])), siteFiles)
      deployed = true
      return ok({ id: deploymentId })
    }
    if (endpoint === project + '/deployments/' + deploymentId) return ok({ latest_stage: { name: 'deploy', status: 'success' } })
    throw new Error('Unexpected Cloudflare request: ' + endpoint)
  })
  assert.deepEqual(await publishToCloudflare('test-account-token', account, 'portfolio', siteFiles), {
    account, project: 'portfolio', id: deploymentId, url: 'https://portfolio.pages.dev',
  })
  assert.equal(deployed, true)
  assert.deepEqual(await cloudflarePublishStatus('test-account-token', account, 'portfolio', deploymentId), { state: 'live' })
})

test('Cloudflare rejects missing or invalid website assets and foreign projects', async t => {
  assert.throws(() => validateCloudflareFiles({ 'index.html': siteFiles['index.html'] }), { status: 400 })
  assert.throws(() => validateCloudflareFiles({ ...siteFiles, 'portfolio.js': 'invalid!' }), { status: 400 })
  assert.throws(() => validateCloudflareFiles({ ...siteFiles, 'extra.txt': 'dGVzdA==' }), { status: 400 })
  assert.doesNotThrow(() => validateCloudflareFiles(siteFiles))
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ success: true, result: { source: { type: 'github' }, production_branch: 'main' } }))
  await assert.rejects(publishToCloudflare('test-account-token', account, 'portfolio', siteFiles), { status: 409 })
})

function invokeRoute(handler, { method = 'GET', url, headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body ? [Buffer.from(body)] : [])
    req.method = method
    req.url = url
    req.headers = headers
    const responseHeaders = new Map()
    const chunks = []
    let statusCode = 200
    const res = {
      setHeader(name, value) { responseHeaders.set(name.toLowerCase(), value) },
      getHeader(name) { return responseHeaders.get(name.toLowerCase()) },
      writeHead(status, extraHeaders = {}) {
        statusCode = status
        for (const [k, v] of Object.entries(extraHeaders)) responseHeaders.set(k.toLowerCase(), v)
      },
      end(chunk = '') {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        resolve({ status: statusCode, headers: responseHeaders, body: Buffer.concat(chunks).toString('utf8') })
      },
    }
    Promise.resolve(handler(req, res, () => reject(new Error('Unexpected fallthrough')))).catch(reject)
  })
}

function cookiePair(setCookieHeader, name) {
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader].filter(Boolean)
  const match = list.map(v => v.match(new RegExp(`^${name}=([^;]+)`))).find(Boolean)
  return match ? `${name}=${match[1]}` : ''
}

test('GitHub and Cloudflare publishing sessions are bound to the Google Drive owner and invalidate on mismatch', async t => {
  const origin = 'http://127.0.0.1:5173'
  const githubRoutes = createGithubRoutes({
    FOLIO_PUBLIC_ORIGIN: origin,
    GITHUB_APP_SLUG: 'folio-app',
    GITHUB_APP_CLIENT_ID: 'gh-client',
    GITHUB_APP_CLIENT_SECRET: 'gh-secret',
  })
  const cloudflareRoutes = createCloudflareRoutes({
    FOLIO_PUBLIC_ORIGIN: origin,
    CLOUDFLARE_OAUTH_CLIENT_ID: 'cf-client',
    CLOUDFLARE_OAUTH_CLIENT_SECRET: 'cf-secret',
  })

  // Login requires a valid Google Drive owner.
  const noOwnerGh = await invokeRoute(githubRoutes, { url: '/api/github/login' })
  assert.equal(noOwnerGh.status, 400)
  const noOwnerCf = await invokeRoute(cloudflareRoutes, { url: '/api/cloudflare/login' })
  assert.equal(noOwnerCf.status, 400)

  t.mock.method(globalThis, 'fetch', async input => {
    const url = String(input)
    if (url.includes('github.com/login/oauth/access_token')) return Response.json({ access_token: 'gh-tok' })
    if (url.endsWith('/user')) return Response.json({ login: 'octo-a', id: 101 })
    if (url.includes('/user/installations')) return Response.json({ installations: [{ account: { id: 101 } }] })
    if (url.includes('dash.cloudflare.com/oauth2/token')) return Response.json({ access_token: 'cf-tok', expires_in: 1800 })
    if (url.includes('/accounts?per_page=50')) return Response.json({ success: true, result: [{ id: account, name: 'CF A' }] })
    throw new Error('Unexpected fetch: ' + url)
  })

  // Connect GitHub for account-a.
  const ghLogin = await invokeRoute(githubRoutes, { url: '/api/github/login?owner=account-a' })
  assert.equal(ghLogin.status, 303)
  const ghState = new URL(ghLogin.headers.get('location')).searchParams.get('state')
  const ghOauthCookie = cookiePair(ghLogin.headers.get('set-cookie'), 'folio_github_oauth')
  const ghCb = await invokeRoute(githubRoutes, {
    url: `/api/github/callback?code=c1&state=${ghState}`,
    headers: { cookie: ghOauthCookie },
  })
  assert.equal(ghCb.status, 303)
  const ghSessionCookie = cookiePair(ghCb.headers.get('set-cookie'), 'folio_github_session')
  assert.ok(ghSessionCookie)

  // Account A sees the session; Account B (without prior disconnect) invalidates it and clears cookie.
  const ghOk = await invokeRoute(githubRoutes, {
    url: '/api/github/session',
    headers: { cookie: ghSessionCookie, 'x-folio-owner': 'account-a' },
  })
  assert.equal(JSON.parse(ghOk.body).login, 'octo-a')

  const ghMismatch = await invokeRoute(githubRoutes, {
    url: '/api/github/session',
    headers: { cookie: ghSessionCookie, 'x-folio-owner': 'account-b' },
  })
  assert.equal(JSON.parse(ghMismatch.body).login, '')
  assert.match(String(ghMismatch.headers.get('set-cookie')), /folio_github_session=;.*Max-Age=0/)

  const ghAfterInvalidation = await invokeRoute(githubRoutes, {
    method: 'POST',
    url: '/api/github/publish',
    headers: { origin, cookie: ghSessionCookie, 'x-folio-owner': 'account-a', 'content-type': 'application/json' },
    body: JSON.stringify({ repo: 'site', files: siteFiles }),
  })
  assert.equal(ghAfterInvalidation.status, 401)

  // Connect Cloudflare for account-a.
  const cfLogin = await invokeRoute(cloudflareRoutes, { url: '/api/cloudflare/login?owner=account-a' })
  assert.equal(cfLogin.status, 303)
  const cfState = new URL(cfLogin.headers.get('location')).searchParams.get('state')
  const cfOauthCookie = cookiePair(cfLogin.headers.get('set-cookie'), 'folio_cloudflare_oauth')
  const cfCb = await invokeRoute(cloudflareRoutes, {
    url: `/api/cloudflare/callback?code=c2&state=${cfState}`,
    headers: { cookie: cfOauthCookie },
  })
  assert.equal(cfCb.status, 303)
  const cfSessionCookie = cookiePair(cfCb.headers.get('set-cookie'), 'folio_cloudflare_session')
  assert.ok(cfSessionCookie)

  const cfOk = await invokeRoute(cloudflareRoutes, {
    url: '/api/cloudflare/session',
    headers: { cookie: cfSessionCookie, 'x-folio-owner': 'account-a' },
  })
  assert.equal(JSON.parse(cfOk.body).accounts.length, 1)

  const cfMismatchPublish = await invokeRoute(cloudflareRoutes, {
    method: 'POST',
    url: '/api/cloudflare/publish',
    headers: { origin, cookie: cfSessionCookie, 'x-folio-owner': 'account-b', 'content-type': 'application/json' },
    body: JSON.stringify({ account, project: 'portfolio', files: siteFiles }),
  })
  assert.equal(cfMismatchPublish.status, 401)
  assert.match(String(cfMismatchPublish.headers.get('set-cookie')), /folio_cloudflare_session=;.*Max-Age=0/)
})

test('R1/R3/R4: owner validation, delayed disconnect, and pending or in-flight OAuth invalidation', async t => {
  const origin = 'http://127.0.0.1:5173'
  const githubRoutes = createGithubRoutes({
    FOLIO_PUBLIC_ORIGIN: origin,
    GITHUB_APP_SLUG: 'folio-app',
    GITHUB_APP_CLIENT_ID: 'gh-client',
    GITHUB_APP_CLIENT_SECRET: 'gh-secret',
  })
  const cloudflareRoutes = createCloudflareRoutes({
    FOLIO_PUBLIC_ORIGIN: origin,
    CLOUDFLARE_OAUTH_CLIENT_ID: 'cf-client',
    CLOUDFLARE_OAUTH_CLIENT_SECRET: 'cf-secret',
  })

  // Missing or malformed owner on disconnect is rejected (no blind fallback).
  assert.equal((await invokeRoute(githubRoutes, { method: 'POST', url: '/api/github/disconnect', headers: { origin } })).status, 400)
  assert.equal((await invokeRoute(cloudflareRoutes, { method: 'POST', url: '/api/cloudflare/disconnect', headers: { origin, 'x-folio-owner': 'bad owner!' } })).status, 400)

  let releaseInFlightGithub
  const inFlightGithubGate = new Promise(resolve => { releaseInFlightGithub = resolve })
  let holdGithubUser = false

  t.mock.method(globalThis, 'fetch', async input => {
    const url = String(input)
    if (url.includes('github.com/login/oauth/access_token')) return Response.json({ access_token: 'gh-tok' })
    if (url.endsWith('/user')) {
      if (holdGithubUser) await inFlightGithubGate
      return Response.json({ login: 'octo-user', id: 202 })
    }
    if (url.includes('/user/installations')) return Response.json({ installations: [{ account: { id: 202 } }] })
    if (url.includes('dash.cloudflare.com/oauth2/token')) return Response.json({ access_token: 'cf-tok', expires_in: 1800 })
    if (url.includes('/accounts?per_page=50')) return Response.json({ success: true, result: [{ id: account, name: 'CF B' }] })
    throw new Error('Unexpected fetch: ' + url)
  })

  // 1. OAuth callback after disconnect fails, without affecting Account B's newer authorization.
  const ghLoginA = await invokeRoute(githubRoutes, { url: '/api/github/login?owner=account-a' })
  const ghStateA = new URL(ghLoginA.headers.get('location')).searchParams.get('state')
  const ghOauthCookieA = cookiePair(ghLoginA.headers.get('set-cookie'), 'folio_github_oauth')

  const ghLoginB = await invokeRoute(githubRoutes, { url: '/api/github/login?owner=account-b' })
  const ghStateB = new URL(ghLoginB.headers.get('location')).searchParams.get('state')
  const ghOauthCookieB = cookiePair(ghLoginB.headers.get('set-cookie'), 'folio_github_oauth')

  // Account A disconnects before callback arrives.
  assert.equal((await invokeRoute(githubRoutes, {
    method: 'POST', url: '/api/github/disconnect', headers: { origin, 'x-folio-owner': 'account-a' },
  })).status, 200)

  const staleCbA = await invokeRoute(githubRoutes, {
    url: `/api/github/callback?code=cA&state=${ghStateA}`,
    headers: { cookie: ghOauthCookieA },
  })
  assert.equal(staleCbA.headers.get('location'), '/portfolio?github=error')
  assert.equal(cookiePair(staleCbA.headers.get('set-cookie'), 'folio_github_session'), '')

  // Account B's callback still succeeds.
  const validCbB = await invokeRoute(githubRoutes, {
    url: `/api/github/callback?code=cB&state=${ghStateB}`,
    headers: { cookie: ghOauthCookieB },
  })
  assert.equal(validCbB.headers.get('location'), '/portfolio?github=connected')
  const ghSessionB = cookiePair(validCbB.headers.get('set-cookie'), 'folio_github_session')
  assert.ok(ghSessionB)

  // 2. Delayed disconnect from Account A does NOT revoke Account B's session.
  await invokeRoute(githubRoutes, {
    method: 'POST', url: '/api/github/disconnect',
    headers: { origin, cookie: ghSessionB, 'x-folio-owner': 'account-a' },
  })
  const ghSessionCheckB = await invokeRoute(githubRoutes, {
    url: '/api/github/session',
    headers: { cookie: ghSessionB, 'x-folio-owner': 'account-b' },
  })
  assert.equal(JSON.parse(ghSessionCheckB.body).login, 'octo-user')

  // 3. Owner mismatch or malformed owner on status endpoint invalidates session.
  const ghStatusMismatch = await invokeRoute(githubRoutes, {
    url: `/api/github/status?repo=site&sha=${'a'.repeat(40)}`,
    headers: { cookie: ghSessionB, 'x-folio-owner': 'bad owner!' },
  })
  assert.equal(ghStatusMismatch.status, 401)
  assert.match(String(ghStatusMismatch.headers.get('set-cookie')), /folio_github_session=;.*Max-Age=0/)

  // 4. OAuth callback already in progress during disconnect cannot create a session.
  const ghLoginInFlight = await invokeRoute(githubRoutes, { url: '/api/github/login?owner=account-c' })
  const ghStateInFlight = new URL(ghLoginInFlight.headers.get('location')).searchParams.get('state')
  const ghOauthInFlight = cookiePair(ghLoginInFlight.headers.get('set-cookie'), 'folio_github_oauth')
  holdGithubUser = true
  const cbPromise = invokeRoute(githubRoutes, {
    url: `/api/github/callback?code=cC&state=${ghStateInFlight}`,
    headers: { cookie: ghOauthInFlight },
  })
  await new Promise(resolve => setTimeout(resolve, 10))
  await invokeRoute(githubRoutes, {
    method: 'POST', url: '/api/github/disconnect', headers: { origin, 'x-folio-owner': 'account-c' },
  })
  releaseInFlightGithub()
  const inFlightResult = await cbPromise
  assert.equal(inFlightResult.headers.get('location'), '/portfolio?github=error')
  assert.equal(cookiePair(inFlightResult.headers.get('set-cookie'), 'folio_github_session'), '')

  // 5. Cloudflare delayed disconnect and status mismatch.
  const cfLoginB = await invokeRoute(cloudflareRoutes, { url: '/api/cloudflare/login?owner=account-b' })
  const cfStateB = new URL(cfLoginB.headers.get('location')).searchParams.get('state')
  const cfOauthB = cookiePair(cfLoginB.headers.get('set-cookie'), 'folio_cloudflare_oauth')
  const cfCbB = await invokeRoute(cloudflareRoutes, {
    url: `/api/cloudflare/callback?code=cfB&state=${cfStateB}`,
    headers: { cookie: cfOauthB },
  })
  const cfSessionB = cookiePair(cfCbB.headers.get('set-cookie'), 'folio_cloudflare_session')
  assert.ok(cfSessionB)

  await invokeRoute(cloudflareRoutes, {
    method: 'POST', url: '/api/cloudflare/disconnect',
    headers: { origin, cookie: cfSessionB, 'x-folio-owner': 'account-a' },
  })
  const cfStatusB = await invokeRoute(cloudflareRoutes, {
    url: `/api/cloudflare/status?account=${account}&project=portfolio&id=12345678-1234-1234-1234-123456789abc`,
    headers: { cookie: cfSessionB, 'x-folio-owner': 'account-b' },
  })
  assert.equal(cfStatusB.status, 502) // Passes owner check and reaches mocked fetch (which throws on status URL)
  const cfStatusMismatch = await invokeRoute(cloudflareRoutes, {
    url: `/api/cloudflare/status?account=${account}&project=portfolio&id=12345678-1234-1234-1234-123456789abc`,
    headers: { cookie: cfSessionB, 'x-folio-owner': 'account-a' },
  })
  assert.equal(cfStatusMismatch.status, 401)
})
