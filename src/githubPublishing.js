import { encodeWebsiteFiles } from './publishingFiles'

export async function githubRequest(route, options = {}) {
  const response = await fetch(`/api/github/${route}`, { ...options, signal: AbortSignal.timeout(120000) })
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.error || 'GitHub publishing could not be completed.')
  return payload
}

export function submitGithubPublish(repo, files) {
  return githubRequest('publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo, files: encodeWebsiteFiles(files) }),
  })
}

export function deploymentStatus(deployment) {
  return githubRequest(`status?${new URLSearchParams({ repo: deployment.repo, sha: deployment.sha })}`)
}
