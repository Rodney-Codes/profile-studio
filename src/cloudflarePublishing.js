import { useCallback, useEffect, useState } from 'react'
import { encodeWebsiteFiles } from './publishingFiles'

const defaultProject = 'folio-portfolio'

async function cloudflareRequest(route, options = {}, owner = '') {
  const headers = { ...options.headers, ...(owner ? { 'X-Folio-Owner': owner } : {}) }
  const response = await fetch('/api/cloudflare/' + route, { ...options, headers, signal: AbortSignal.timeout(180000) })
  const payload = await response.json()
  if (!response.ok) throw Object.assign(new Error(payload.error), { status: response.status })
  return payload
}

function rememberedProject(owner, account, draft) {
  if (!owner || !account) return defaultProject
  try { return localStorage.getItem('folio-cloudflare:' + owner + ':' + account + ':' + draft) || defaultProject }
  catch { return defaultProject }
}

export function useCloudflarePublishing({ active, connectionId, draft, owner = '' }) {
  const [session, setSession] = useState(null)
  const [selection, setSelection] = useState(null)
  const [deployment, setDeployment] = useState(null)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState('')
  const account = session?.accounts.find(item => item.id === selection?.account)?.id ?? session?.accounts[0]?.id ?? ''
  const project = selection?.account === account ? selection.project : rememberedProject(owner, account, draft)

  const load = useCallback(async () => {
    const next = await cloudflareRequest('session', {}, owner)
    setSession(next)
    return next
  }, [owner])

  const finish = useCallback(async result => {
    setConnecting(false)
    if (result === 'no-account') {
      setError('No Cloudflare account was available. Finish creating your account on Cloudflare, then connect again.')
    } else if (result === 'invalid-scope') {
      setError('Cloudflare rejected the publishing permissions. Check that the OAuth client has Pages Edit and Account Settings Read.')
    } else if (result === 'error') {
      setError('Cloudflare authorization did not complete. Try connecting again.')
    } else {
      setError('')
      try { await load() }
      catch (cause) { setError(cause.message) }
    }
  }, [load])

  useEffect(() => {
    if (!active) return
    let current = true
    cloudflareRequest('session', {}, owner).then(next => {
      if (current) setSession(next)
    }, cause => {
      if (current) setError(cause.message)
    })
    return () => { current = false }
  }, [active, owner])

  useEffect(() => {
    const channel = new BroadcastChannel('folio-cloudflare-connection:' + connectionId)
    channel.onmessage = ({ data }) => {
      if (['connected', 'error', 'no-account', 'invalid-scope'].includes(data)) void finish(data)
    }
    return () => channel.close()
  }, [connectionId, finish])

  useEffect(() => {
    if (deployment?.state !== 'publishing') return
    const timer = setTimeout(async () => {
      try {
        const { account, project, id } = deployment
        const params = new URLSearchParams({ account, project, id })
        const { state } = await cloudflareRequest('status?' + params, {}, owner)
        setDeployment(current => current === deployment ? {
          ...deployment,
          state: state === 'publishing' && Date.now() - deployment.started > 120000 ? 'pending' : state,
        } : current)
      } catch (cause) {
        setDeployment(current => current === deployment ? { ...deployment, state: 'pending' } : current)
        setError(cause.message)
        if (cause.status === 401) load().catch(() => {})
      }
    }, 4000)
    return () => clearTimeout(timer)
  }, [deployment, load, owner])

  async function disconnect() {
    setError('')
    try {
      setSession(await cloudflareRequest('disconnect', { method: 'POST' }, owner))
      setSelection(null)
      setDeployment(null)
      setConnecting(false)
    } catch (cause) { setError(cause.message) }
  }

  async function publish(files) {
    setError('')
    setDeployment(null)
    let result
    try {
      result = await cloudflareRequest('publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account, project: project.trim(), files: encodeWebsiteFiles(files) }),
      }, owner)
    } catch (cause) {
      if (cause.status === 401) load().catch(() => {})
      throw cause
    }
    if (owner && result.account) {
      try { localStorage.setItem('folio-cloudflare:' + owner + ':' + result.account + ':' + draft, result.project) }
      catch { /* The portfolio still deploys on Cloudflare. */ }
    }
    setDeployment({ ...result, state: 'publishing', started: Date.now() })
  }

  const loginUrl = '/api/cloudflare/login?connection=' + connectionId + (owner ? '&owner=' + encodeURIComponent(owner) : '')
  return {
    session, account, project, deployment, connecting, error, loginUrl, finish, publish, disconnect,
    chooseAccount(value) {
      setSelection({ account: value, project: rememberedProject(owner, value, draft) })
      setDeployment(null)
      setError('')
    },
    setProject(value) { setSelection({ account, project: value }) },
    startConnection() { setConnecting(true); setError('') },
    async checkConnection() {
      try {
        const next = await load()
        if (next.accounts.length) {
          setConnecting(false)
          setError('')
        }
      } catch (cause) {
        setConnecting(false)
        setError(cause.message)
      }
    },
    retryStatus() {
      setError('')
      setDeployment(current => current && { ...current, state: 'publishing', started: Date.now() })
    },
  }
}
