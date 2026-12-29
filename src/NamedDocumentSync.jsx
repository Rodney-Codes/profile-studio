import { useState } from 'react'
import { syncNamedDocument } from './namedDocumentSync'

export default function NamedDocumentSync({
  store,
  document,
  profile,
  sessionActive,
  assertSessionActive,
  onSynced,
  onExpired,
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [syncedState, setSyncedState] = useState({
    revisionId: document.revisionId,
    text: document.syncedProfileText,
  })
  const profileText = JSON.stringify(profile)
  const lastSyncedText = syncedState.revisionId === document.revisionId ? syncedState.text : document.syncedProfileText
  const isSynced = lastSyncedText === profileText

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
    <span className="draft-sync-status" role="status">{message}</span>
  </>
}
