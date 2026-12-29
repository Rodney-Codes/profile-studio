import { useRef, useState } from 'react'
import { syncNamedDocument } from './namedDocumentSync'
import { resumeSnapshot, saveNamedDocumentVersion } from './resumeHistory'

export default function NamedDocumentSync({
  store,
  document,
  profile,
  sessionActive,
  assertSessionActive,
  showVersions,
  onRestore,
  onSynced,
  onExpired,
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [versions, setVersions] = useState([])
  const [loadingVersions, setLoadingVersions] = useState(false)
  const [versionStatus, setVersionStatus] = useState('')
  const [versionError, setVersionError] = useState('')
  const [confirmRestoreId, setConfirmRestoreId] = useState(null)
  const dialog = useRef(null)
  const [syncedState, setSyncedState] = useState({
    revisionId: document.revisionId,
    text: document.syncedProfileText,
  })
  const profileText = JSON.stringify(profile)
  const lastSyncedText = syncedState.revisionId === document.revisionId ? syncedState.text : document.syncedProfileText
  const isSynced = lastSyncedText === profileText

  async function loadVersions() {
    if (!store || !document?.documentId || loadingVersions) return
    setLoadingVersions(true)
    setVersionError('')
    try {
      const loaded = await store.listNamedDocumentVersions(document.documentId)
      setVersions(loaded)
    } catch (cause) {
      if (cause.code === 'expired') onExpired(store)
      else setVersionError(cause.message)
    } finally {
      setLoadingVersions(false)
    }
  }

  async function syncNow() {
    if (!store || !sessionActive || busy || document.syncBlockedReason) return
    setBusy(true)
    setError('')
    try {
      assertSessionActive()
      const snapshot = profile
      const snapshotText = JSON.stringify(snapshot)
      const result = await syncNamedDocument({
        store,
        documentId: document.documentId,
        name: document.name,
        baseRevisionId: document.revisionId,
        profile: snapshot,
        includePortfolio: Boolean(document.hasPortfolio || snapshot.portfolioTemplate),
        assertSessionActive,
      })
      if (result.status !== 'synced') {
        setError(result.reason)
        return
      }
      setSyncedState({ revisionId: result.envelope.revisionId, text: snapshotText })
      onSynced(result.envelope, snapshotText)
    } catch (cause) {
      if (cause.code === 'expired') onExpired(store)
      else setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  async function saveVersion() {
    if (!store || !sessionActive || busy) return
    setBusy(true)
    setVersionError('')
    setVersionStatus('')
    setConfirmRestoreId(null)
    try {
      assertSessionActive()
      const snapshot = resumeSnapshot(profile)
      const { createResumePdf } = await import('./createResumePdf')
      const pdf = await createResumePdf(profile)
      assertSessionActive()
      const result = await saveNamedDocumentVersion(store, document.documentId, pdf, snapshot, { assertSessionActive })
      setVersions(result.versions)
      setVersionStatus(result.duplicate ? 'This version is already saved.' : 'Resume version saved.')
    } catch (cause) {
      if (cause.code === 'expired') onExpired(store)
      else setVersionError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  function applyRestore(version) {
    if (!sessionActive) return
    try { assertSessionActive() }
    catch (cause) { setVersionError(cause.message); return }
    if (onRestore(version.snapshot)) {
      setConfirmRestoreId(null)
      setVersionStatus('Resume restored in the editor. Sync when you want to save it to Google Drive.')
      setVersionError('')
    } else setVersionError('The browser could not save the restored draft.')
  }

  function requestRestore(version) {
    if (!sessionActive) return
    try { assertSessionActive() }
    catch (cause) { setVersionError(cause.message); return }
    if (!isSynced || document.syncBlockedReason) {
      setConfirmRestoreId(version.id)
      return
    }
    applyRestore(version)
  }

  const activeError = document.syncBlockedReason || error
  const message = busy ? 'Syncing…'
    : activeError ? `Sync paused. ${activeError}`
      : isSynced ? 'Synced to Google Drive.'
        : 'Saved on this device.'

  return <>
    <button className="editor-action editor-action-secondary" type="button" onClick={syncNow}
      disabled={!store || !sessionActive || busy || Boolean(document.syncBlockedReason)}>
      Sync now
    </button>
    {showVersions && <button className="editor-action editor-action-secondary" type="button" onClick={() => {
      setConfirmRestoreId(null)
      setVersionError('')
      dialog.current.showModal()
      void loadVersions()
    }}>Resume versions</button>}
    <span className="draft-sync-status" role="status">{message}</span>
    <dialog ref={dialog} className="publish-dialog storage-dialog" aria-labelledby="named-versions-heading">
      <h2 id="named-versions-heading">Resume versions</h2>
      <p>Keep up to five versions of the résumé in this workspace.</p>
      <div className="publish-actions">
        {store && <button type="button" className="text-button" disabled={busy || loadingVersions}
          onClick={loadVersions}>Refresh versions</button>}
      </div>
      {!store && <p>Sign in to see and save versions.</p>}
      {store && (busy || loadingVersions ? <p>Working…</p> : versionStatus && <p>{versionStatus}</p>)}
      {versionError && <p role="alert">{versionError}</p>}
      {store && <>
        <p>Save a PDF and an editable copy of the current résumé.</p>
        <button type="button" className="editor-action" disabled={busy || !sessionActive} onClick={saveVersion}>Save Version</button>
        {versions.length > 0 && <ol className="resume-version-list">
          {versions.map(version => <li key={version.id}>
            <time dateTime={version.savedAt}>{new Date(version.savedAt).toLocaleString()}</time>
            <a className="text-button" href={version.pdf} download="resume.pdf">Download PDF</a>
            {confirmRestoreId === version.id ? <>
              <span>Unsynced local changes will be replaced.</span>
              <button type="button" className="text-button" disabled={busy || !sessionActive} onClick={() => applyRestore(version)}>Confirm restore</button>
              <button type="button" className="text-button" disabled={busy} onClick={() => setConfirmRestoreId(null)}>Cancel</button>
            </> : (
              <button type="button" className="text-button" disabled={busy || !sessionActive} onClick={() => requestRestore(version)}>Restore</button>
            )}
          </li>)}
        </ol>}
      </>}
      <button type="button" className="text-button" onClick={() => { setConfirmRestoreId(null); dialog.current.close() }}>Close</button>
    </dialog>
  </>
}
