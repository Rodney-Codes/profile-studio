const validAccount = /^[\w.-]{1,128}$/

export function accountLockName(account) {
  return `folio-account-session:${account}`
}

export function inactiveSessionError() {
  return Object.assign(new Error('This tab is not the active editing session for this account.'), {
    code: 'inactive-session',
  })
}

export function requireActiveSession(session, expectedAcquisitionId) {
  if (!session || session.status !== 'active' || session.active !== true) {
    throw inactiveSessionError()
  }
  if (expectedAcquisitionId !== undefined && session.acquisitionId !== expectedAcquisitionId) {
    throw inactiveSessionError()
  }
}

/**
 * Account-scoped same-browser session coordinator using Web Locks as authority
 * and BroadcastChannel strictly as an advisory release hint.
 * Serializes overlapping acquisition requests and binds each acquisition to a monotonic ID.
 */
export function createAccountSessionCoordinator({
  locks = globalThis.navigator?.locks ?? null,
  createChannel = name => (typeof globalThis.BroadcastChannel === 'function' ? new BroadcastChannel(name) : null),
} = {}) {
  let current = null
  let nextAcquisitionId = 0
  let requestSequence = 0
  let queue = Promise.resolve()

  function releaseState(state) {
    if (!state || state.released) return
    state.released = true
    state.active = false
    if (state.status === 'active' || state.status === 'pending') state.status = 'released'
    if (current === state) current = null
    try { state.releaseLock?.() }
    catch { /* Lock already released. */ }
    Promise.resolve(state.lockPromise).catch(() => {}).finally(() => {
      try { state.channel?.postMessage({ type: 'released', account: state.account }) }
      catch { /* Advisory notification is best-effort. */ }
      try { state.channel?.close() }
      catch { /* Channel already closed. */ }
    })
  }

  function release(expectedAcquisitionId) {
    requestSequence += 1
    if (!current) return
    if (expectedAcquisitionId !== undefined && current.acquisitionId !== expectedAcquisitionId) return
    releaseState(current)
  }

  async function runAcquire(account, { onExternalRelease } = {}, myRequestId) {
    if (myRequestId !== requestSequence) {
      return { account: account ?? '', status: 'released', active: false, canMutate: false, acquisitionId: 0 }
    }
    releaseState(current)
    if (!validAccount.test(account ?? '')) {
      return { account: '', status: 'inactive', active: false, canMutate: false, acquisitionId: 0 }
    }
    const acquisitionId = ++nextAcquisitionId
    if (!locks || typeof locks.request !== 'function') {
      const unsupported = { account, status: 'unsupported', active: false, canMutate: false, acquisitionId }
      current = unsupported
      return unsupported
    }

    const lockName = accountLockName(account)
    const state = {
      account,
      acquisitionId,
      status: 'pending',
      active: false,
      canMutate: false,
      released: false,
      releaseLock: null,
      lockPromise: null,
      channel: null,
    }
    current = state

    const channel = createChannel(lockName)
    state.channel = channel
    if (channel && typeof onExternalRelease === 'function') {
      channel.onmessage = event => {
        if (current === state && !state.active && !state.released
          && event?.data?.type === 'released' && event.data.account === account) {
          onExternalRelease()
        }
      }
    }

    return new Promise(resolve => {
      let settled = false
      const settle = result => {
        if (settled) return
        settled = true
        resolve(result)
      }

      state.lockPromise = locks.request(lockName, { ifAvailable: true }, async lock => {
        if (current !== state || state.released || myRequestId !== requestSequence) {
          settle({ account, status: 'released', active: false, canMutate: false, acquisitionId })
          return
        }
        if (!lock) {
          state.status = 'blocked'
          state.active = false
          state.canMutate = false
          settle({ account, status: 'blocked', active: false, canMutate: false, acquisitionId })
          return
        }
        state.status = 'active'
        state.active = true
        state.canMutate = true
        await new Promise(resolveLock => {
          state.releaseLock = resolveLock
          settle({ account, status: 'active', active: true, canMutate: true, acquisitionId })
        })
      }).catch(() => {
        if (current === state && !state.released) {
          state.status = 'unsupported'
          state.active = false
          state.canMutate = false
        }
        settle({ account, status: 'unsupported', active: false, canMutate: false, acquisitionId })
      })
    })
  }

  return {
    current() {
      return current
    },
    assertActive(account, expectedAcquisitionId) {
      requireActiveSession(current, expectedAcquisitionId)
      if (account && current.account !== account) throw inactiveSessionError()
    },
    release,
    acquire(account, options) {
      const myRequestId = ++requestSequence
      const next = queue.then(() => runAcquire(account, options, myRequestId))
      queue = next.catch(() => {})
      return next
    },
  }
}
