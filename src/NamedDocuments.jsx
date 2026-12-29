import { useEffect, useRef, useState } from 'react'
import ResumeFrame from './ResumeFrame'
import PortfolioFrame from './PortfolioFrame'
import DraftConflictReview from './DraftConflictReview'
import { isDriveDraft, preparePortfolio } from './profileDrafts'
import {
  cleanupOrphanedLocalSyncAnchors,
  createNamedDocument,
  deleteNamedDocument,
  duplicateNamedDocument,
  groupRevisionDocuments,
  importFixedSlotAsNamedDocument,
  loadNamedDocumentConflictHeads,
  permanentlyDeleteNamedDocument,
  renameNamedDocument,
  resolveNamedDocumentConflict,
  restoreNamedDocument,
} from './namedDocumentSync'
import { createPendingRevisionStore } from './pendingRevisionStore'
import { resumeDesigns } from './resumeDesigns'
import { loadProfile, portfolioData } from './templates'
import { portfolioPreviewPath } from './studioPaths'

function ignoreSelection() {}

export default function NamedDocuments({
  store,
  onExpired,
  onOpenDocument,
  onDocumentRenamed,
  onDocumentDeleted,
  activeDocument,
  activeUnsynced = false,
  checkLocalDraftState,
  readSlotProfile,
  sessionActive,
  assertSessionActive,
}) {
  const dialog = useRef(null)
  const heading = useRef(null)
  const operationId = useRef(0)
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState(null)
  const [pdf, setPdf] = useState(null)
  const [preview, setPreview] = useState('resume')
  const [newName, setNewName] = useState('')
  const [importSlot, setImportSlot] = useState('existing')
  const [importName, setImportName] = useState('')
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [confirmPermanentDeleteId, setConfirmPermanentDeleteId] = useState(null)
  const [conflictState, setConflictState] = useState(null)

  useEffect(() => {
    if (dialog.current.open) heading.current.focus()
  }, [opened])

  async function run(operation, apply) {
    const id = ++operationId.current
    setError('')
    setBusy(true)
    try {
      const result = await operation()
      if (operationId.current === id && dialog.current?.open) apply(result)
    } catch (cause) {
      if (cause.code === 'expired') onExpired(store)
      else if (operationId.current === id && dialog.current?.open) setError(cause.message)
    } finally {
      if (operationId.current === id) setBusy(false)
    }
  }

  function refresh() {
    setList(null)
    setRenamingId(null)
    setConfirmDeleteId(null)
    setConfirmPermanentDeleteId(null)
    setConflictState(null)
    return run(async () => {
      const listed = await store.listNamedDocuments({ includeRevisions: true })
      const revisions = groupRevisionDocuments(listed.folder, listed.revisionRecords ?? [])
      const account = store.user?.permissionId
      if (account) {
        const knownIds = new Set([
          ...revisions.documents.map(doc => doc.documentId),
          ...revisions.deletedDocuments.map(doc => doc.documentId),
        ])
        cleanupOrphanedLocalSyncAnchors(account, knownIds)
      }
      return {
        documents: listed.documents,
        unavailable: listed.unavailable,
        revisionDocs: revisions.documents,
        deletedDocs: revisions.deletedDocuments,
        revisionFolder: revisions.folder,
      }
    }, setList)
  }

  function handleCreate(event) {
    event.preventDefault()
    if (!sessionActive) return
    return run(async () => {
      assertSessionActive()
      const result = await createNamedDocument({ store, name: newName, assertSessionActive })
      return result.envelope
    }, envelope => {
      assertSessionActive()
      setNewName('')
      onOpenDocument(envelope)
      dialog.current.close()
    })
  }

  function handleImport(event) {
    event.preventDefault()
    if (!sessionActive) return
    return run(async () => {
      assertSessionActive()
      const localProfile = readSlotProfile?.(importSlot) ?? null
      const result = await importFixedSlotAsNamedDocument({
        store,
        slot: importSlot,
        name: importName,
        localProfile,
        assertSessionActive,
      })
      return result.envelope
    }, envelope => {
      assertSessionActive()
      setImportName('')
      onOpenDocument(envelope)
      dialog.current.close()
    })
  }

  function blockedReasonFor(doc) {
    if (activeDocument?.documentId === doc.documentId) {
      if (activeDocument.syncBlockedReason) return activeDocument.syncBlockedReason
      if (activeUnsynced) return 'Sync or discard local edits before modifying this document.'
    }
    const localState = checkLocalDraftState?.(doc.documentId, doc.head?.revisionId)
    return localState?.blocked ? localState.reason : ''
  }

  function handleRename(event, doc) {
    event.preventDefault()
    if (!sessionActive) return
    const blocked = blockedReasonFor(doc)
    if (blocked) {
      setError(blocked)
      return
    }
    return run(async () => {
      assertSessionActive()
      const result = await renameNamedDocument({
        store,
        documentId: doc.documentId,
        newName: renameValue,
        baseRevisionId: doc.head?.revisionId,
        assertSessionActive,
      })
      return result.envelope
    }, envelope => {
      setRenamingId(null)
      setRenameValue('')
      onDocumentRenamed?.(envelope)
      void refresh()
    })
  }

  function handleDuplicate(doc) {
    if (!sessionActive) return
    return run(async () => {
      assertSessionActive()
      await duplicateNamedDocument({ store, sourceDocumentId: doc.documentId, assertSessionActive })
    }, () => { void refresh() })
  }

  function handleDelete(doc) {
    if (!sessionActive) return
    const blocked = blockedReasonFor(doc)
    if (blocked) {
      setError(blocked)
      return
    }
    return run(async () => {
      assertSessionActive()
      await deleteNamedDocument({
        store,
        documentId: doc.documentId,
        baseRevisionId: doc.head?.revisionId,
        assertSessionActive,
      })
      return doc.documentId
    }, deletedId => {
      setConfirmDeleteId(null)
      onDocumentDeleted?.(deletedId)
      void refresh()
    })
  }

  function handleRestore(doc) {
    if (!sessionActive) return
    return run(async () => {
      assertSessionActive()
      await restoreNamedDocument({ store, documentId: doc.documentId, assertSessionActive })
    }, () => { void refresh() })
  }

  function openConflictResolution(doc) {
    if (!sessionActive) return
    return run(async () => {
      assertSessionActive()
      const localCheck = checkLocalNamedDraftState?.(doc.documentId, doc.head?.revisionId ?? null)
      if (localCheck?.blocked) throw new Error(localCheck.reason)
      const loaded = await loadNamedDocumentConflictHeads({
        store,
        documentId: doc.documentId,
        folder: doc.folder,
        assertSessionActive,
      })
      return { doc, ...loaded }
    }, loaded => setConflictState(loaded))
  }

  function isInterruptedTombstone(doc) {
    const graph = doc?.graph
    return graph?.status === 'incomplete'
      && graph.heads.length > 0
      && graph.heads.every(head => head.op === 'tombstone')
      && graph.unavailable.length === 0
      && !graph.hasCycle
      && graph.selfReferences.length === 0
      && graph.crossDocumentParents.length === 0
      && graph.duplicateRevisions.length === 0
      && graph.missingAncestors.length > 0
  }

  function isSupportedConflict(doc) {
    const graph = doc?.graph
    if (!graph) return false
    if (graph.status === 'fork') return graph.heads.length === 2 && graph.heads.every(head => head.op !== 'tombstone')
    if (graph.status === 'tombstone-conflict') return graph.heads.filter(head => head.op !== 'tombstone').length === 1
    return false
  }

  function applyConflictResolution(resolution, resolvedProfile) {
    if (!sessionActive || !conflictState) return
    const { doc, heads } = conflictState
    const expectedParentRevisionIds = heads.map(head => head.revisionId)
    const targetHead = heads.find(head => head.op !== 'tombstone') ?? heads[0]
    const profileToSave = resolvedProfile ?? targetHead.profile
    return run(async () => {
      assertSessionActive()
      return resolveNamedDocumentConflict({
        store,
        documentId: doc.documentId,
        expectedParentRevisionIds,
        resolution,
        name: targetHead.name || doc.name,
        profile: profileToSave,
        includePortfolio: Boolean(profileToSave.portfolioTemplate || heads.some(head => head.envelope.portfolio !== null)),
        assertSessionActive,
      })
    }, result => {
      setConflictState(null)
      if (resolution === 'delete' && activeDocument?.documentId === doc.documentId) {
        onDocumentDeleted?.(doc.documentId)
      } else if (resolution === 'save' && activeDocument?.documentId === doc.documentId) {
        onOpenDocument?.(result.envelope)
      }
      void refresh()
    })
  }

  function handlePermanentDelete(doc) {
    if (!sessionActive) return
    return run(async () => {
      assertSessionActive()
      await permanentlyDeleteNamedDocument({ store, documentId: doc.documentId, assertSessionActive })
    }, () => {
      setConfirmPermanentDeleteId(null)
      void refresh()
    })
  }

  function openRevision(doc) {
    return run(async () => {
      assertSessionActive()
      const pendingStore = createPendingRevisionStore()
      await store.reconcilePendingRevision(doc.documentId, pendingStore, { assertSessionActive })
      const { records } = await store.listRevisionDocuments({ documentId: doc.documentId })
      const { analyzeRevisionGraph } = await import('./revisionGraph')
      const graph = analyzeRevisionGraph(records, { documentId: doc.documentId })
      if (graph.status !== 'clean' || !graph.heads[0]?.file) {
        throw new Error('This document cannot be opened for editing until its Drive history is complete and conflict-free.')
      }
      const { envelope } = await store.readRevisionRecord(graph.heads[0].file, doc.folder)
      if (envelope.resume?.templateId !== 'blocks' || !Object.hasOwn(resumeDesigns, envelope.resume.appearanceId)) {
        throw new Error('This resume uses an unavailable template.')
      }
      if (envelope.portfolio !== null && envelope.portfolio?.templateId !== 'data') {
        throw new Error('This portfolio uses an unavailable template.')
      }
      return envelope
    }, envelope => {
      assertSessionActive()
      onOpenDocument(envelope)
      dialog.current.close()
    })
  }

  function open(entry) {
    return run(async () => {
      const { name, data } = await store.readNamedDocument(entry)
      if (data?.schema !== 1 || data.documentId !== entry.documentId) {
        throw new Error('This saved document could not be opened safely.')
      }
      const { resume, portfolio } = data
      if (resume?.templateId !== 'blocks' || !Object.hasOwn(resumeDesigns, resume.appearanceId)) {
        throw new Error('This resume uses an unavailable template.')
      }
      if (!isDriveDraft({ schema: 1, profile: resume.content })) {
        throw new Error('This saved resume uses an unsupported format.')
      }
      const compatible = portfolio?.templateId === 'data' && portfolio.content && typeof portfolio.content === 'object'
        && !Array.isArray(portfolio.content)
      const settings = compatible ? portfolio.content : {}
      const { portfolioHero, portfolioAbout, portfolioSkills, portfolioApproach,
        portfolioProjects, portfolioExperience, portfolioContacts, resumeConnections } = settings
      const resumeProfile = loadProfile({ ...resume.content, resumeDesign: resume.appearanceId })
      let site
      if (compatible) {
        try {
          const profile = preparePortfolio(loadProfile({
            ...resume.content, resumeDesign: resume.appearanceId, portfolioHero, portfolioAbout, portfolioSkills,
            portfolioApproach, portfolioProjects, portfolioExperience, portfolioContacts, resumeConnections,
          }))
          site = portfolioData(profile)
        } catch { /* Keep the resume usable if portfolio settings cannot be resolved. */ }
      }
      return { name, profile: resumeProfile, site, unavailablePortfolio: portfolio !== null && !site }
    }, result => {
      setPdf(null)
      setPreview('resume')
      setOpened(result)
    })
  }

  return <>
    <button type="button" className="editor-action editor-action-secondary" onClick={() => {
      setOpened(null)
      dialog.current.showModal()
      void refresh()
    }}>Named resumes</button>
    <dialog ref={dialog} className="publish-dialog named-documents" aria-labelledby="named-resumes-heading"
      onClose={() => { operationId.current++; setOpened(null); setPdf(null); setList(null); setBusy(false) }}>
      <header className="named-documents-header">
        <h2 id="named-resumes-heading" ref={heading} tabIndex={-1}>{opened?.name ?? 'Named resumes'}</h2>
        {!opened && <p>Create, open, rename, duplicate, or import named resumes. Your active draft autosaves locally.</p>}
        {busy && <p className="named-documents-status" role="status">Checking Google Drive…</p>}
        {error && <p className="named-documents-error" role="alert">{error}</p>}
      </header>
      <div className="named-documents-body">
        {opened ? <>
          {opened.unavailablePortfolio && <p role="status">This portfolio uses an unavailable template or format.</p>}
          {opened.site && <button type="button" className="text-button" onClick={() =>
            setPreview(preview === 'resume' ? 'portfolio' : 'resume')}>
            {preview === 'resume' ? 'Show portfolio' : 'Show resume'}
          </button>}
          {preview === 'resume' ? <ResumeFrame profile={opened.profile} ready={Boolean(pdf)} onPreview={setPdf} />
            : <PortfolioFrame profile={opened.profile} previewUrl={portfolioPreviewPath} getPreviewData={() => opened.site} onSelect={ignoreSelection} />}
        </> : list && <>
          {sessionActive && onOpenDocument && <>
            <section className="named-documents-section" aria-labelledby="named-create-heading">
              <h3 id="named-create-heading">Create</h3>
              <form className="named-documents-inline-form" onSubmit={handleCreate}>
                <label className="field">
                  <span>Resume name</span>
                  <input aria-label="New named resume" placeholder="New resume name" value={newName}
                    disabled={busy} onChange={event => setNewName(event.target.value)} />
                </label>
                <button type="submit" className="editor-action" disabled={busy || !newName.trim()}>Create</button>
              </form>
            </section>
            <section className="named-documents-section" aria-labelledby="named-import-heading">
              <h3 id="named-import-heading">Import</h3>
              <form className="named-documents-import-form" onSubmit={handleImport}>
                <label className="field">
                  <span>Source draft</span>
                  <select aria-label="Import source draft" value={importSlot} disabled={busy} onChange={event => setImportSlot(event.target.value)}>
                    <option value="existing">Existing draft</option>
                    <option value="blank">Start from scratch</option>
                  </select>
                </label>
                <label className="field">
                  <span>Imported name</span>
                  <input aria-label="Imported resume name" placeholder="Imported resume name" value={importName}
                    disabled={busy} onChange={event => setImportName(event.target.value)} />
                </label>
                <button type="submit" className="editor-action editor-action-secondary" disabled={busy || !importName.trim()}>Import</button>
              </form>
            </section>
          </>}
          <section className="named-documents-section" aria-labelledby="named-your-resumes-heading">
            <h3 id="named-your-resumes-heading">Your resumes</h3>
            {conflictState && <div className="named-documents-conflict" aria-labelledby="named-conflict-heading">
              <h4 id="named-conflict-heading">Resolve conflict: {conflictState.doc.name}</h4>
              {conflictState.graph.status === 'tombstone-conflict' ? <>
                <p>This resume was deleted in one session and edited in another ({conflictState.heads.length} conflicting heads).</p>
                <div className="publish-actions">
                  <button type="button" className="editor-action" disabled={busy} onClick={() => applyConflictResolution('save')}>Keep edited version</button>
                  <button type="button" className="text-button named-documents-danger" disabled={busy} onClick={() => applyConflictResolution('delete')}>Confirm deletion</button>
                  <button type="button" className="text-button" disabled={busy} onClick={() => setConflictState(null)}>Cancel</button>
                </div>
              </> : <>
                <p>Multiple concurrent revisions exist ({conflictState.heads.length} heads). Choose which changes to keep.</p>
                <DraftConflictReview
                  device={conflictState.heads[0].profile}
                  drive={conflictState.heads[1].profile}
                  busy={busy}
                  onApply={merged => applyConflictResolution('save', merged)}
                />
                <button type="button" className="text-button" disabled={busy} onClick={() => setConflictState(null)}>Cancel</button>
              </>}
            </div>}
            {!list.documents.length && !list.revisionDocs?.length && !list.unavailable && <p className="named-documents-empty">No named resumes found.</p>}
            {list.unavailable > 0 && <p className="named-documents-status" role="status">Some saved records could not be listed safely.</p>}
            {list.revisionDocs?.length > 0 && <ul className="named-documents-list">{list.revisionDocs.map(doc => <li className="named-documents-row" key={doc.documentId}>
              {renamingId === doc.documentId ? (
                <form className="named-documents-rename-form" onSubmit={event => handleRename(event, doc)}>
                  <label className="field">
                    <span>New name</span>
                    <input aria-label="Rename resume" value={renameValue} disabled={busy} onChange={event => setRenameValue(event.target.value)} />
                  </label>
                  <div className="named-documents-row-actions">
                    <button type="submit" className="editor-action" disabled={busy || !renameValue.trim()}>Save name</button>
                    <button type="button" className="editor-action editor-action-secondary" disabled={busy} onClick={() => setRenamingId(null)}>Cancel</button>
                  </div>
                </form>
              ) : <>
                <div className="named-documents-title">
                  {doc.graph.status === 'clean' && onOpenDocument && sessionActive ? (
                    <button type="button" className="text-button named-documents-open" disabled={busy} onClick={() => openRevision(doc)}>
                      {doc.name}
                    </button>
                  ) : (
                    <span className="named-documents-unavailable">{doc.name} · <small>{isInterruptedTombstone(doc)
                      ? 'Interrupted deletion'
                      : (doc.graph.status === 'fork' || doc.graph.status === 'tombstone-conflict')
                        ? (isSupportedConflict(doc) ? 'Sync conflict' : 'Multi-way conflict (resolve manually)')
                        : doc.graph.status === 'incomplete' ? 'Incomplete history' : 'Unavailable'}</small></span>
                  )}
                  {list.revisionDocs.some(other => other !== doc && other.name === doc.name) &&
                    <small className="named-documents-id">{doc.documentId}</small>}
                </div>
                {(doc.graph.status === 'clean' || isSupportedConflict(doc) || isInterruptedTombstone(doc)) && sessionActive && <div className="named-documents-row-actions">
                  {isInterruptedTombstone(doc) ? (
                    confirmPermanentDeleteId === doc.documentId ? <>
                      <button type="button" className="text-button named-documents-danger" disabled={busy} onClick={() => handlePermanentDelete(doc)}>Confirm permanent delete</button>
                      <button type="button" className="text-button" disabled={busy} onClick={() => setConfirmPermanentDeleteId(null)}>Cancel</button>
                    </> : (
                      <button type="button" className="text-button named-documents-danger" disabled={busy} onClick={() => setConfirmPermanentDeleteId(doc.documentId)}>Delete permanently</button>
                    )
                  ) : isSupportedConflict(doc) ? (
                    <button type="button" className="text-button" disabled={busy} onClick={() => openConflictResolution(doc)}>Resolve conflict</button>
                  ) : confirmDeleteId === doc.documentId ? <>
                    <small className="named-documents-note">Hosted sites remain intact.</small>
                    <button type="button" className="text-button named-documents-danger" disabled={busy} onClick={() => handleDelete(doc)}>Confirm delete</button>
                    <button type="button" className="text-button" disabled={busy} onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                  </> : <>
                    <button type="button" className="text-button" disabled={busy} onClick={() => { setRenamingId(doc.documentId); setRenameValue(doc.name); setConfirmDeleteId(null) }}>Rename</button>
                    <button type="button" className="text-button" disabled={busy} onClick={() => handleDuplicate(doc)}>Duplicate</button>
                    <button type="button" className="text-button named-documents-danger" disabled={busy} onClick={() => { setConfirmDeleteId(doc.documentId); setRenamingId(null) }}>Delete</button>
                  </>}
                </div>}
              </>}
            </li>)}</ul>}
            {list.documents.length > 0 && <ul className="named-documents-list">{list.documents.map(entry => <li className="named-documents-row" key={entry.fileId}>
              <div className="named-documents-title">
                <button type="button" className="text-button named-documents-open" disabled={busy} onClick={() => open(entry)}
                  aria-describedby={`named-resume-${entry.fileId}`}>
                  {entry.name}
                </button>
                <small className="named-documents-note">Read-only preview</small>
                {list.documents.some(other => other !== entry && other.name === entry.name) &&
                  <small className="named-documents-id" id={`named-resume-${entry.fileId}`}>{entry.documentId}</small>}
              </div>
            </li>)}</ul>}
          </section>
          {list.deletedDocs?.length > 0 && <section className="named-documents-section">
            <details className="named-documents-deleted">
              <summary>Deleted resumes ({list.deletedDocs.length})</summary>
              <ul className="named-documents-list">{list.deletedDocs.map(doc => <li className="named-documents-row" key={doc.documentId}>
                <span className="named-documents-title">{doc.name}</span>
                {sessionActive && <div className="named-documents-row-actions">
                  {confirmPermanentDeleteId === doc.documentId ? <>
                    <button type="button" className="text-button named-documents-danger" disabled={busy} onClick={() => handlePermanentDelete(doc)}>Confirm permanent delete</button>
                    <button type="button" className="text-button" disabled={busy} onClick={() => setConfirmPermanentDeleteId(null)}>Cancel</button>
                  </> : <>
                    <button type="button" className="text-button" disabled={busy} onClick={() => handleRestore(doc)}>Restore</button>
                    <button type="button" className="text-button named-documents-danger" disabled={busy} onClick={() => setConfirmPermanentDeleteId(doc.documentId)}>Delete permanently</button>
                  </>}
                </div>}
              </li>)}</ul>
            </details>
          </section>}
        </>}
      </div>
      <footer className="publish-actions named-documents-footer">
        {opened ? <button className="editor-action editor-action-secondary" type="button" onClick={() => setOpened(null)}>Back to named resumes</button>
          : <button type="button" className="editor-action editor-action-secondary" disabled={busy} onClick={refresh}>Refresh list</button>}
        <button type="button" className="text-button" onClick={() => dialog.current.close()}>Close</button>
      </footer>
    </dialog>
  </>
}
