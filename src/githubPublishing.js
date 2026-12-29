import { encodeWebsiteFiles } from './publishingFiles'

export async function githubRequest(route, options = {}, owner = '') {
  const headers = { ...options.headers, ...(owner ? { 'X-Folio-Owner': owner } : {}) }
  const response = await fetch(`/api/github/${route}`, { ...options, headers, signal: AbortSignal.timeout(120000) })
  const payload = await response.json()
  if (!response.ok) {
    throw Object.assign(new Error(payload.error || 'GitHub publishing could not be completed.'), {
      ...(payload.sha ? { sha: payload.sha, repo: payload.repo, repositoryUrl: payload.repositoryUrl } : {}),
    })
  }
  return payload
}

export function submitGithubPublish(repo, files, owner = '') {
  return githubRequest('publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo, files: encodeWebsiteFiles(files) }),
  }, owner)
}

export function deploymentStatus(deployment, owner = '') {
  return githubRequest(`status?${new URLSearchParams({ repo: deployment.repo, sha: deployment.sha })}`, {}, owner)
}
