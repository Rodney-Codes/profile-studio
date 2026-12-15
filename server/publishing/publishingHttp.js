export function requestError(status, message) {
  return Object.assign(new Error(message), { status })
}

export async function readPublishRequest(request, maxPayload) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) {
    throw requestError(415, 'Expected a website export.')
  }
  const parts = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxPayload) throw requestError(413, 'The website package is too large. Choose a smaller resume or photo.')
    parts.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')) }
  catch { throw requestError(400, 'The website export could not be read.') }
}
