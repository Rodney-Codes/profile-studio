import { randomBytes } from 'node:crypto'
import { cloudflareAccounts, cloudflarePublishStatus, isDeploymentId, isProjectName, publishToCloudflare, validateCloudflareFiles } from './cloudflarePublisher.js'
import { readPublishRequest, requestError } from './publishingHttp.js'

const apiPath = '/api/cloudflare/'
const stateCookie = 'folio_cloudflare_oauth'
const sessionCookie = 'folio_cloudflare_session'
const authorizationLifetime = 600
const sessionLifetime = 2700
const maxPayload = 40 * 1024 * 1024
const cloudflare = 'https://dash.cloudflare.com/oauth2/'
const publishingScopes = 'account-settings.read page.write'
const validOwner = /^[\w.-]{1,128}$/

function readCookie(request, name) {
  return (request.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([a-zA-Z0-9_-]+)'))?.[1]
}

function setCookie(response, name, value, age, secure) {
  const cookie = name + '=' + value + '; Path=' + apiPath + '; HttpOnly; SameSite=Lax; Max-Age=' + age + (secure ? '; Secure' : '')
  response.setHeader('Set-Cookie', [...(response.getHeader('Set-Cookie') ?? []), cookie])
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(value))
}

function redirect(response, location) {
  response.writeHead(303, { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
  response.end()
}

function finishConnection(response, result, connection) {
  if (!connection) return redirect(response, '/portfolio?cloudflare=' + result)
  const nonce = randomBytes(18).toString('base64')
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'nonce-" + nonce + "'; frame-ancestors 'none'",
  })
  response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Cloudflare connection</title>
    <h1>${result === 'connected' ? 'Cloudflare is connected.' : result === 'no-account' ? 'No Cloudflare account was available.' : 'Cloudflare authorization did not complete.'}</h1>
    <p>You can close this tab and return to Folio Studio.</p>
    <script nonce="${nonce}">
      history.replaceState(null, '', '/');
      const channel = new BroadcastChannel('folio-cloudflare-connection:${connection}');
      channel.postMessage('${result}');
      channel.close();
      window.close();
    </script></html>`)
}

export function createCloudflareRoutes(env) {
  const origin = new URL(env.FOLIO_PUBLIC_ORIGIN || 'http://127.0.0.1:5173').origin
  const secure = origin.startsWith('https:')
  const callback = origin + apiPath + 'callback'
  const clientId = env.CLOUDFLARE_OAUTH_CLIENT_ID
  const clientSecret = env.CLOUDFLARE_OAUTH_CLIENT_SECRET
  const enabled = Boolean(clientId && clientSecret)
  const states = new Map()
  const sessions = new Map()
  const activeProjects = new Set()
  const ownerEpoch = new Map()

  return async function cloudflareRoutes(request, response, next) {
    const url = new URL(request.url, origin)
    if (!url.pathname.startsWith(apiPath)) return next()
    const route = url.pathname.slice(apiPath.length)
    const now = Date.now()
    for (const [id, state] of states) if (state.expires <= now) states.delete(id)
    for (const [id, session] of sessions) if (session.expires <= now) sessions.delete(id)
    const sessionId = readCookie(request, sessionCookie)
    let session = sessions.get(sessionId)
    const requestOwner = typeof request.headers['x-folio-owner'] === 'string' ? request.headers['x-folio-owner'] : ''
    if (session && route !== 'callback' && route !== 'disconnect' && (!validOwner.test(requestOwner) || session.owner !== requestOwner)) {
      sessions.delete(sessionId)
      setCookie(response, sessionCookie, '', 0, secure)
      session = undefined
    }
    let connection
    try {
      if (request.method === 'POST' && request.headers.origin !== origin) {
        throw requestError(403, 'Open Folio Studio at its configured address to continue.')
      }
      if (request.method === 'GET' && route === 'session') {
        return json(response, 200, { enabled, accounts: session?.accounts ?? [] })
      }
      if (request.method === 'GET' && route === 'login') {
        if (!enabled) throw requestError(503, 'Cloudflare publishing needs a registered OAuth client.')
        const owner = url.searchParams.get('owner') ?? ''
        if (!validOwner.test(owner)) throw requestError(400, 'Sign in with Google before connecting Cloudflare.')
        const id = randomBytes(32).toString('base64url')
        const previousState = readCookie(request, stateCookie)
        states.delete(previousState)
        const requestedConnection = url.searchParams.get('connection')
        connection = /^[a-f0-9-]{36}$/.test(requestedConnection ?? '') ? requestedConnection : null
        const epoch = ownerEpoch.get(owner) ?? 0
        states.set(id, { connection, owner, epoch, expires: now + authorizationLifetime * 1000 })
        setCookie(response, stateCookie, id, authorizationLifetime, secure)
        return redirect(response, cloudflare + 'auth?' + new URLSearchParams({
          client_id: clientId, redirect_uri: callback, response_type: 'code', scope: publishingScopes, state: id,
        }))
      }
      if (request.method === 'GET' && route === 'callback') {
        const id = url.searchParams.get('state')
        const state = states.get(id)
        if (!enabled || !state || readCookie(request, stateCookie) !== id) return finishConnection(response, 'error')
        states.delete(id)
        connection = state.connection
        setCookie(response, stateCookie, '', 0, secure)
        const code = url.searchParams.get('code')
        if (!code) {
          const result = url.searchParams.get('error') === 'invalid_scope' ? 'invalid-scope' : 'error'
          return finishConnection(response, result, connection)
        }

        const exchange = await fetch(cloudflare + 'token', {
          method: 'POST', signal: AbortSignal.timeout(15000),
          body: new URLSearchParams({
            grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret,
            code, redirect_uri: callback,
          }),
        })
        const token = await exchange.json()
        if (!exchange.ok || !token.access_token) return finishConnection(response, 'error', connection)
        const accounts = await cloudflareAccounts(token.access_token)
        if (!accounts.length) return finishConnection(response, 'no-account', connection)
        if ((ownerEpoch.get(state.owner) ?? 0) !== state.epoch) return finishConnection(response, 'error', connection)
        const age = Number.isFinite(Number(token.expires_in)) && Number(token.expires_in) > 0
          ? Math.min(sessionLifetime, Math.floor(Number(token.expires_in))) : sessionLifetime
        const newId = randomBytes(32).toString('base64url')
        sessions.delete(sessionId)
        sessions.set(newId, { token: token.access_token, accounts, owner: state.owner, expires: Date.now() + age * 1000 })
        setCookie(response, sessionCookie, newId, age, secure)
        return finishConnection(response, 'connected', connection)
      }
      if (request.method === 'POST' && route === 'disconnect') {
        if (!validOwner.test(requestOwner)) throw requestError(400, 'A valid account identity is required to disconnect.')
        ownerEpoch.set(requestOwner, (ownerEpoch.get(requestOwner) ?? 0) + 1)
        for (const [pendingId, pending] of states) if (pending.owner === requestOwner) states.delete(pendingId)
        if (session && session.owner === requestOwner) {
          sessions.delete(sessionId)
          setCookie(response, sessionCookie, '', 0, secure)
        }
        return json(response, 200, { enabled, accounts: [] })
      }
      if (!session) throw requestError(401, 'Connect Cloudflare before publishing.')
      if (request.method === 'POST' && route === 'publish') {
        const { account, project, files } = (await readPublishRequest(request, maxPayload)) ?? {}
        if (!session.accounts.some(value => value.id === account)) throw requestError(403, 'Choose a connected Cloudflare account.')
        if (!isProjectName(project)) throw requestError(400, 'Enter a project name with up to 58 lowercase letters, numbers, or hyphens.')
        validateCloudflareFiles(files)
        const key = account + '/' + project
        if (activeProjects.has(key)) throw requestError(409, 'This project is already publishing.')
        activeProjects.add(key)
        try { return json(response, 202, await publishToCloudflare(session.token, account, project, files)) }
        finally { activeProjects.delete(key) }
      }
      if (request.method === 'GET' && route === 'status') {
        const account = url.searchParams.get('account')
        const project = url.searchParams.get('project')
        const id = url.searchParams.get('id')
        if (!isProjectName(project) || !isDeploymentId(id) || !session.accounts.some(value => value.id === account)) {
          throw requestError(400, 'A valid Cloudflare deployment is required.')
        }
        return json(response, 200, await cloudflarePublishStatus(session.token, account, project, id))
      }
      throw requestError(404, 'This Cloudflare action is unavailable.')
    } catch (cause) {
      request.resume()
      if (route === 'callback') return finishConnection(response, 'error', connection)
      if (cause.status === 401) {
        sessions.delete(sessionId)
        setCookie(response, sessionCookie, '', 0, secure)
      }
      return json(response, cause.status || 502, { error: cause.status ? cause.message : 'Cloudflare could not be reached. Try again.' })
    }
  }
}

export function cloudflareRoutesPlugin(env) {
  function attach(server) {
    server.middlewares.use(createCloudflareRoutes(env))
  }
  return { name: 'folio-cloudflare', configureServer: attach, configurePreviewServer: attach }
}
