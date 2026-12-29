import { createHash, randomBytes } from 'node:crypto'
import { githubClient, githubPublishStatus, publishToGithub } from './githubPublisher.js'
import { readPublishRequest, requestError } from './publishingHttp.js'

const sessionCookie = 'folio_github_session'
const oauthCookie = 'folio_github_oauth'
const sessionDuration = 45 * 60_000
const oauthDuration = 10 * 60_000
const maxPayload = 10 * 1024 * 1024
const validRepo = /^(?!\.{1,2}$)[a-zA-Z0-9._-]{1,70}$/
const validSha = /^[a-f0-9]{40}$/
const validConnection = /^[a-f0-9-]{36}$/
const validOwner = /^[\w.-]{1,128}$/

function getCookie(request, name) {
  return (request.headers.cookie || '').match(new RegExp(`(?:^|; )${name}=([a-zA-Z0-9_-]+)`))?.[1]
}

function setCookie(response, name, value, age, secure) {
  const cookie = `${name}=${value}; Path=/api/github; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`
  const headers = response.getHeader('Set-Cookie') ?? []
  response.setHeader('Set-Cookie', [...headers, cookie])
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(value))
}

function finishConnectionWindow(response, id, error) {
  const nonce = randomBytes(18).toString('base64')
  const result = error ? 'error' : 'connected'
  const message = error ? 'GitHub authorization did not complete.' : 'GitHub is connected.'
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; frame-ancestors 'none'`,
  })
  response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>GitHub connection</title>
    <h1>${message}</h1><p>You can close this tab and return to Folio Studio.</p>
    <script nonce="${nonce}">
      history.replaceState(null, '', '/');
      const channel = new BroadcastChannel('folio-github-connection:${id}');
      channel.postMessage('${result}');
      channel.close();
      window.close();
    </script></html>`)
}

function validateWebsite(body) {
  if (!validRepo.test(body?.repo ?? '')) throw requestError(400, 'Use a repository name with up to 70 letters, numbers, dots, hyphens, or underscores.')
  const files = body?.files
  if (!files || Object.keys(files).some(name => !['index.html', 'portfolio.css', 'portfolio.js', 'resume.pdf'].includes(name))
    || ['index.html', 'portfolio.css', 'portfolio.js'].some(name => !files[name])
    || Object.values(files).some(value => typeof value !== 'string' || !/^[a-zA-Z0-9+/]+={0,2}$/.test(value))) {
    throw requestError(400, 'The published website files are missing or invalid.')
  }
}

export function createGithubRoutes(env) {
  const origin = new URL(env.FOLIO_PUBLIC_ORIGIN || 'http://127.0.0.1:5173').origin
  const secure = origin.startsWith('https:')
  const callback = `${origin}/api/github/callback`
  const enabled = Boolean(env.GITHUB_APP_CLIENT_ID && env.GITHUB_APP_CLIENT_SECRET && env.GITHUB_APP_SLUG)
  const installUrl = enabled ? `https://github.com/apps/${encodeURIComponent(env.GITHUB_APP_SLUG)}/installations/new` : ''
  const states = new Map()
  const sessions = new Map()
  const ownerEpoch = new Map()

  return async function githubRoutes(request, response, next) {
    const url = new URL(request.url, origin)
    if (!url.pathname.startsWith('/api/github/')) return next()
    const now = Date.now()
    for (const [id, value] of states) if (value.expires < now) states.delete(id)
    for (const [id, value] of sessions) if (value.expires < now) sessions.delete(id)
    const sessionId = getCookie(request, sessionCookie)
    let session = sessions.get(sessionId)
    const route = url.pathname.slice('/api/github/'.length)
    const requestOwner = typeof request.headers['x-folio-owner'] === 'string' ? request.headers['x-folio-owner'] : ''
    if (session && route !== 'callback' && route !== 'disconnect' && (!validOwner.test(requestOwner) || session.owner !== requestOwner)) {
      sessions.delete(sessionId)
      setCookie(response, sessionCookie, '', 0, secure)
      session = undefined
    }
    const returnToStudio = (error, connectionId) => {
      if (connectionId) return finishConnectionWindow(response, connectionId, error)
      response.writeHead(303, { Location: `/portfolio?github=${error ? 'error' : 'connected'}`, 'Cache-Control': 'no-store' })
      response.end()
    }

    try {
      if (request.method === 'GET' && route === 'session') {
        let installed = null
        if (session) {
          try {
            const { installations } = await session.github('/user/installations?per_page=100')
            installed = installations.some(item => item.account?.id === session.user.id && !item.suspended_at)
          } catch (error) {
            if (error.githubStatus === 401) {
              sessions.delete(sessionId)
              setCookie(response, sessionCookie, '', 0, secure)
              return json(response, 200, { enabled, installUrl, login: '', installed })
            }
          }
        }
        return json(response, 200, { enabled, installUrl, login: session?.user.login ?? '', installed })
      }
      if (request.method === 'POST' && request.headers.origin !== origin) {
        throw requestError(403, 'Open this Folio Studio address to connect or publish.')
      }
      if (request.method === 'GET' && route === 'login') {
        if (!enabled) throw requestError(503, 'GitHub publishing needs a registered GitHub App.')
        const owner = url.searchParams.get('owner') ?? ''
        if (!validOwner.test(owner)) throw requestError(400, 'Sign in with Google before connecting GitHub.')
        const state = randomBytes(32).toString('base64url')
        const verifier = randomBytes(32).toString('base64url')
        const challenge = createHash('sha256').update(verifier).digest('base64url')
        const connection = url.searchParams.get('connection') ?? ''
        const connectionId = validConnection.test(connection) ? connection : null
        const epoch = ownerEpoch.get(owner) ?? 0
        states.set(state, { verifier, connectionId, owner, epoch, expires: now + oauthDuration })
        setCookie(response, oauthCookie, state, oauthDuration / 1000, secure)
        const parameters = new URLSearchParams({
          client_id: env.GITHUB_APP_CLIENT_ID, redirect_uri: callback, state,
          code_challenge: challenge, code_challenge_method: 'S256', allow_signup: 'true',
        })
        response.writeHead(303, { Location: `https://github.com/login/oauth/authorize?${parameters}`, 'Cache-Control': 'no-store' })
        response.end()
        return
      }
      if (request.method === 'GET' && route === 'callback') {
        const state = url.searchParams.get('state')
        const info = states.get(state)
        setCookie(response, oauthCookie, '', 0, secure)
        if (!enabled || !info || getCookie(request, oauthCookie) !== state) return returnToStudio(true)
        states.delete(state)
        if (!url.searchParams.get('code')) return returnToStudio(true, info.connectionId)
        try {
          const exchange = await fetch('https://github.com/login/oauth/access_token', {
            method: 'POST', signal: AbortSignal.timeout(15000),
            headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              client_id: env.GITHUB_APP_CLIENT_ID, client_secret: env.GITHUB_APP_CLIENT_SECRET,
              code: url.searchParams.get('code'), redirect_uri: callback, code_verifier: info.verifier,
            }),
          })
          const token = await exchange.json()
          if (!exchange.ok || !token.access_token) return returnToStudio(true, info.connectionId)
          const github = githubClient(token.access_token)
          const { login, id } = await github('/user')
          if ((ownerEpoch.get(info.owner) ?? 0) !== info.epoch) return returnToStudio(true, info.connectionId)
          sessions.delete(sessionId)
          const idCookie = randomBytes(32).toString('base64url')
          sessions.set(idCookie, { github, user: { login, id }, owner: info.owner, expires: now + sessionDuration, publishing: false })
          setCookie(response, sessionCookie, idCookie, sessionDuration / 1000, secure)
          return returnToStudio(false, info.connectionId)
        } catch {
          return returnToStudio(true, info.connectionId)
        }
      }
      if (request.method === 'POST' && route === 'disconnect') {
        if (!validOwner.test(requestOwner)) throw requestError(400, 'A valid account identity is required to disconnect.')
        ownerEpoch.set(requestOwner, (ownerEpoch.get(requestOwner) ?? 0) + 1)
        for (const [pendingState, pending] of states) if (pending.owner === requestOwner) states.delete(pendingState)
        if (session && session.owner === requestOwner) {
          sessions.delete(sessionId)
          setCookie(response, sessionCookie, '', 0, secure)
        }
        return json(response, 200, { connected: false })
      }
      if (!session) throw requestError(401, 'Connect GitHub before publishing.')
      if (request.method === 'POST' && route === 'publish') {
        if (session.publishing) throw requestError(409, 'A portfolio publish is already in progress.')
        session.publishing = true
        try {
          const body = await readPublishRequest(request, maxPayload)
          validateWebsite(body)
          const result = await publishToGithub(session.github, session.user, body.repo, body.files)
          return json(response, 202, result)
        } finally {
          session.publishing = false
        }
      }
      if (request.method === 'GET' && route === 'status') {
        const repo = url.searchParams.get('repo') ?? ''
        const sha = url.searchParams.get('sha') ?? ''
        if (!validRepo.test(repo) || !validSha.test(sha)) throw requestError(400, 'A valid deployment reference is required.')
        return json(response, 200, await githubPublishStatus(session.github, session.user, repo, sha))
      }
      throw requestError(404, 'This GitHub action is unavailable.')
    } catch (error) {
      request.resume()
      if (route === 'callback') return returnToStudio(true)
      return json(response, error.status || 502, {
        error: error.status ? error.message : 'GitHub could not be reached. Try again.',
        ...(error.sha ? { sha: error.sha, repo: error.repo, repositoryUrl: error.repositoryUrl } : {}),
      })
    }
  }
}

export function githubRoutesPlugin(env) {
  function attach(server) {
    server.middlewares.use(createGithubRoutes(env))
  }
  return { name: 'folio-github', configureServer: attach, configurePreviewServer: attach }
}
