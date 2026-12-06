export async function githubRequest(route, options = {}) {
  const response = await fetch(`/api/github/${route}`, { ...options, signal: AbortSignal.timeout(120000) })
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.error || 'GitHub publishing could not be completed.')
  return payload
}

function base64(bytes) {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768))
  }
  return btoa(binary)
}

export function submitGithubPublish(repo, files) {
  return githubRequest('publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo, files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, base64(bytes)])) }),
  })
}

export function deploymentStatus(deployment) {
  return githubRequest(`status?${new URLSearchParams({ repo: deployment.repo, sha: deployment.sha })}`)
}
