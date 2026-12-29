import { useState } from 'react'
import { useCallback, useEffect, useEffectEvent, useRef } from 'react'
import './App.css'
import { draftStorageKey, hasLocalDraft, isDriveDraft, loadDraft, preparePortfolio, saveDraftSyncAnchor, selectDriveDraft } from './profileDrafts'
import { resumeSnapshot } from './resumeHistory'
import PortfolioFrame from './PortfolioFrame'
import PublishPortfolio from './PublishPortfolio'
import DrivePanel from './DrivePanel'
import NamedDocumentSync from './NamedDocumentSync.jsx'
import NamedDocuments from './NamedDocuments'
import { checkLocalNamedDraftState, revisionEnvelopeToProfile } from './namedDocumentSync'
import DataPortfolioEditor from './DataPortfolioEditor'
import ResumeEditor from './ResumeEditor'
import ResumeImport from './ResumeImport.jsx'
import ResumeFormatting, { LocalTextFormatting } from './ResumeFormatting.jsx'
import ResumeFrame from './ResumeFrame'
import { resumeDesigns } from './resumeDesigns'
import { linkedinProfileUrl } from './resumeContact'
import { loadProfile, portfolioData } from './templates'
import { numberTemplates } from './numberTemplates'
import { clearDriveSession, connectDrive, googleClientId, hasDriveSession, loadGoogleIdentity, restoreDriveSession } from './driveStorage'
import { createAccountSessionCoordinator } from './accountSession'
import { useDrivePortrait } from './drivePortrait'
import DownloadResume from './DownloadResume'
import { editorDocumentChannel } from './editorDocumentChannel'
import { editorPaths, helpPath, portfolioPreviewPath, privacyPolicyPath } from './studioPaths.js'

const portfolioTemplates = numberTemplates({
  data: { Editor: DataPortfolioEditor, previewUrl: portfolioPreviewPath, getPreviewData: portfolioData },
}, 'Professional Portfolio Template')

async function readDriveDrafts(store) {
  const [existing, blank] = await Promise.all(['existing', 'blank'].map(key => store.read(`resume-portfolio-${key}`)))
  return { existing, blank }
}

function editorView() {
  const pathname = location.pathname.replace(/\/$/, '')
  if (pathname === editorPaths.portfolio) return 'portfolio'
  if ((!pathname || pathname === '/index.html') && new URLSearchParams(location.search).get('view') === 'portfolio') {
    return 'portfolio'
  }
  return 'resume'
}

function App() {
  const [draft, setDraft] = useState('blank')
  const [activeDocument, setActiveDocument] = useState(null)
  const [profile, setProfile] = useState(() => loadDraft('blank'))
  const [resumePreview, setResumePreview] = useState(null)
  const currentResumePdf = resumePreview?.profile === profile ? resumePreview.pdf : null
  const [view, setView] = useState(editorView)
  const [saveError, setSaveError] = useState(false)
  const [previewSelection, setPreviewSelection] = useState(null)
  const [editorSelection, setEditorSelection] = useState(null)
  const [drive, setDrive] = useState(null)
  const activeDrive = useRef(null)
  const sessionCoordinator = useRef(null)
  const activeAcquisitionId = useRef(0)
  const workspaceEpoch = useRef(0)
  const inFlightWrites = useRef(new Set())
  const externalReleaseRef = useRef(null)
  const [sessionStatus, setSessionStatus] = useState('inactive')
  const [checkingSession, setCheckingSession] = useState(false)
  const [googleReady, setGoogleReady] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [restoringGoogle, setRestoringGoogle] = useState(hasDriveSession)
  const [draftChoice, setDraftChoice] = useState(null)
  const [draftChoiceError, setDraftChoiceError] = useState('')
  const draftChoiceDialog = useRef(null)
  const [googleError, setGoogleError] = useState('')
  const [documentId, setDocumentId] = useState(() => crypto.randomUUID())
  const documents = useRef(null)
  const activeDraftKey = activeDocument ? `doc:${activeDocument.documentId}` : draft
  const account = drive?.user.permissionId
  const hasLinkedIn = Boolean(linkedinProfileUrl(profile.linkedin))
  const portfolioTemplate = Object.hasOwn(portfolioTemplates, profile.portfolioTemplate) ? profile.portfolioTemplate : 'data'
  const { label: templateLabel, Editor: PortfolioEditor, previewUrl, getPreviewData } = portfolioTemplates[portfolioTemplate]
  const documentHash = `#editor=${documentId}`
  const portfolioProfile = preparePortfolio(profile)
  const sessionActive = Boolean(drive) && sessionStatus === 'active'
  const assertSessionActive = useCallback(() => {
    const owner = activeDrive.current?.user.permissionId
    if (!owner || !activeAcquisitionId.current) {
      sessionCoordinator.current?.assertActive('__none__', -1)
      return
    }
    sessionCoordinator.current?.assertActive(owner, activeAcquisitionId.current)
  }, [])
  const trackWrite = useCallback(promise => {
    const tracked = Promise.resolve(promise).finally(() => {
      inFlightWrites.current.delete(tracked)
    })
    inFlightWrites.current.add(tracked)
  }, [])
  const lockWorkspace = useCallback((outgoingOwner = '') => {
    workspaceEpoch.current += 1
    activeAcquisitionId.current = 0
    sessionCoordinator.current?.release()
    setSessionStatus('inactive')
    clearDriveSession()
    if (outgoingOwner) {
      const headers = { 'X-Folio-Owner': outgoingOwner }
      void fetch('/api/github/disconnect', { method: 'POST', headers, keepalive: true }).catch(() => {})
      void fetch('/api/cloudflare/disconnect', { method: 'POST', headers, keepalive: true }).catch(() => {})
    }
    setDrive(null)
    setDraft('blank')
    setActiveDocument(null)
    setProfile(loadDraft('blank'))
    setSaveError(false)
    setDocumentId(crypto.randomUUID())
    setEditorSelection(null)
    setPreviewSelection(null)
  }, [])
  const onDriveExpired = useCallback(store => {
    if (activeDrive.current !== store) return
    const outgoingOwner = store.user?.permissionId ?? ''
    store.close()
    activeDrive.current = null
    lockWorkspace(outgoingOwner)
    setGoogleError('Your session expired. Sign in again to resume syncing.')
  }, [lockWorkspace])
  const portraitScope = activeDocument ? `doc-${activeDocument.documentId}` : draft
  const portrait = useDrivePortrait(drive, portraitScope, profile.portfolioHero.photo, onDriveExpired, (store, savedDraft, references) => {
    const currentScope = activeDocument ? `doc-${activeDocument.documentId}` : draft
    const hero = profile.portfolioHero
    if (activeDrive.current !== store || currentScope !== savedDraft || hero.photo.source !== 'drive' || hero.photo.upload || hero.photo.driveCutout) return false
    return saveProfile({ ...profile, portfolioHero: { ...hero, photo: { ...hero.photo, ...references } } })
  }, sessionActive, assertSessionActive)

  useEffect(() => {
    const restoreView = () => setView(editorView())
    window.addEventListener('popstate', restoreView)
    return () => window.removeEventListener('popstate', restoreView)
  }, [])

  useEffect(() => {
    const url = new URL(location.href)
    if (!drive && url.pathname === '/' && !url.searchParams.has('view')) return
    const pathname = editorPaths[view]
    if (url.pathname === pathname && !url.searchParams.has('view')) return
    url.pathname = pathname
    url.searchParams.delete('view')
    history.replaceState(null, '', url)
  }, [drive, view])

  useEffect(() => {
    if (!googleClientId) return
    loadGoogleIdentity().then(() => setGoogleReady(true), error => setGoogleError(error.message))
  }, [])

  useEffect(() => {
    if (!drive || !Number.isFinite(drive.expiresAt)) return
    const timer = window.setTimeout(() => onDriveExpired(drive), Math.max(0, drive.expiresAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [drive, onDriveExpired])

  const sendDocuments = useEffectEvent(() => {
    documents.current?.postMessage({ profile: portfolioProfile, uploadedPortrait: portrait?.url })
  })
  useEffect(() => {
    if (!drive || !sessionActive) return
    const channel = editorDocumentChannel(documentId)
    documents.current = channel
    channel.addEventListener('message', event => { if (event.data === 'request') sendDocuments() })
    return () => {
      channel.postMessage(null)
      channel.close()
      documents.current = null
    }
  }, [documentId, drive, sessionActive])
  useEffect(() => { if (drive && sessionActive) sendDocuments() }, [documentId, drive, sessionActive, portfolioProfile, portrait])

  useEffect(() => {
    const dialog = draftChoiceDialog.current
    if (draftChoice && !dialog.open) dialog.showModal()
    if (!draftChoice && dialog.open) dialog.close()
  }, [draftChoice])

  const openDriveWorkspace = useCallback((store, next, nextProfile, acquisitionId) => {
    setActiveDocument(null)
    setProfile(nextProfile)
    setDraft(next)
    setDocumentId(crypto.randomUUID())
    setEditorSelection(null)
    setPreviewSelection(null)
    activeDrive.current = store
    activeAcquisitionId.current = acquisitionId
    store.rememberSession()
    setSessionStatus('active')
    setDrive(store)
  }, [])

  const activateStore = useCallback(async (store, { allowGuestChoice = false } = {}) => {
    const myEpoch = ++workspaceEpoch.current
    const owner = store.user.permissionId
    sessionCoordinator.current ??= createAccountSessionCoordinator()
    const result = await sessionCoordinator.current.acquire(owner, {
      onExternalRelease: () => {
        if (activeDrive.current === store) void externalReleaseRef.current?.(store)
      },
    })
    if (workspaceEpoch.current !== myEpoch || (activeDrive.current && activeDrive.current !== store)) {
      sessionCoordinator.current.release(result.acquisitionId)
      return { status: 'stale' }
    }
    if (result.status !== 'active') {
      activeDrive.current = store
      activeAcquisitionId.current = 0
      store.rememberSession()
      setSessionStatus(result.status)
      setDrive(store)
      return { status: result.status }
    }
    let records
    try {
      records = await readDriveDrafts(store)
    } catch (error) {
      sessionCoordinator.current.release(result.acquisitionId)
      throw error
    }
    if (workspaceEpoch.current !== myEpoch || (activeDrive.current && activeDrive.current !== store)) {
      sessionCoordinator.current.release(result.acquisitionId)
      return { status: 'stale' }
    }
    const hasGuestDraft = allowGuestChoice && hasLocalDraft('blank')
    if (hasGuestDraft && (records.existing || records.blank)) {
      const next = selectDriveDraft(owner, records, false)
      if (!isDriveDraft(records[next].data)) {
        sessionCoordinator.current.release(result.acquisitionId)
        throw new Error('The saved draft uses an unsupported format.')
      }
      activeAcquisitionId.current = result.acquisitionId
      setDraftChoiceError('')
      setDraftChoice({ store, draft: next, record: records[next], acquisitionId: result.acquisitionId })
      return { status: 'choice' }
    }
    const next = selectDriveDraft(owner, records)
    let nextProfile = loadDraft(next, owner, records[next])
    if (allowGuestChoice && !records[next] && !hasLocalDraft(next, owner) && hasGuestDraft) {
      nextProfile = loadDraft('blank')
      localStorage.setItem(draftStorageKey(next, owner), JSON.stringify(nextProfile))
    }
    openDriveWorkspace(store, next, nextProfile, result.acquisitionId)
    return { status: 'active' }
  }, [openDriveWorkspace])
  useEffect(() => { externalReleaseRef.current = activateStore }, [activateStore])

  useEffect(() => {
    const releaseOnHide = () => {
      workspaceEpoch.current += 1
      activeAcquisitionId.current = 0
      sessionCoordinator.current?.release()
      setSessionStatus('inactive')
    }
    const restoreOnShow = () => {
      if (activeDrive.current && sessionCoordinator.current?.current()?.status !== 'active') {
        void externalReleaseRef.current?.(activeDrive.current)
      }
    }
    window.addEventListener('pagehide', releaseOnHide)
    window.addEventListener('pageshow', restoreOnShow)
    return () => {
      window.removeEventListener('pagehide', releaseOnHide)
      window.removeEventListener('pageshow', restoreOnShow)
      sessionCoordinator.current?.release()
    }
  }, [])

  useEffect(() => {
    let active = true
    let store
    async function reopenWorkspace() {
      try {
        store = await restoreDriveSession()
        if (!active) { store?.close(); return }
        if (!store) return
        await activateStore(store)
      } catch (error) {
        store?.close()
        sessionCoordinator.current?.release()
        if (!active) return
        if (error.code === 'expired') clearDriveSession()
        setGoogleError(error.message)
      } finally {
        if (active) setRestoringGoogle(false)
      }
    }
    reopenWorkspace()
    return () => {
      active = false
      if (store && activeDrive.current !== store) store.close()
    }
  }, [activateStore])

  async function signIn() {
    setSigningIn(true)
    setGoogleError('')
    let store
    try {
      store = await connectDrive()
      await activateStore(store, { allowGuestChoice: true })
    } catch (error) {
      store?.close()
      sessionCoordinator.current?.release()
      setGoogleError(error.message)
    } finally {
      setSigningIn(false)
    }
  }

  async function recheckSession() {
    const store = activeDrive.current
    if (!store || checkingSession) return
    setCheckingSession(true)
    setGoogleError('')
    try {
      await activateStore(store)
    } catch (error) {
      if (error.code === 'expired') onDriveExpired(store)
      else setGoogleError(error.message)
    } finally {
      setCheckingSession(false)
    }
  }

  async function resolveDraftChoice(replaceDrive) {
    const { store, draft: next, record, acquisitionId } = draftChoice
    const owner = store.user.permissionId
    const key = `resume-portfolio-${next}`
    setSigningIn(true)
    setDraftChoiceError('')
    try {
      sessionCoordinator.current?.assertActive(owner, acquisitionId)
      let current = record
      if (!replaceDrive) {
        current = await store.read(key)
        sessionCoordinator.current?.assertActive(owner, acquisitionId)
        if (!current) {
          setDraftChoice({ store, draft: next, record: null, acquisitionId })
          setDraftChoiceError('The saved draft was removed. You can save your current draft instead.')
          return
        }
        if (!isDriveDraft(current.data)) throw new Error('The saved draft uses an unsupported format.')
      }
      const selected = loadProfile({ ...(replaceDrive ? profile : current.data.profile), blankDraft: next === 'blank' })
      const serialized = JSON.stringify(selected)
      sessionCoordinator.current?.assertActive(owner, acquisitionId)
      if (replaceDrive) current = await store.write(key, { schema: 1, profile: selected }, current)
      sessionCoordinator.current?.assertActive(owner, acquisitionId)

      localStorage.setItem(draftStorageKey(next, owner), serialized)
      localStorage.setItem(`folio-active-draft:${owner}`, next)
      await saveDraftSyncAnchor(`folio-sync:${owner}:${next}`, current, serialized, owner)
      localStorage.removeItem(draftStorageKey('blank'))
      openDriveWorkspace(store, next, selected, acquisitionId)
      setDraftChoice(null)
    } catch (error) {
      if (error.code === 'expired') {
        store.close()
        setDraftChoice(null)
        setGoogleError(error.message)
      } else if (error.code === 'conflict') {
        try {
          const latest = await store.read(key)
          setDraftChoice({ store, draft: next, record: latest })
          setDraftChoiceError('The saved draft changed while this prompt was open. Choose again to confirm.')
        } catch (readError) {
          setDraftChoiceError(readError.message)
        }
      } else setDraftChoiceError(error.message)
    } finally {
      setSigningIn(false)
    }
  }

  async function signOut() {
    const store = activeDrive.current
    const outgoingOwner = store?.user?.permissionId ?? ''
    const pending = [...inFlightWrites.current]
    activeDrive.current = null
    workspaceEpoch.current += 1
    activeAcquisitionId.current = 0
    setSessionStatus('inactive')
    setDrive(null)
    setDraft('blank')
    setActiveDocument(null)
    setProfile(loadDraft('blank'))
    setSaveError(false)
    setDocumentId(crypto.randomUUID())
    setEditorSelection(null)
    setPreviewSelection(null)
    setGoogleError('')
    clearDriveSession()
    if (outgoingOwner) {
      const headers = { 'X-Folio-Owner': outgoingOwner }
      void fetch('/api/github/disconnect', { method: 'POST', headers, keepalive: true }).catch(() => {})
      void fetch('/api/cloudflare/disconnect', { method: 'POST', headers, keepalive: true }).catch(() => {})
    }
    if (pending.length) await Promise.allSettled(pending)
    store?.close()
    sessionCoordinator.current?.release()
  }

  function update(key, value) {
    const next = { ...profile, [key]: value }
    if (view === 'portfolio' && key !== 'resumeCompilation') next.resumeCompilation = portfolioProfile.resumeCompilation
    if (activeDocument && (key.startsWith('portfolio') || key === 'resumeConnections')) {
      next.portfolioTemplate = next.portfolioTemplate || 'data'
      if (!activeDocument.hasPortfolio) setActiveDocument(current => current ? { ...current, hasPortfolio: true } : current)
    }
    return saveProfile(next)
  }

  function saveProfile(next) {
    if (activeDrive.current) {
      try { assertSessionActive() }
      catch { return false }
    }
    try {
      localStorage.setItem(draftStorageKey(activeDraftKey, account), JSON.stringify(next))
    } catch {
      setSaveError(true)
      return false
    }
    setProfile(next)
    setSaveError(false)
    return true
  }

  function openNamedDocument(envelope) {
    if (!activeDrive.current || !account) return
    assertSessionActive()
    const docKey = `doc:${envelope.documentId}`
    const anchorKey = `folio-sync:${account}:${docKey}`
    const remoteProfile = revisionEnvelopeToProfile(envelope)
    const remoteText = JSON.stringify(remoteProfile)
    let nextProfile = remoteProfile
    let syncedProfileText = remoteText
    let syncBlockedReason = ''
    try {
      const localRaw = localStorage.getItem(draftStorageKey(docKey, account))
      let anchor = null
      let anchorCorrupted = false
      const anchorRaw = localStorage.getItem(anchorKey)
      if (anchorRaw !== null) {
        try {
          anchor = JSON.parse(anchorRaw)
          if (!anchor || typeof anchor.revisionId !== 'string' || typeof anchor.hash !== 'string') anchorCorrupted = true
        } catch {
          anchorCorrupted = true
        }
      }
      if (localRaw === null) {
        localStorage.setItem(draftStorageKey(docKey, account), remoteText)
        localStorage.setItem(anchorKey, JSON.stringify({
          revisionId: envelope.revisionId,
          revisionHash: envelope.revisionHash,
          hash: remoteText,
          syncedText: remoteText,
        }))
      } else {
        let localParsed
        let localCorrupted = false
        try { localParsed = JSON.parse(localRaw) }
        catch { localCorrupted = true }
        if (localCorrupted) {
          syncBlockedReason = 'Local draft data could not be read. Syncing is paused to preserve recovery data.'
        } else if (localRaw === remoteText) {
          localStorage.setItem(anchorKey, JSON.stringify({
            revisionId: envelope.revisionId,
            revisionHash: envelope.revisionHash,
            hash: remoteText,
            syncedText: remoteText,
          }))
        } else if (!anchorCorrupted && anchor?.revisionId === envelope.revisionId) {
          nextProfile = loadProfile({ ...localParsed, blankDraft: false })
          syncedProfileText = anchor.syncedText ?? remoteText
        } else {
          // Remote revision advanced or local anchor is missing/corrupted: preserve local draft and block sync!
          nextProfile = loadProfile({ ...localParsed, blankDraft: false })
          syncBlockedReason = !anchorCorrupted && anchor?.revisionId && anchor.revisionId !== envelope.revisionId
            ? 'Drive has a newer revision while this device has unsynced edits. Syncing is paused to protect your local draft.'
            : 'Local sync state could not be verified. Syncing is paused to protect your local draft.'
        }
      }
    } catch {
      syncBlockedReason = 'Local storage is unavailable. Syncing is paused to protect your draft.'
    }
    setActiveDocument({
      documentId: envelope.documentId,
      name: envelope.name,
      revisionId: envelope.revisionId,
      revisionHash: envelope.revisionHash,
      hasPortfolio: envelope.portfolio !== null,
      syncedProfileText,
      syncBlockedReason,
    })
    setProfile(nextProfile)
    setDocumentId(crypto.randomUUID())
    setEditorSelection(null)
    setPreviewSelection(null)
  }

  function handleNamedDocumentSynced(envelope, syncedText) {
    const docKey = `doc:${envelope.documentId}`
    const anchorKey = `folio-sync:${account}:${docKey}`
    try {
      const localRaw = localStorage.getItem(draftStorageKey(docKey, account))
      if (localRaw !== null && syncedText !== undefined) {
        localStorage.setItem(anchorKey, JSON.stringify({
          revisionId: envelope.revisionId,
          revisionHash: envelope.revisionHash,
          hash: syncedText,
          syncedText,
        }))
      } else if (localRaw !== null) {
        const anchor = JSON.parse(localStorage.getItem(anchorKey) || 'null')
        if (anchor && localRaw === anchor.hash) {
          localStorage.setItem(anchorKey, JSON.stringify({
            ...anchor,
            revisionId: envelope.revisionId,
            revisionHash: envelope.revisionHash,
          }))
        }
      }
    } catch { /* Non-fatal if anchor update fails. */ }
    if (!activeDocument || activeDocument.documentId !== envelope.documentId) return
    setActiveDocument(current => current && current.documentId === envelope.documentId
      ? { ...current, name: envelope.name, revisionId: envelope.revisionId, revisionHash: envelope.revisionHash, syncedProfileText: syncedText ?? current.syncedProfileText }
      : current)
  }

  function handleNamedDocumentDeleted(deletedId) {
    if (activeDocument?.documentId !== deletedId) return
    setActiveDocument(null)
    setProfile(loadDraft(draft, account))
    setDocumentId(crypto.randomUUID())
    setEditorSelection(null)
    setPreviewSelection(null)
  }

  function readSlotProfileForImport(slot) {
    if (!account) return null
    try {
      const saved = JSON.parse(localStorage.getItem(draftStorageKey(slot, account)) || 'null')
      return saved ? loadProfile({ ...saved, blankDraft: false }) : null
    } catch {
      return null
    }
  }

  function changeDraft(next) {
    if (activeDrive.current) {
      try { assertSessionActive() }
      catch { return }
    }
    try {
      localStorage.setItem(`folio-active-draft:${account}`, next)
    } catch {
      setSaveError(true)
      return
    }
    setActiveDocument(null)
    setDraft(next)
    setProfile(loadDraft(next, account))
    setDocumentId(crypto.randomUUID())
    setSaveError(false)
    setPreviewSelection(null)
    setEditorSelection(null)
  }

  function rememberPortfolioSources() {
    if (portfolioProfile !== profile && hasLocalDraft(draft, account)) {
      update('resumeCompilation', portfolioProfile.resumeCompilation)
    }
  }

  function switchView(event, next) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (next === view) return
    if (next === 'portfolio') rememberPortfolioSources()
    history.pushState(null, '', editorPaths[next])
    setView(next)
  }

  function applyResumeImport({ blocks, details, ...contacts }) {
    const next = { ...profile, ...contacts }
    if (details.length) next.details = [...profile.details, ...details]
    if (blocks.length) {
      next.blocks = blocks
      next.resumeCompilation = null
    }
    return saveProfile(preparePortfolio(next))
  }

  function updateDetail(id, key, value) {
    update('details', profile.details.map(item => item.id === id ? { ...item, [key]: value } : item))
  }

  return <div className="studio-shell">
    <header className="studio-ribbon">
      <div className="studio-brand"><span aria-hidden="true">p.</span> Folio Studio</div>
      {drive && sessionActive && <nav className="view-switch" aria-label="Workspace">
        <a href={editorPaths.resume} aria-current={view === 'resume' ? 'page' : undefined}
          onClick={event => switchView(event, 'resume')}>Resume</a>
        <a href={editorPaths.portfolio} aria-current={view === 'portfolio' ? 'page' : undefined}
          onClick={event => switchView(event, 'portfolio')}>Portfolio</a>
      </nav>}
      <div className="studio-account">
        <a className="editor-action editor-action-secondary" href={helpPath} target="_blank" rel="noopener"
          aria-label="Help (opens in a new tab)" title="Learn how the resume and portfolio tools work">Help <span aria-hidden="true">↗</span></a>
        {drive && <div className="google-session">
          <span>{drive.user.displayName || drive.user.emailAddress || 'Signed in'}</span>
          <button type="button" className="text-button" onClick={signOut}>Sign out</button>
        </div>}
      </div>
    </header>
    <dialog ref={draftChoiceDialog} className="publish-dialog" aria-labelledby="draft-choice-heading"
      aria-describedby="draft-choice-description" onCancel={event => event.preventDefault()}>
      <h2 id="draft-choice-heading">Your account already has a saved draft</h2>
      <p id="draft-choice-description">Choose which copy to keep. Replacing the saved draft overwrites it with your current edits. Replacing the editor draft discards your current edits and opens the saved copy.</p>
      {draftChoiceError && <p role="alert">{draftChoiceError}</p>}
      <div className="publish-actions">
        <button className="editor-action" type="button" disabled={signingIn || !draftChoice?.record}
          onClick={() => resolveDraftChoice(false)}>Replace editor draft with saved copy</button>
        <button className="text-button" type="button" disabled={signingIn}
          onClick={() => resolveDraftChoice(true)}>Replace saved draft with current edits</button>
      </div>
    </dialog>
    {!drive && <main className="sign-in-page">
      <section className="sign-in-card" aria-labelledby="sign-in-heading">
        <h1 id="sign-in-heading">Sign in to Folio Studio</h1>
        <p>Build a resume and portfolio from one profile. Sign in with Google to save your work to your Drive and open it on another device.</p>
        <button type="button" className="editor-action" onClick={signIn}
          disabled={!googleReady || signingIn || restoringGoogle || Boolean(draftChoice)}>Continue with Google</button>
        {(restoringGoogle || signingIn || (googleClientId && !googleReady && !googleError)) &&
          <p role="status">{restoringGoogle ? 'Restoring session…' : signingIn ? 'Signing in…' : 'Loading sign-in…'}</p>}
        {!googleClientId && <p role="status">Google sign-in is unavailable on this deployment.</p>}
        {googleError && <p className="sign-in-error" role="alert">{googleError}</p>}
        <p><a href={privacyPolicyPath}>Privacy policy</a></p>
      </section>
    </main>}
    {drive && !sessionActive && <main className="sign-in-page">
      <section className="sign-in-card" aria-labelledby="session-blocked-heading">
        <h1 id="session-blocked-heading">
          {sessionStatus === 'unsupported' ? 'Single-session coordination unavailable' : 'Another tab is already editing'}
        </h1>
        <p role="alert">
          {sessionStatus === 'unsupported'
            ? 'This browser does not support single-session coordination for this account. Editing and syncing are paused.'
            : 'Another tab in this browser is already editing with this Google account. Close the other tab, then check again to edit here.'}
        </p>
        {googleError && <p className="sign-in-error" role="alert">{googleError}</p>}
        <div className="publish-actions">
          {sessionStatus === 'blocked' && <button type="button" className="editor-action" disabled={checkingSession} onClick={recheckSession}>
            {checkingSession ? 'Checking session…' : 'Check session'}
          </button>}
        </div>
      </section>
    </main>}
    {drive && sessionActive && <>
    <main className="workspace">
      <aside className="editor-panel" id="editor-panel" aria-labelledby="editor-heading">
        <div className="panel-heading"><h1 id="editor-heading">{view === 'resume' ? 'Resume editor' : 'Portfolio editor'}{activeDocument ? ` — ${activeDocument.name}` : ''}</h1></div>

        <div className="draft-actions">
          <NamedDocuments key={account} store={drive} onExpired={onDriveExpired}
            onOpenDocument={openNamedDocument}
            onDocumentRenamed={envelope => handleNamedDocumentSynced(envelope, activeDocument?.documentId === envelope.documentId ? JSON.stringify(profile) : undefined)}
            onDocumentDeleted={handleNamedDocumentDeleted}
            activeDocument={activeDocument}
            activeUnsynced={Boolean(activeDocument && JSON.stringify(profile) !== activeDocument.syncedProfileText)}
            checkLocalDraftState={(docId, remoteRevId) => checkLocalNamedDraftState(docId, account, remoteRevId)}
            readSlotProfile={readSlotProfileForImport}
            sessionActive={sessionActive} assertSessionActive={assertSessionActive} />
          {activeDocument ? (
            <NamedDocumentSync key={`${activeDocument.documentId}:${account}`} store={drive} document={activeDocument}
              profile={profile} sessionActive={sessionActive} assertSessionActive={assertSessionActive}
              showVersions={view === 'resume'}
              onRestore={snapshot => saveProfile(loadProfile({ ...profile, ...resumeSnapshot(snapshot) }))}
              onSynced={handleNamedDocumentSynced} onExpired={onDriveExpired} />
          ) : (
            <DrivePanel showVersions={view === 'resume'} key={`${draft}:${account}`} store={drive} draft={draft} profile={profile}
              sessionActive={sessionActive} assertSessionActive={assertSessionActive} trackWrite={trackWrite}
              onExpired={onDriveExpired}
              hasSavedDraft={hasLocalDraft(draft, account)}
              normalizeProfile={saved => loadProfile({ ...saved, blankDraft: draft === 'blank' })}
              onReplace={saved => {
                const next = loadProfile({ ...saved, blankDraft: draft === 'blank' })
                return saveProfile(next) && next
              }}
              onRestore={snapshot => saveProfile(loadProfile({ ...profile, ...resumeSnapshot(snapshot) }))} />
          )}
          {view === 'resume' && <DownloadResume name={profile.name} pdf={currentResumePdf} />}
        </div>

        <div hidden={view !== 'resume'}>
          <div className="draft-actions">
            <select aria-label="Resume draft" value={activeDocument ? '' : draft} onChange={event => changeDraft(event.target.value)}>
              {activeDocument && <option value="" disabled>{activeDocument.name}</option>}
              <option value="existing">Existing draft</option>
              <option value="blank">Start from scratch</option>
            </select>
            {view === 'resume' && <ResumeImport key={activeDraftKey}
              hasResume={[profile.name, profile.email, profile.phone, profile.linkedin].some(value => value.trim()) ||
                profile.details.length > 0 || profile.blocks.some(block => block.heading.trim() ||
                  block.body.trim() || block.url?.trim() || block.fields.some(field => field.value.trim()))}
              onApply={applyResumeImport} />}
          </div>
          <details className="resume-design-picker">
            <summary>Resume templates <small>{resumeDesigns[profile.resumeDesign].label}</small></summary>
            <fieldset className="resume-design-options" aria-label="Resume templates">
              {Object.entries(resumeDesigns).map(([id, design]) => <label className="resume-design-option" key={id}>
                <input type="radio" name="resume-design" value={id} checked={profile.resumeDesign === id}
                  onChange={() => update('resumeDesign', id)} />
                <span className={`resume-design-sample sample-${id}`} aria-hidden="true"><i /><i /><i /></span>
                <span><strong>{design.label}</strong><small>{design.description}</small></span>
              </label>)}
            </fieldset>
          </details>
          <ResumeFormatting value={profile.formatting} onChange={value => update('formatting', value)} />
          <div className="field-grid">
            <label className="field full"><span>Full name</span><input value={profile.name} onChange={event => update('name', event.target.value)} /></label>
            <label className="field"><span>Email</span><input type="email" value={profile.email} onChange={event => update('email', event.target.value)} /></label>
            <label className="field"><span>Phone</span><input type="tel" value={profile.phone} onChange={event => update('phone', event.target.value)} /></label>
            <label className="field full">
              <span>LinkedIn profile <small>Required</small></span>
              <input type="text" inputMode="url" required value={profile.linkedin}
                placeholder="https://www.linkedin.com/in/your-name"
                aria-invalid={!hasLinkedIn} aria-describedby="linkedin-help"
                onChange={event => update('linkedin', event.target.value)} />
              <small id="linkedin-help">{hasLinkedIn
                ? 'Used for View Profile on your portfolio.'
                : 'Enter your LinkedIn profile URL to show View Profile.'}</small>
            </label>
          </div>
          <div className="personal-formatting">
            <LocalTextFormatting label="Name formatting" value={profile.nameStyle}
              disabled={profile.formatting.universal} onChange={value => update('nameStyle', value)} />
            <LocalTextFormatting label="Contact formatting" value={profile.contactStyle}
              disabled={profile.formatting.universal} onChange={value => update('contactStyle', value)} />
          </div>

          <div className="personal-details">
            {profile.details.map((item, index) => <div className="personal-detail" role="group" aria-label={`Detail ${index + 1}`} key={item.id}>
              <label className="field"><span>Display text</span><input value={item.value}
                placeholder="Personal website" onChange={event => updateDetail(item.id, 'value', event.target.value)} /></label>
              <label className="field"><span>Link (optional)</span><input type="url" value={item.url}
                placeholder="https://…" onChange={event => updateDetail(item.id, 'url', event.target.value)} /></label>
              <button className="text-button" type="button" onClick={() => update('details', profile.details.filter(detail => detail.id !== item.id))}>Remove</button>
            </div>)}
            <button className="add-entry" type="button" onClick={() => update('details', [
              ...profile.details, { id: crypto.randomUUID(), value: '', url: '' },
            ])}>+ Add details</button>
          </div>

          <ResumeEditor key={activeDraftKey} blocks={profile.blocks} styles={profile.headingStyles}
            universal={profile.formatting.universal} projectSection={profile.resumeConnections.projects}
            matchedProjects={profile.resumeCompilation?.projects}
            onChange={blocks => update('blocks', blocks)} onStyleChange={styles => update('headingStyles', styles)} />
        </div>

        <div hidden={view !== 'portfolio'}>
          <div className="draft-actions">
            {portfolioProfile.resumeCompilation && <a className="editor-action editor-action-secondary" href={`${previewUrl}${documentHash}`} target="_blank" rel="noopener"
              onClick={rememberPortfolioSources} aria-label="Preview Portfolio (opens in a new tab)">Preview Portfolio <span aria-hidden="true">↗</span></a>}
            <PublishPortfolio key={`publish:${account ?? ''}:${activeDraftKey}`} account={account} draft={activeDraftKey}
              store={drive} document={activeDocument} profileText={JSON.stringify(profile)} profile={portfolioProfile}
              sessionActive={sessionActive} assertSessionActive={assertSessionActive}
              getPreviewData={getPreviewData} uploadedPortrait={portrait?.url} previewHref={`${previewUrl}${documentHash}`} />
          </div>
          <details className="resume-design-picker">
            <summary>Portfolio templates <small>{templateLabel}</small></summary>
            <fieldset className="resume-design-options" aria-label="Portfolio templates">
              {Object.entries(portfolioTemplates).map(([id, template]) => <label className="resume-design-option" key={id}>
                <input type="radio" name="portfolio-template" value={id} checked={portfolioTemplate === id}
                  onChange={() => update('portfolioTemplate', id)} />
                <strong>{template.label}</strong>
              </label>)}
            </fieldset>
          </details>
          {portfolioProfile.resumeCompilation ? <PortfolioEditor key={`${activeDraftKey}:${portfolioTemplate}`} profile={portfolioProfile} update={update}
            photoStorage={{ store: drive, draft: portraitScope, portrait, onExpired: onDriveExpired, assertSessionActive }}
            selection={editorSelection} onSelect={key => setPreviewSelection({ key })} />
            : <p className="compile-message">Add your name and some resume content to start your portfolio.</p>}
        </div>
      </aside>

      <section className="preview-panel" id="live-preview" aria-label={view === 'resume' ? 'Live resume preview' : 'Live portfolio preview'}>
        <div className="preview-toolbar"><span className="live-label"><span className="live-dot" /> LIVE PREVIEW</span></div>
        <div className="preview-canvas">
          {view === 'resume'
            ? <ResumeFrame key={documentId} profile={profile} ready={Boolean(currentResumePdf)} onPreview={setResumePreview} />
            : portfolioProfile.resumeCompilation
              ? <PortfolioFrame key={`${activeDraftKey}:${portfolioTemplate}`} profile={portfolioProfile}
                previewUrl={previewUrl} getPreviewData={getPreviewData} selection={previewSelection}
                uploadedPortrait={portrait?.url}
                onSelect={key => setEditorSelection({ key })} />
              : <p className="compile-preview-empty">Your portfolio preview will appear after you add resume content.</p>}
        </div>
      </section>
    </main>
    <footer className="app-footer">
      <a href={privacyPolicyPath}>Privacy policy</a>
      <span role="status">{saveError ? 'Could not save this change' : 'Draft saved locally'}</span>
    </footer>
    </>}
  </div>
}

export default App
