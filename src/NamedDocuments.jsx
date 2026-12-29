import { useEffect, useRef, useState } from 'react'
import ResumeFrame from './ResumeFrame'
import PortfolioFrame from './PortfolioFrame'
import { isDriveDraft, preparePortfolio } from './profileDrafts'
import { groupRevisionDocuments } from './namedDocumentSync'
import { createPendingRevisionStore } from './pendingRevisionStore'
import { resumeDesigns } from './resumeDesigns'
import { loadProfile, portfolioData } from './templates'
import { portfolioPreviewPath } from './studioPaths'

function ignoreSelection() {}

export default function NamedDocuments({ store, onExpired, onOpenDocument, sessionActive, assertSessionActive }) {
  const dialog = useRef(null)
  const heading = useRef(null)
  const operationId = useRef(0)
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState(null)
  const [pdf, setPdf] = useState(null)
  const [preview, setPreview] = useState('resume')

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
    return run(async () => {
      const listed = await store.listNamedDocuments({ includeRevisions: true })
      const revisions = groupRevisionDocuments(listed.folder, listed.revisionRecords ?? [])
      return {
        documents: listed.documents,
        unavailable: listed.unavailable,
        revisionDocs: revisions.documents,
        revisionFolder: revisions.folder,
      }
    }, setList)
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
      <h2 id="named-resumes-heading" ref={heading} tabIndex={-1}>{opened?.name ?? 'Named resumes'}</h2>
      <p>Named resumes can be opened for preview. Your current draft stays open.</p>
      {busy && <p role="status">Checking Google Drive…</p>}
      {error && <p role="alert">{error}</p>}
      {opened ? <>
        {opened.unavailablePortfolio && <p role="status">This portfolio uses an unavailable template or format.</p>}
        {opened.site && <button type="button" className="text-button" onClick={() =>
          setPreview(preview === 'resume' ? 'portfolio' : 'resume')}>
          {preview === 'resume' ? 'Show portfolio' : 'Show resume'}
        </button>}
        {preview === 'resume' ? <ResumeFrame profile={opened.profile} ready={Boolean(pdf)} onPreview={setPdf} />
          : <PortfolioFrame profile={opened.profile} previewUrl={portfolioPreviewPath} getPreviewData={() => opened.site} onSelect={ignoreSelection} />}
      </> : list && <>
        {!list.documents.length && !list.revisionDocs?.length && !list.unavailable && <p>No named resumes found.</p>}
        {list.unavailable > 0 && <p role="status">Some saved records could not be listed safely.</p>}
        {list.revisionDocs?.length > 0 && <ul>{list.revisionDocs.map(doc => <li key={doc.documentId}>
          {doc.graph.status === 'clean' && onOpenDocument && sessionActive ? (
            <button type="button" className="text-button" disabled={busy} onClick={() => openRevision(doc)}>
              {doc.name}
            </button>
          ) : (
            <span>{doc.name} · <small>{doc.graph.status === 'fork' || doc.graph.status === 'tombstone-conflict'
              ? 'Sync conflict' : doc.graph.status === 'incomplete' ? 'Incomplete history' : 'Unavailable'}</small></span>
          )}
          {list.revisionDocs.some(other => other !== doc && other.name === doc.name) &&
            <small> · {doc.documentId}</small>}
        </li>)}</ul>}
        <ul>{list.documents.map(entry => <li key={entry.fileId}>
          <button type="button" className="text-button" disabled={busy} onClick={() => open(entry)}
            aria-describedby={`named-resume-${entry.fileId}`}>
            {entry.name}
          </button>
          {list.documents.some(other => other !== entry && other.name === entry.name) &&
            <small id={`named-resume-${entry.fileId}`}> · {entry.documentId}</small>}
        </li>)}</ul>
      </>}
      <div className="publish-actions">
        {opened ? <button className="text-button" type="button" onClick={() => setOpened(null)}>Back to named resumes</button>
          : <button type="button" className="text-button" disabled={busy} onClick={refresh}>Refresh list</button>}
        <button type="button" className="text-button" onClick={() => dialog.current.close()}>Close</button>
      </div>
    </dialog>
  </>
}
