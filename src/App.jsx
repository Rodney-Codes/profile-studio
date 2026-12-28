import { useState } from 'react'
import { useCallback, useEffect, useEffectEvent, useRef } from 'react'
import './App.css'
import { draftStorageKey, hasLocalDraft, isDriveDraft, loadDraft, preparePortfolio, saveDraftSyncAnchor, selectDriveDraft } from './profileDrafts'
import { resumeSnapshot } from './resumeHistory'
import PortfolioFrame from './PortfolioFrame'
import PublishPortfolio from './PublishPortfolio'
import DrivePanel from './DrivePanel'
import NamedDocuments from './NamedDocuments'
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
  const [profile, setProfile] = useState(() => loadDraft('blank'))
  const [resumePreview, setResumePreview] = useState(null)
  const currentResumePdf = resumePreview?.profile === profile ? resumePreview.pdf : null
  const [view, setView] = useState(editorView)
  const [saveError, setSaveError] = useState(false)
  const [previewSelection, setPreviewSelection] = useState(null)
  const [editorSelection, setEditorSelection] = useState(null)
  const [drive, setDrive] = useState(null)
  const activeDrive = useRef(null)
  const [googleReady, setGoogleReady] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [restoringGoogle, setRestoringGoogle] = useState(hasDriveSession)
  const [draftChoice, setDraftChoice] = useState(null)
  const [draftChoiceError, setDraftChoiceError] = useState('')
  const draftChoiceDialog = useRef(null)
  const [googleError, setGoogleError] = useState('')
  const [documentId, setDocumentId] = useState(() => crypto.randomUUID())
  const documents = useRef(null)
  const account = drive?.user.permissionId
  const hasLinkedIn = Boolean(linkedinProfileUrl(profile.linkedin))
  const portfolioTemplate = Object.hasOwn(portfolioTemplates, profile.portfolioTemplate) ? profile.portfolioTemplate : 'data'
  const { label: templateLabel, Editor: PortfolioEditor, previewUrl, getPreviewData } = portfolioTemplates[portfolioTemplate]
  const documentHash = `#editor=${documentId}`
  const portfolioProfile = preparePortfolio(profile)
  const lockWorkspace = useCallback((outgoingOwner = '') => {
    clearDriveSession()
    if (outgoingOwner) {
      const headers = { 'X-Folio-Owner': outgoingOwner }
      void fetch('/api/github/disconnect', { method: 'POST', headers, keepalive: true }).catch(() => {})
      void fetch('/api/cloudflare/disconnect', { method: 'POST', headers, keepalive: true }).catch(() => {})
    }
    setDrive(null)
    setDraft('blank')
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
  const portrait = useDrivePortrait(drive, draft, profile.portfolioHero.photo, onDriveExpired, (store, savedDraft, references) => {
    const hero = profile.portfolioHero
    if (activeDrive.current !== store || draft !== savedDraft || hero.photo.source !== 'drive' || hero.photo.upload || hero.photo.driveCutout) return false
    return saveProfile({ ...profile, portfolioHero: { ...hero, photo: { ...hero.photo, ...references } } })
  })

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
    if (!drive) return
    const channel = editorDocumentChannel(documentId)
    documents.current = channel
    channel.addEventListener('message', event => { if (event.data === 'request') sendDocuments() })
    return () => {
      channel.postMessage(null)
      channel.close()
      documents.current = null
    }
  }, [documentId, drive])
  useEffect(() => { if (drive) sendDocuments() }, [documentId, drive, portfolioProfile, portrait])

  useEffect(() => {
    const dialog = draftChoiceDialog.current
    if (draftChoice && !dialog.open) dialog.showModal()
    if (!draftChoice && dialog.open) dialog.close()
  }, [draftChoice])

  const openDriveWorkspace = useCallback((store, next, nextProfile) => {
    setProfile(nextProfile)
    setDraft(next)
    setDocumentId(crypto.randomUUID())
    setEditorSelection(null)
    setPreviewSelection(null)
    activeDrive.current = store
    store.rememberSession()
    setDrive(store)
  }, [])

  useEffect(() => {
    let active = true
    let store
    async function reopenWorkspace() {
      try {
        store = await restoreDriveSession()
        if (!active) { store?.close(); return }
        if (!store) return
        const records = await readDriveDrafts(store)
        if (!active) return
        const owner = store.user.permissionId
        const next = selectDriveDraft(owner, records)
        openDriveWorkspace(store, next, loadDraft(next, owner, records[next]))
      } catch (error) {
        store?.close()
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
  }, [openDriveWorkspace])

  async function signIn() {
    setSigningIn(true)
    setGoogleError('')
    let store
    try {
      store = await connectDrive()
      const records = await readDriveDrafts(store)
      const owner = store.user.permissionId
      const hasGuestDraft = hasLocalDraft('blank')
      if (hasGuestDraft && (records.existing || records.blank)) {
        const next = selectDriveDraft(owner, records, false)
        if (!isDriveDraft(records[next].data)) throw new Error('The saved draft uses an unsupported format.')
        setDraftChoiceError('')
        setDraftChoice({ store, draft: next, record: records[next] })
        return
      }
      const next = selectDriveDraft(owner, records)
      let nextProfile = loadDraft(next, owner, records[next])
      if (!records[next] && !hasLocalDraft(next, owner) && hasGuestDraft) {
        nextProfile = loadDraft('blank')
        localStorage.setItem(draftStorageKey(next, owner), JSON.stringify(nextProfile))
      }
      openDriveWorkspace(store, next, nextProfile)
    } catch (error) {
      store?.close()
      setGoogleError(error.message)
    } finally {
      setSigningIn(false)
    }
  }

  async function resolveDraftChoice(replaceDrive) {
    const { store, draft: next, record } = draftChoice
    const owner = store.user.permissionId
    const key = `resume-portfolio-${next}`
    setSigningIn(true)
    setDraftChoiceError('')
    try {
      let current = record
      if (!replaceDrive) {
        current = await store.read(key)
        if (!current) {
          setDraftChoice({ store, draft: next, record: null })
          setDraftChoiceError('The saved draft was removed. You can save your current draft instead.')
          return
        }
        if (!isDriveDraft(current.data)) throw new Error('The saved draft uses an unsupported format.')
      }
      const selected = loadProfile({ ...(replaceDrive ? profile : current.data.profile), blankDraft: next === 'blank' })
      const serialized = JSON.stringify(selected)
      if (replaceDrive) current = await store.write(key, { schema: 1, profile: selected }, current)

      localStorage.setItem(draftStorageKey(next, owner), serialized)
      localStorage.setItem(`folio-active-draft:${owner}`, next)
      await saveDraftSyncAnchor(`folio-sync:${owner}:${next}`, current, serialized, owner)
      localStorage.removeItem(draftStorageKey('blank'))
      openDriveWorkspace(store, next, selected)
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

  function signOut() {
    const outgoingOwner = activeDrive.current?.user?.permissionId ?? ''
    activeDrive.current?.close()
    activeDrive.current = null
    lockWorkspace(outgoingOwner)
    setGoogleError('')
  }

  function update(key, value) {
    const next = { ...profile, [key]: value }
    if (view === 'portfolio' && key !== 'resumeCompilation') next.resumeCompilation = portfolioProfile.resumeCompilation
    return saveProfile(next)
  }

  function saveProfile(next) {
    try {
      localStorage.setItem(draftStorageKey(draft, account), JSON.stringify(next))
    } catch {
      setSaveError(true)
      return false
    }
    setProfile(next)
    setSaveError(false)
    return true
  }

  function changeDraft(next) {
    try {
      localStorage.setItem(`folio-active-draft:${account}`, next)
    } catch {
      setSaveError(true)
      return
    }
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
      {drive && <nav className="view-switch" aria-label="Workspace">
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
    {drive && <>
    <main className="workspace">
      <aside className="editor-panel" id="editor-panel" aria-labelledby="editor-heading">
        <div className="panel-heading"><h1 id="editor-heading">{view === 'resume' ? 'Resume editor' : 'Portfolio editor'}</h1></div>

        <div className="draft-actions">
          <NamedDocuments key={account} store={drive} onExpired={onDriveExpired} />
          <DrivePanel showVersions={view === 'resume'} key={`${draft}:${account}`} store={drive} draft={draft} profile={profile}
            onExpired={onDriveExpired}
            hasSavedDraft={hasLocalDraft(draft, account)}
            normalizeProfile={saved => loadProfile({ ...saved, blankDraft: draft === 'blank' })}
            onReplace={saved => {
              const next = loadProfile({ ...saved, blankDraft: draft === 'blank' })
              return saveProfile(next) && next
            }}
            onRestore={snapshot => saveProfile(loadProfile({ ...profile, ...resumeSnapshot(snapshot) }))} />
          {view === 'resume' && <DownloadResume name={profile.name} pdf={currentResumePdf} />}
        </div>

        <div hidden={view !== 'resume'}>
          <div className="draft-actions">
            <select aria-label="Resume draft" value={draft} onChange={event => changeDraft(event.target.value)}>
              <option value="existing">Existing draft</option>
              <option value="blank">Start from scratch</option>
            </select>
            {view === 'resume' && <ResumeImport key={draft}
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

          <ResumeEditor key={draft} blocks={profile.blocks} styles={profile.headingStyles}
            universal={profile.formatting.universal} projectSection={profile.resumeConnections.projects}
            matchedProjects={profile.resumeCompilation?.projects}
            onChange={blocks => update('blocks', blocks)} onStyleChange={styles => update('headingStyles', styles)} />
        </div>

        <div hidden={view !== 'portfolio'}>
          <div className="draft-actions">
            {portfolioProfile.resumeCompilation && <a className="editor-action editor-action-secondary" href={`${previewUrl}${documentHash}`} target="_blank" rel="noopener"
              onClick={rememberPortfolioSources} aria-label="Preview Portfolio (opens in a new tab)">Preview Portfolio <span aria-hidden="true">↗</span></a>}
            <PublishPortfolio key={`publish:${account ?? ''}:${draft}`} account={account} draft={draft} profile={portfolioProfile}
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
          {portfolioProfile.resumeCompilation ? <PortfolioEditor key={`${draft}:${portfolioTemplate}`} profile={portfolioProfile} update={update}
            photoStorage={{ store: drive, draft, portrait, onExpired: onDriveExpired }}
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
              ? <PortfolioFrame key={`${draft}:${portfolioTemplate}`} profile={portfolioProfile}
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
