import { pagesWorkflow, pagesWorkflowPath } from './githubPagesWorkflow.js'

const repositoryDescription = 'Portfolio website managed by Folio Studio.'
const siteFiles = ['index.html', 'portfolio.js', 'portfolio.css', 'resume.pdf']

async function retryWhileSettingUp(request, statuses) {
  for (let attempt = 0; ; attempt++) {
    try { return await request() }
    catch (error) {
      if (attempt >= 3 || !statuses.includes(error.githubStatus)) throw error
      await new Promise(resolve => setTimeout(resolve, 1200))
    }
  }
}

export function githubClient(token) {
  return async function github(path, { method = 'GET', data, missing = false } = {}) {
    const response = await fetch(`https://api.github.com${path}`, {
      method, signal: AbortSignal.timeout(18000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(data ? { 'Content-Type': 'application/json' } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    })
    if (missing && response.status === 404) return null
    if (!response.ok) {
      const message = response.status === 401 ? 'Reconnect GitHub and try again.'
        : `GitHub returned ${response.status} for this step. Check the app’s repository permissions and try again.`
      throw Object.assign(new Error(message), { status: response.status === 401 ? 401 : 502, githubStatus: response.status })
    }
    return response.status === 204 ? null : response.json()
  }
}

export async function publishToGithub(github, user, repo, files) {
  const repoPath = `/repos/${user.login}/${repo}`
  let repository = await github(repoPath, { missing: true })
  if (!repository) {
    repository = await github('/user/repos', {
      method: 'POST', data: { name: repo, description: repositoryDescription, private: false, auto_init: true },
    })
  }
  if (repository.description !== repositoryDescription || repository.owner.id !== user.id || repository.private) {
    throw Object.assign(new Error('That name is used by another repository. Choose a new name for this portfolio.'), { status: 409 })
  }

  const branch = encodeURIComponent(repository.default_branch)
  const reference = await retryWhileSettingUp(() => github(`${repoPath}/git/ref/heads/${branch}`), [404, 409])
  const parent = await github(`${repoPath}/git/commits/${reference.object.sha}`)
  const existingResume = await github(`${repoPath}/contents/site/resume.pdf?ref=${branch}`, { missing: true })
  const contents = [
    ...siteFiles.filter(name => files[name]).map(name => [`site/${name}`, files[name]]),
    [pagesWorkflowPath, Buffer.from(pagesWorkflow).toString('base64')],
  ]
  const tree = await Promise.all(contents.map(async ([path, content]) => {
    const blob = await github(`${repoPath}/git/blobs`, { method: 'POST', data: { content, encoding: 'base64' } })
    return { path, mode: '100644', type: 'blob', sha: blob.sha }
  }))
  if (!files['resume.pdf'] && existingResume) tree.push({ path: 'site/resume.pdf', mode: '100644', type: 'blob', sha: null })
  const createdTree = await github(`${repoPath}/git/trees`, {
    method: 'POST', data: { base_tree: parent.tree.sha, tree },
  })
  const commit = await github(`${repoPath}/git/commits`, {
    method: 'POST', data: { message: 'Publish Folio Studio portfolio', tree: createdTree.sha, parents: [parent.sha] },
  })
  await github(`${repoPath}/git/refs/heads/${branch}`, {
    method: 'PATCH', data: { sha: commit.sha, force: false },
  })

  const pages = await github(`${repoPath}/pages`, { missing: true })
  if (!pages) await github(`${repoPath}/pages`, { method: 'POST', data: { build_type: 'workflow' } })
  else if (pages.build_type !== 'workflow') await github(`${repoPath}/pages`, { method: 'PUT', data: { build_type: 'workflow' } })

  const workflow = `${repoPath}/actions/workflows/folio-pages.yml`
  try {
    await retryWhileSettingUp(() => github(`${workflow}/dispatches`, {
      method: 'POST', data: { ref: repository.default_branch },
    }), [404, 422])
  } catch {
    throw Object.assign(new Error('The website files were committed, but GitHub could not start Pages deployment. Check Actions permissions, then publish again.'), {
      status: 502, repo, sha: commit.sha, repositoryUrl: repository.html_url,
    })
  }
  return { repo, sha: commit.sha, repositoryUrl: repository.html_url }
}

export async function githubPublishStatus(github, user, repo, sha) {
  const repoPath = `/repos/${user.login}/${repo}`
  const workflow = `${repoPath}/actions/workflows/folio-pages.yml/runs?event=workflow_dispatch&head_sha=${sha}&per_page=1`
  const runs = await github(workflow, { missing: true })
  const run = runs?.workflow_runs[0]
  if (!run || run.status !== 'completed') return { state: 'publishing', runUrl: run?.html_url }
  if (run.conclusion !== 'success') return { state: 'failed', runUrl: run.html_url }
  const pages = await github(`${repoPath}/pages`)
  return { state: 'live', url: pages.html_url, runUrl: run.html_url }
}
