import assert from 'node:assert/strict'
import test from 'node:test'
import { githubPublishStatus, publishToGithub } from '../../server/publishing/githubPublisher.js'
import { cloudflarePublishStatus, publishToCloudflare, validateCloudflareFiles } from '../../server/publishing/cloudflarePublisher.js'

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
