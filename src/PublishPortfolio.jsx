import { useCallback, useEffect, useRef, useState } from 'react'
import { publicHttpUrl } from './publicHttpUrl'
import { deploymentStatus, githubRequest, submitGithubPublish } from './githubPublishing'

export default function PublishPortfolio({ draft, profile, getPreviewData, resumeExportUrl, uploadedPortrait, connectPhotoStorage, signingIn, sessionError }) {
  const dialog = useRef(null)
  const [source, setSource] = useState('none')
  const [pdf, setPdf] = useState(null)
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState(false)
  const [destination, setDestination] = useState('zip')
  const [github, setGithub] = useState(null)
  const [connectionId] = useState(() => crypto.randomUUID())
  const [authorizing, setAuthorizing] = useState(false)
  const [repo, setRepo] = useState('folio-portfolio')
  const [deployment, setDeployment] = useState(null)
  const photo = profile.portfolioHero.photo
  const needsPhoto = photo.source === 'drive' && !uploadedPortrait

  const loadGithubSession = useCallback(session => {
    setGithub(session)
    if (!session.login) return
    try {
      const saved = JSON.parse(localStorage.getItem(`folio-publish:${session.login}:${draft}`) || 'null')
      if (saved?.repo) setRepo(saved.repo)
      if (saved?.deployment) setDeployment(saved.deployment)
    } catch {
      // Publishing remains available when the browser cannot remember the destination.
    }
  }, [draft])

  useEffect(() => {
    const channel = new BroadcastChannel(`folio-github-connection:${connectionId}`)
    channel.onmessage = async ({ data }) => {
      if (data !== 'connected' && data !== 'error') return
      setAuthorizing(false)
      if (data === 'error') {
        setError('GitHub authorization did not complete. Try connecting again.')
        return
      }
      try { loadGithubSession(await githubRequest('session')) }
      catch (cause) { setError(cause.message) }
    }
    return () => channel.close()
  }, [connectionId, loadGithubSession])

  useEffect(() => {
    const url = new URL(location.href)
    const callback = url.searchParams.get('github')
    if (!callback) return
    url.searchParams.delete('github')
    history.replaceState(null, '', url)
    dialog.current.showModal()
    githubRequest('session').then(session => {
      loadGithubSession(session)
      setDestination('github')
      if (callback === 'error') setError('GitHub authorization did not complete. Try connecting again.')
    }, cause => setError(cause.message))
  }, [loadGithubSession])

  useEffect(() => {
    if (!github?.login || !deployment?.repo) return
    try {
      localStorage.setItem(`folio-publish:${github.login}:${draft}`, JSON.stringify({ repo: deployment.repo, deployment }))
    } catch {
      // The deployment continues on GitHub.
    }
  }, [github?.login, deployment, draft])

  useEffect(() => {
    if (deployment?.state !== 'publishing') return
    const timer = setTimeout(async () => {
      try {
        const status = await deploymentStatus(deployment)
        setDeployment({ ...deployment, ...status,
          state: status.state === 'publishing' && Date.now() - deployment.started > 120000 ? 'pending' : status.state,
        })
      } catch (cause) {
        setDeployment({ ...deployment, state: 'pending' })
        setError(cause.message)
      }
    }, 4000)
    return () => clearTimeout(timer)
  }, [deployment])

  async function chooseDestination(value) {
    setDestination(value)
    setError('')
    setExported(false)
    if (value === 'github' && !github) {
      try { loadGithubSession(await githubRequest('session')) }
      catch (cause) { setError(cause.message) }
    }
  }

  async function checkInstallation() {
    setError('')
    try { setGithub(await githubRequest('session')) }
    catch (cause) { setError(cause.message) }
  }

  async function exportWebsite(event) {
    event.preventDefault()
    setError('')
    setExported(false)
    const driveUrl = source === 'drive' ? publicHttpUrl(link) : ''
    if (needsPhoto) {
      setError('Load the saved photo before publishing, or choose another photo source in the portfolio editor.')
      return
    }
    if (source === 'drive' && (!driveUrl || new URL(driveUrl).origin !== 'https://drive.google.com')) {
      setError('Enter the HTTPS sharing link to your PDF on Google Drive.')
      return
    }
    setExporting(true)
    try {
      const { buildPortfolioWebsite, downloadPortfolioWebsite } = await import('./exportPortfolioWebsite')
      const files = await buildPortfolioWebsite(getPreviewData(profile, uploadedPortrait), { pdf: source === 'pdf' ? pdf : null, driveUrl })
      if (destination === 'github') {
        setDeployment(null)
        const result = await submitGithubPublish(repo.trim(), files)
        setDeployment({ ...result, state: 'publishing', started: Date.now() })
      } else {
        downloadPortfolioWebsite(files)
        setExported(true)
      }
    } catch (cause) {
      setError(cause.message)
    } finally {
      setExporting(false)
    }
  }

  return <>
    <button type="button" className="editor-action" onClick={() => dialog.current.showModal()}>Publish Portfolio Website</button>
    <dialog ref={dialog} className="publish-dialog" aria-labelledby="publish-heading">
      <h2 id="publish-heading">Publish Portfolio Website</h2>
      <p>Publish to your own GitHub Pages site or download the static website files.</p>
      {profile.resumeCompilation ? <form onSubmit={exportWebsite}>
        <label className="field"><span>Destination</span>
          <select value={destination} onChange={event => chooseDestination(event.target.value)}>
            <option value="zip">Download website ZIP</option>
            <option value="github">GitHub Pages</option>
          </select>
        </label>
        {destination === 'github' && <>
          {github?.enabled ? <div className="publish-actions">
            {github.login ? <button className="text-button" type="button" disabled={exporting}
              onClick={async () => {
                try {
                  await githubRequest('disconnect', { method: 'POST' })
                  setGithub({ ...github, login: '' })
                  setDeployment(null)
                } catch (cause) { setError(cause.message) }
              }}>Disconnect {github.login}</button>
              : <a className="editor-action" href={`/api/github/login?connection=${connectionId}`} target="_blank" rel="noopener"
                onClick={() => { setAuthorizing(true); setError('') }}>Connect GitHub</a>}
          </div> : <p>{github ? 'Register and configure a GitHub App to enable publishing.' : 'Checking GitHub connection…'}</p>}
          {authorizing && <p role="status">Finish connecting in the GitHub tab. This dialog will stay open.</p>}
          {github?.login && <>
            {github.installed === false && <>
              <p>Install the Folio Studio app on your GitHub account to enable publishing.</p>
              <div className="publish-actions">
                <a className="text-button" href={github.installUrl} target="_blank" rel="noopener">Install the Folio Studio app</a>
                <button className="text-button" type="button" onClick={checkInstallation}>Check installation</button>
              </div>
            </>}
            <label className="field"><span>Portfolio repository name</span>
              <input required maxLength={70} pattern="[a-zA-Z0-9._\-]+" value={repo} onChange={event => setRepo(event.target.value)} />
              <small>Enter an unused name for a new portfolio. The first publish creates a public repository under {github.login}. Later updates use the same repository.</small>
            </label>
          </>}
        </>}
        <label className="field"><span>Resume for visitors</span>
          <select value={source} onChange={event => { setSource(event.target.value); setPdf(null); setError(''); setExported(false) }}>
            <option value="none">Hide resume download</option>
            <option value="pdf">Include a PDF file</option>
            <option value="drive">Link to a public Google Drive PDF</option>
          </select>
        </label>
        {source === 'pdf' && <div className="field"><label htmlFor="publish-resume-pdf">Resume PDF</label>
          <input id="publish-resume-pdf" aria-describedby="publish-resume-help"
            type="file" accept="application/pdf,.pdf" required onChange={event => setPdf(event.target.files[0] ?? null)} />
          <small id="publish-resume-help"><a href={resumeExportUrl} target="_blank" rel="noopener">Export your current resume</a> and choose the saved file here.</small>
        </div>}
        {source === 'drive' && <div className="field"><label htmlFor="publish-drive-url">Google Drive PDF sharing link</label>
          <input id="publish-drive-url" aria-describedby="publish-drive-help"
            type="url" value={link} required onChange={event => setLink(event.target.value)} />
          <small id="publish-drive-help">Set this PDF to Anyone with the link in Google Drive.</small>
        </div>}
        <p>The website and any included photo or resume will be public when uploaded to a public host.</p>
        {needsPhoto && connectPhotoStorage && <div className="publish-actions">
          <button className="editor-action" type="button" disabled={signingIn} onClick={connectPhotoStorage}>Connect to Google Drive</button>
          {sessionError && <p role="alert">{sessionError}</p>}
        </div>}
        {error && <p role="alert">{error}</p>}
        {exported && <p role="status">Website ZIP ready. Unzip it to get the files for your host.</p>}
        {destination === 'github' && deployment && <div className="publish-actions" role="status">
          {deployment.state === 'live' && <span>Live · <a href={deployment.url} target="_blank" rel="noopener">Open website</a></span>}
          {deployment.state === 'publishing' && <span>Publishing on GitHub Pages…</span>}
          {deployment.state === 'failed' && <span>Deployment failed.</span>}
          {deployment.state === 'pending' && <button type="button" className="text-button" onClick={() => {
            setError('')
            setDeployment({ ...deployment, state: 'publishing', started: Date.now() })
          }}>Check deployment again</button>}
          {deployment.runUrl && <a href={deployment.runUrl} target="_blank" rel="noopener">View Actions run</a>}
        </div>}
        <div className="publish-actions">
          <button className="editor-action" type="submit" disabled={exporting || (source === 'pdf' && !pdf)
            || (destination === 'github' && (!github?.login || github.installed === false || deployment?.state === 'publishing'))}>
            {exporting ? 'Preparing website…' : destination === 'github' ? 'Publish to GitHub Pages' : 'Download website ZIP'}
          </button>
          <button className="text-button" type="button" onClick={() => dialog.current.close()}>Close</button>
        </div>
      </form> : <>
        <p>Add your name and some resume content before exporting your portfolio.</p>
        <button className="text-button" type="button" onClick={() => dialog.current.close()}>Close</button>
      </>}
    </dialog>
  </>
}
