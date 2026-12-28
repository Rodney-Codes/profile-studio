import { useEffect, useRef, useState } from 'react'
import ResumeFrame from './ResumeFrame'
import PortfolioFrame from './PortfolioFrame'
import { isDriveDraft, preparePortfolio } from './profileDrafts'
import { resumeDesigns } from './resumeDesigns'
import { loadProfile, portfolioData } from './templates'
import { portfolioPreviewPath } from './studioPaths'

function ignoreSelection() {}

export default function NamedDocuments({ store, onExpired }) {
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
    return run(() => store.listNamedDocuments(), setList)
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
        {!list.documents.length && !list.unavailable && <p>No named resumes found.</p>}
        {list.unavailable > 0 && <p role="status">Some saved records could not be listed safely.</p>}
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
