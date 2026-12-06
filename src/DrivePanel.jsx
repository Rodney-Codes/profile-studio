import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { historyVersions, resumeSnapshot, saveResumeVersion } from './resumeHistory'
import { draftFingerprint as fingerprint, isDriveDraft as isDraft, saveDraftSyncAnchor as saveAnchor } from './profileDrafts'

function readAnchor(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') }
  catch { return null }
}

export default function DrivePanel({ store, draft, profile, hasSavedDraft, onReplace, onRestore, onExpired }) {
  const dialog = useRef(null)
  const [baseline, setBaseline] = useState(null)
  const [conflict, setConflict] = useState(null)
  const [versions, setVersions] = useState([])
  const [busy, setBusy] = useState(false)
  const [paused, setPaused] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const profileText = JSON.stringify(profile)
  const draftKey = `resume-portfolio-${draft}`
  const account = store?.user.permissionId
  const anchorKey = `folio-sync:${account}:${draft}`

  function report(cause) {
    if (cause.code === 'expired') onExpired(store)
    setPaused(true)
    setError(cause.message)
  }

  useEffect(() => {
    if (!store || !baseline || busy || paused || conflict || baseline.local === profileText) return
    const timer = setTimeout(async () => {
      setBusy(true)
      try {
        const remote = await store.write(draftKey, { schema: 1, profile: JSON.parse(profileText) }, baseline.record)
        await saveAnchor(anchorKey, remote, profileText, account)
        setBaseline({ record: remote, local: profileText })
        setStatus('Draft synced.')
        setError('')
      } catch (cause) {
        if (cause.code === 'conflict') {
          try { setConflict(await store.read(draftKey) ?? { deleted: true }) }
          catch (readError) { setError(readError.message) }
        } else {
          if (cause.code === 'expired') onExpired(store)
          setError(cause.message)
        }
        setPaused(true)
      } finally {
        setBusy(false)
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [store, baseline, profileText, draftKey, anchorKey, account, busy, paused, conflict, onExpired])

  async function acceptRemote(remote) {
    if (!isDraft(remote?.data)) throw new Error('The saved draft is unavailable or uses an unsupported format.')
    const loaded = onReplace(remote.data.profile)
    if (!loaded) throw new Error('The browser could not save the draft.')
    const local = JSON.stringify(loaded)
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
      const matchesAnchor = anchor?.id === remote.id && anchor.hash === await fingerprint(profileText)
      if (!active()) return
      if (!hasSavedDraft || matchesAnchor) {
        await acceptRemote(remote)
      } else if (anchor?.id === remote.id && anchor.version === remote.version) {
        setBaseline({ record: remote, local: null })
      } else setConflict(remote)
      return
    }
    if (!remote && anchor) {
      setConflict({ deleted: true })
      return
    }
    if (remote) {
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

  async function keepDevice() {
    setBusy(true)
    setError('')
    try {
      const record = await store.write(draftKey, { schema: 1, profile }, conflict.deleted ? null : conflict)
      await saveAnchor(anchorKey, record, profileText, account)
      setBaseline({ record, local: profileText })
      setPaused(false)
      setConflict(null)
      setStatus('This device’s draft is now synced.')
    } catch (cause) {
      report(cause)
      if (cause.code === 'conflict') {
        try { setConflict(await store.read(draftKey) ?? { deleted: true }) }
        catch (readError) { setError(readError.message) }
      }
    } finally {
      setBusy(false)
    }
  }

  async function checkDrive() {
    setBusy(true)
    setError('')
    try {
      const remote = await store.read(draftKey)
      const history = await store.read(`resume-history-${draft}`)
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
        if (profileText === baseline?.local) await acceptRemote(remote)
        else setConflict(remote)
        return
      }
      setPaused(false)
      setStatus('Checked for changes.')
    } catch (cause) {
      report(cause)
    } finally {
      setBusy(false)
    }
  }

  async function saveVersion() {
    if (!store || busy) return
    setBusy(true)
    setError('')
    try {
      const snapshot = resumeSnapshot(profile)
      const { createResumePdf } = await import('./createResumePdf')
      const pdf = await createResumePdf(profile)
      const result = await saveResumeVersion(store, draft, pdf, snapshot)
      setVersions(result.versions)
      setStatus(result.duplicate ? 'This version is already saved.' : 'Resume version saved.')
    } catch (cause) {
      if (cause.code === 'expired') onExpired(store)
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  function restore(version) {
    if (onRestore(version.snapshot)) {
      setStatus('Resume restored in the editor. Publish when you want it to go live.')
      setError('')
    } else setError('The browser could not save the restored draft.')
  }

  return <>
    <button className="text-button" type="button" onClick={() => dialog.current.showModal()}>Resume versions</button>
    <dialog ref={dialog} className="publish-dialog storage-dialog" aria-labelledby="storage-heading">
      <h2 id="storage-heading">Resume versions</h2>
      <p>Keep up to five versions of the résumé in this workspace.</p>
      <div className="publish-actions">
        {store && <button type="button" className="text-button" disabled={busy || Boolean(conflict) || (!baseline && !error)}
          onClick={checkDrive}>Check for changes</button>}
      </div>
      {!store && <p>Sign in to see and save versions.</p>}
      {store && <p>{busy || (!baseline && !conflict && !error) ? 'Working…' : status}</p>}
      {error && <p role="alert">{error}</p>}
      {conflict && <div className="publish-actions">
        <p>{conflict.deleted ? 'The synced draft was removed.' : 'Both copies have changes. Choose the draft to continue editing.'}</p>
        {!conflict.deleted && <button type="button" className="text-button" disabled={busy} onClick={async () => {
          try { await acceptRemote(conflict); setError('') } catch (cause) { report(cause) }
        }}>Use synced draft</button>}
        <button type="button" className="text-button" disabled={busy} onClick={keepDevice}>Sync this device’s draft</button>
      </div>}
      {store && baseline && !conflict && <>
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
