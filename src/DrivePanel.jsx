import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import DraftConflictReview from './DraftConflictReview'
import { historyVersions, resumeSnapshot, saveResumeVersion } from './resumeHistory'
import { draftFingerprint as fingerprint, isDriveDraft as isDraft, saveDraftSyncAnchor as saveAnchor } from './profileDrafts'

function readAnchor(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') }
  catch { return null }
}

function hasSameContents(first, second) {
  return first?.id === second?.id && JSON.stringify(first?.data) === JSON.stringify(second?.data)
}

function isTypingField(element) {
  return element instanceof HTMLElement && (element.isContentEditable ||
    element.matches('textarea:not([readonly]), input:not([readonly]):is([type="text"], [type="email"], [type="url"], [type="tel"], [type="search"], [type="number"], :not([type]))'))
}

export default function DrivePanel({ store, draft, profile, hasSavedDraft, onReplace, onRestore, onExpired, showVersions, normalizeProfile, sessionActive, assertSessionActive, trackWrite }) {
  const dialog = useRef(null)
  const working = useRef(false)
  const [showConflict, setShowConflict] = useState(false)
  const [baseline, setBaseline] = useState(null)
  const [conflict, setConflict] = useState(null)
  const [versions, setVersions] = useState([])
  const [busy, setBusy] = useState(false)
  const [paused, setPaused] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const profileText = JSON.stringify(profile)
  const latestProfileText = useRef(profileText)
  useLayoutEffect(() => { latestProfileText.current = profileText }, [profileText])
  const draftKey = `resume-portfolio-${draft}`
  const account = store?.user.permissionId
  const anchorKey = `folio-sync:${account}:${draft}`
  const conflictKey = anchorKey + ':conflict'

  function report(cause) {
    if (cause.code === 'expired') onExpired(store)
    if (cause.code === 'inactive-session') {
      setError(cause.message)
      return
    }
    setPaused(true)
    setError(cause.message)
  }

  function beginWork() {
    if (working.current) return false
    working.current = true
    setBusy(true)
    setError('')
    return true
  }

  function finishWork() {
    working.current = false
    setBusy(false)
  }

  async function syncDraft(data, expected) {
    let revision = expected
    for (let attempt = 0; attempt < 2; attempt += 1) {
      assertSessionActive()
      try {
        return await store.write(draftKey, data, revision)
      } catch (cause) {
        if (cause.code !== 'conflict') throw cause
        assertSessionActive()
        const remote = await store.read(draftKey)
        if (remote && JSON.stringify(remote.data) === JSON.stringify(data)) return remote
        if (!hasSameContents(remote, revision)) {
          assertSessionActive()
          setConflict(remote ?? { deleted: true })
          setPaused(true)
          return null
        }
        revision = remote
      }
    }
    throw new Error('Drive changed while saving. Use Sync now to retry.')
  }

  async function writeDraft(expected, resolved) {
    const operation = (async () => {
      try {
        assertSessionActive()
        const next = resolved ?? profile
        const record = await syncDraft({ schema: 1, profile: next }, expected)
        if (!record) return
        assertSessionActive()
        const saved = resolved ? onReplace(resolved) : next
        if (!saved) throw new Error('The draft was saved to Drive, but this browser could not save a local copy.')
        const local = JSON.stringify(saved)
        assertSessionActive()
        await saveAnchor(anchorKey, record, local, account)
        setBaseline({ record, local })
        setConflict(null)
        setPaused(false)
        setStatus('Draft synced.')
      } catch (cause) {
        report(cause)
      } finally {
        finishWork()
      }
    })()
    trackWrite?.(operation)
    return operation
  }

  function syncNow() {
    if (!sessionActive) return
    if (conflict) return openConflict()
    if (!baseline || (baseline.record && baseline.local === profileText)) return checkDrive()
    if (beginWork()) return writeDraft(baseline.record)
  }

  const autoSync = useEffectEvent(() => {
    if (sessionActive && !conflict && !paused && baseline && baseline.local !== profileText && beginWork()) {
      void writeDraft(baseline.record)
    }
  })
  useEffect(() => {
    if (!store || !sessionActive || !baseline || busy || paused || conflict || baseline.local === profileText) return
    const timer = setTimeout(() => { void autoSync() }, 1000)
    return () => clearTimeout(timer)
  }, [store, sessionActive, baseline, profileText, busy, paused, conflict])

  async function acceptRemote(remote) {
    assertSessionActive()
    if (!isDraft(remote?.data)) throw new Error('The saved draft is unavailable or uses an unsupported format.')
    const loaded = onReplace(remote.data.profile)
    if (!loaded) throw new Error('The browser could not save the draft.')
    const local = JSON.stringify(loaded)
    assertSessionActive()
    await saveAnchor(anchorKey, remote, local, account)
    setBaseline({ record: remote, local })
    setConflict(null)
    setPaused(false)
    setStatus('Opened the saved draft.')
  }

  async function openStorage(remote, history, active = () => true) {
    const prior = readAnchor(`folio-sync-${draft}`)
    const anchor = readAnchor(anchorKey) ?? (prior?.id === remote?.id ? prior : null)
    setVersions(historyVersions(history))
    if (remote && JSON.stringify(remote.data.profile) !== profileText) {
      const sameFile = anchor?.id === remote.id
      const sameRevision = sameFile && (anchor.version === remote.version ||
        Boolean(anchor.driveHash && anchor.driveHash === await fingerprint(JSON.stringify(remote.data))))
      const matchesAnchor = sameFile && anchor.hash === await fingerprint(profileText)
      if (!active()) return
      if ((!hasSavedDraft || matchesAnchor) && latestProfileText.current === profileText) {
        await acceptRemote(remote)
      } else if (sameRevision && (anchor.driveHash || !hasRememberedConflict())) {
        setBaseline({ record: remote, local: null })
      } else setConflict(remote)
      return
    }
    if (!remote && anchor) {
      setConflict({ deleted: true })
      return
    }
    if (remote) {
      assertSessionActive()
      await saveAnchor(anchorKey, remote, profileText, account)
      if (active()) setStatus('Draft synced.')
    }
    if (active()) setBaseline({ record: remote, local: remote || !hasSavedDraft ? profileText : null })
  }
  const openInitialStorage = useEffectEvent(openStorage)
  const reportStorage = useEffectEvent(report)

  useEffect(() => {
    if (!store) return
    let active = true
    async function loadStorage() {
      try {
        const [remote, history] = await Promise.all([store.read(draftKey), store.read(`resume-history-${draft}`)])
        if (!active) return
        if (remote && !isDraft(remote.data)) throw new Error('The saved draft uses an unsupported format.')
        await openInitialStorage(remote, history, () => active)
      } catch (cause) {
        if (active) reportStorage(cause)
      }
    }
    loadStorage()
    return () => { active = false }
  }, [store, draft, draftKey])

  function hasRememberedConflict() {
    try { return Boolean(sessionStorage.getItem(conflictKey)) }
    catch { return false }
  }

  function openConflict() {
    setShowConflict(true)
    if (!dialog.current.open) dialog.current.showModal()
  }

  useEffect(() => {
    try {
      if (conflict) sessionStorage.setItem(conflictKey, '1')
      else if (baseline && !paused) sessionStorage.removeItem(conflictKey)
    } catch { /* Keep the review in memory if session storage is unavailable. */ }
  }, [baseline, conflict, conflictKey, paused])

  useEffect(() => {
    if (!conflict) return
    if (!isTypingField(document.activeElement)) {
      openConflict()
      return
    }
    function reviewAfterEditing(event) {
      if (isTypingField(event.relatedTarget)) return
      document.removeEventListener('focusout', reviewAfterEditing)
      openConflict()
    }
    document.addEventListener('focusout', reviewAfterEditing)
    return () => document.removeEventListener('focusout', reviewAfterEditing)
  }, [conflict])

  function resolveConflict(merged) {
    if (!sessionActive || !beginWork()) return
    return writeDraft(conflict.deleted ? null : conflict, merged)
  }

  async function checkDrive() {
    if (!sessionActive || !beginWork()) return
    try {
      assertSessionActive()
      const remote = await store.read(draftKey)
      const history = await store.read(`resume-history-${draft}`)
      assertSessionActive()
      if (!baseline) {
        if (remote && !isDraft(remote.data)) throw new Error('The saved draft uses an unsupported format.')
        await openStorage(remote, history)
        setPaused(false)
        return
      }
      setVersions(historyVersions(history))
      if (!remote && baseline?.record) {
        setConflict({ deleted: true })
        return
      }
      if (remote && (remote.id !== baseline?.record?.id || remote.version !== baseline?.record?.version)) {
        if (hasSameContents(remote, baseline.record)) {
          if (baseline.local !== null) {
            assertSessionActive()
            await saveAnchor(anchorKey, remote, baseline.local, account)
          }
          setBaseline({ ...baseline, record: remote })
          setPaused(false)
          setStatus('Checked for changes.')
        } else if (latestProfileText.current === baseline.local) await acceptRemote(remote)
        else setConflict(remote)
        return
      }
      setPaused(false)
      setStatus('Checked for changes.')
    } catch (cause) {
      report(cause)
    } finally {
      finishWork()
    }
  }

  async function saveVersion() {
    if (!store || !sessionActive || !beginWork()) return
    const operation = (async () => {
      try {
        assertSessionActive()
        const snapshot = resumeSnapshot(profile)
        const { createResumePdf } = await import('./createResumePdf')
        const pdf = await createResumePdf(profile)
        assertSessionActive()
        const result = await saveResumeVersion(store, draft, pdf, snapshot, { assertSessionActive })
        setVersions(result.versions)
        setStatus(result.duplicate ? 'This version is already saved.' : 'Resume version saved.')
      } catch (cause) {
        if (cause.code === 'expired') onExpired(store)
        setError(cause.message)
      } finally {
        finishWork()
      }
    })()
    trackWrite?.(operation)
    return operation
  }

  function restore(version) {
    if (!sessionActive) return
    try { assertSessionActive() }
    catch (cause) { setError(cause.message); return }
    if (onRestore(version.snapshot)) {
      setStatus('Resume restored in the editor. Publish when you want it to go live.')
      setError('')
    } else setError('The browser could not save the restored draft.')
  }

  const syncMessage = conflict?.deleted ? 'The Drive draft was removed.'
    : conflict ? 'Review the differences before syncing.'
    : busy ? 'Working...'
      : paused ? 'Sync paused. ' + error
        : !baseline ? 'Checking Drive...'
          : baseline.record && baseline.local === profileText ? 'Synced to Google Drive.'
            : 'Saved on this device.'

  return <>
    <button className="editor-action editor-action-secondary" type="button" onClick={syncNow}
      disabled={!store || busy || (!baseline && !paused && !conflict)}>
      {conflict ? 'Resolve sync conflict' : 'Sync now'}
    </button>
    {showVersions && <button className="editor-action editor-action-secondary" type="button" onClick={() => {
      setShowConflict(false)
      dialog.current.showModal()
    }}>Resume versions</button>}
    <span className="draft-sync-status" role="status">{syncMessage}</span>
    <dialog ref={dialog} className={`publish-dialog storage-dialog${conflict ? ' draft-conflict-dialog' : ''}`} aria-labelledby="storage-heading">
      <h2 id="storage-heading">{showConflict ? 'Sync draft' : 'Resume versions'}</h2>
      {!showConflict && <p>Keep up to five versions of the résumé in this workspace.</p>}
      <div className="publish-actions">
        {store && <button type="button" className="text-button" disabled={busy || Boolean(conflict) || (!baseline && !error)}
          onClick={checkDrive}>Check for changes</button>}
      </div>
      {!store && <p>Sign in to see and save versions.</p>}
      {store && <p>{busy || (!baseline && !conflict && !error) ? 'Working…' : status}</p>}
      {error && <p role="alert">{error}</p>}
      {conflict?.deleted && <div className="publish-actions">
        <p>The synced draft was removed.</p>
        <button className="text-button" type="button" disabled={busy} onClick={() => resolveConflict()}>Restore this device?s draft to Drive</button>
      </div>}
      {conflict && !conflict.deleted && (isDraft(conflict.data)
        ? <DraftConflictReview key={conflict.id + ':' + conflict.version} device={profile}
          drive={normalizeProfile(conflict.data.profile)} busy={busy} onApply={resolveConflict} />
        : <p role="alert">The Drive draft uses an unsupported format.</p>)}
      {!showConflict && store && baseline && !conflict && <>
        <p>Save a PDF and an editable copy of the current résumé.</p>
        <button type="button" className="editor-action" disabled={busy} onClick={saveVersion}>Save Version</button>
        {versions.length > 0 && <ol className="resume-version-list">
          {versions.map(version => <li key={version.id}>
            <time dateTime={version.savedAt}>{new Date(version.savedAt).toLocaleString()}</time>
            <a className="text-button" href={version.pdf} download="resume.pdf">Download PDF</a>
            <button type="button" className="text-button" disabled={busy} onClick={() => restore(version)}>Restore</button>
          </li>)}
        </ol>}
      </>}
      <button type="button" className="text-button" onClick={() => dialog.current.close()}>Close</button>
    </dialog>
  </>
}
