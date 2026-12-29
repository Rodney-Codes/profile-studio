import { useCallback, useEffect, useRef, useState } from 'react'
import { publicHttpUrl } from './publicHttpUrl'
import { useCloudflarePublishing } from './cloudflarePublishing'
import { deploymentStatus, githubRequest, submitGithubPublish } from './githubPublishing'
import { portfolioPublicationReview } from './portfolioPublicationReview'
import { verifyNamedDocumentForPublishing } from './namedDocumentSync'

const resumePrivacyNotice = 'The downloadable resume may contain information that is hidden on your portfolio website.'

export default function PublishPortfolio({ account = '', draft, store = null, document = null, profileText = '', profile, getPreviewData, uploadedPortrait, previewHref, sessionActive, assertSessionActive }) {
  const dialog = useRef(null)
  const reviewHeading = useRef(null)
  const reviewButton = useRef(null)
  const [review, setReview] = useState(null)
  const [source, setSource] = useState('none')
  const [pdf, setPdf] = useState(null)
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState(false)
  const [destination, setDestination] = useState('zip')
  const [cloudflareMethod, setCloudflareMethod] = useState('direct')
  const [github, setGithub] = useState(null)
  const [connectionId] = useState(() => crypto.randomUUID())
  const [authorizing, setAuthorizing] = useState(false)
  const [repo, setRepo] = useState('folio-portfolio')
  const [deployment, setDeployment] = useState(null)
  const cloudflare = useCloudflarePublishing({ active: destination === 'cloudflare', connectionId, draft, owner: account })
  const finishCloudflareConnection = cloudflare.finish
  const isCloudflare = destination === 'cloudflare'
  const cloudflareSetupRequired = cloudflare.session?.enabled === false
  const manualCloudflare = isCloudflare && (cloudflareMethod === 'manual' || cloudflareSetupRequired)
  const directCloudflare = isCloudflare && !manualCloudflare
  const publishesDirectly = destination === 'github' || directCloudflare
  const destinationName = destination === 'github' ? `GitHub Pages · ${github?.login}/${repo.trim()}`
    : directCloudflare ? `Cloudflare Pages · ${cloudflare.session?.accounts.find(({ id }) => id === cloudflare.account)?.name ?? ''} / ${cloudflare.project.trim()}`
      : manualCloudflare ? 'Website ZIP for Cloudflare Pages' : 'Website ZIP'
  const destinationKey = JSON.stringify([account, draft, destination, directCloudflare, github?.login, repo.trim(), cloudflare.account, cloudflare.project.trim()])
  const photo = profile.portfolioHero.photo
  const needsPhoto = photo.source === 'drive' && !uploadedPortrait
  const isNamedDocument = Boolean(document)
  const namedSyncBlocked = isNamedDocument && (Boolean(document.syncBlockedReason) || profileText !== document.syncedProfileText)
  const namedBlockReason = !isNamedDocument ? ''
    : document.syncBlockedReason ? `Syncing is paused (${document.syncBlockedReason}). Resolve the sync issue before publishing.`
      : profileText !== document.syncedProfileText ? 'Sync your named resume to Google Drive before publishing.'
        : ''

  const loadGithubSession = useCallback(session => {
    setGithub(session)
    if (!session.login || !account) return
    try {
      const saved = JSON.parse(localStorage.getItem(`folio-publish:${account}:${session.login}:${draft}`) || 'null')
      if (saved?.repo) setRepo(saved.repo)
      if (saved?.deployment) setDeployment(saved.deployment)
    } catch {
      // Publishing remains available when the browser cannot remember the destination.
    }
  }, [account, draft])

  useEffect(() => {
    const channel = new BroadcastChannel(`folio-github-connection:${connectionId}`)
    channel.onmessage = async ({ data }) => {
      if (data !== 'connected' && data !== 'error') return
      setAuthorizing(false)
      if (data === 'error') {
        setError('GitHub authorization did not complete. Try connecting again.')
        return
      }
      try { loadGithubSession(await githubRequest('session', {}, account)) }
      catch (cause) { setError(cause.message) }
    }
    return () => channel.close()
  }, [account, connectionId, loadGithubSession])

  useEffect(() => {
    const url = new URL(location.href)
    const callback = url.searchParams.get('github')
    if (!callback) return
    url.searchParams.delete('github')
    history.replaceState(null, '', url)
    dialog.current.showModal()
    githubRequest('session', {}, account).then(session => {
      loadGithubSession(session)
      setDestination('github')
      if (callback === 'error') setError('GitHub authorization did not complete. Try connecting again.')
    }, cause => setError(cause.message))
  }, [account, loadGithubSession])

  useEffect(() => {
    const url = new URL(location.href)
    const callback = url.searchParams.get('cloudflare')
    if (!callback) return
    url.searchParams.delete('cloudflare')
    history.replaceState(null, '', url)
    if (!dialog.current.open) dialog.current.showModal()
    void Promise.resolve().then(() => {
      setDestination('cloudflare')
      setCloudflareMethod('direct')
      return finishCloudflareConnection(callback)
    })
  }, [finishCloudflareConnection])

  useEffect(() => {
    if (!account || !github?.login || !deployment?.repo) return
    try {
      localStorage.setItem(`folio-publish:${account}:${github.login}:${draft}`, JSON.stringify({ repo: deployment.repo, deployment }))
    } catch {
      // The deployment continues on GitHub.
    }
  }, [account, github?.login, deployment, draft])

  useEffect(() => {
    if (deployment?.state !== 'publishing') return
    const timer = setTimeout(async () => {
      try {
        const status = await deploymentStatus(deployment, account)
        setDeployment({ ...deployment, ...status,
          state: status.state === 'publishing' && Date.now() - deployment.started > 120000 ? 'pending' : status.state,
        })
      } catch (cause) {
        setDeployment({ ...deployment, state: 'pending' })
        setError(cause.message)
      }
    }, 4000)
    return () => clearTimeout(timer)
  }, [account, deployment])

  async function chooseDestination(value) {
    setDestination(value)
    setError('')
    setExported(false)
    if (value === 'github' && !github) {
      try { loadGithubSession(await githubRequest('session', {}, account)) }
      catch (cause) { setError(cause.message) }
    }
  }

  async function checkInstallation() {
    setError('')
    try { setGithub(await githubRequest('session', {}, account)) }
    catch (cause) { setError(cause.message) }
  }

  useEffect(() => {
    if (review) reviewHeading.current?.focus()
  }, [review])

  function backFromReview() {
    setReview(null)
    requestAnimationFrame(() => reviewButton.current?.focus())
  }

  async function prepareReview(event) {
    event.preventDefault()
    if (!sessionActive) return
    if (directCloudflare && (!cloudflare.account || cloudflare.deployment?.state === 'publishing')) return
    setError('')
    setExported(false)
    const driveUrl = source === 'drive' ? publicHttpUrl(link) : ''
    if (publishesDirectly && namedSyncBlocked) {
      setError(namedBlockReason)
      return
    }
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
      if (publishesDirectly && isNamedDocument) {
        await verifyNamedDocumentForPublishing({
          store,
          documentId: document.documentId,
          expectedRevisionId: document.revisionId,
          assertSessionActive,
        })
      }
      const { buildPortfolioWebsite } = await import('./exportPortfolioWebsite')
      const data = getPreviewData(profile, uploadedPortrait)
      const selectedPdf = source === 'pdf' ? pdf : null
      const files = await buildPortfolioWebsite(data, { pdf: selectedPdf, driveUrl })
      if (isCloudflare && Object.values(files).some(file => file.byteLength > 25 * 1024 * 1024)) {
        throw new Error('Cloudflare Pages accepts files up to 25 MiB. Reduce the size of the included photo or PDF, then try again.')
      }
      if (!dialog.current.open) return
      const previous = destination === 'github' && deployment?.repo === repo.trim() ? deployment
        : directCloudflare && cloudflare.deployment?.project === cloudflare.project.trim() ? cloudflare.deployment : null
      setReview({
        ...portfolioPublicationReview(profile, data, files, selectedPdf, driveUrl),
        account, draft, revisionId: document?.revisionId ?? null, profileText, files, destinationName, destinationKey, publishesDirectly, previous: previous?.state,
      })
    } catch (cause) {
      if (review) backFromReview()
      if (cause.sha) {
        setDeployment({ repo: cause.repo, sha: cause.sha, repositoryUrl: cause.repositoryUrl, state: 'pending', started: Date.now() })
      }
      setError(cause.message)
    } finally {
      setExporting(false)
    }
  }

  async function confirmPublication() {
    if (!review || exporting || !sessionActive) return
    try { assertSessionActive() } catch (cause) { setError(cause.message); return }
    if (review.account !== account || review.draft !== draft
      || review.revisionId !== (document?.revisionId ?? null) || review.profileText !== profileText
      || review.destinationKey !== destinationKey
      || (review.publishesDirectly && namedSyncBlocked)
      || (destination === 'github' && (!github?.login || github.installed === false || deployment?.state === 'publishing'))
      || (directCloudflare && (!cloudflare.account || cloudflare.deployment?.state === 'publishing'))) {
      backFromReview()
      setError('The destination changed or is unavailable. Review your website again before continuing.')
      return
    }
    setExporting(true)
    setError('')
    const { files } = review
    try {
      if (review.publishesDirectly && isNamedDocument) {
        await verifyNamedDocumentForPublishing({
          store,
          documentId: document.documentId,
          expectedRevisionId: review.revisionId,
          assertSessionActive,
        })
      }
      setReview(null)
      if (destination === 'github') {
        setDeployment(null)
        const result = await submitGithubPublish(repo.trim(), files, account)
        setDeployment({ ...result, state: 'publishing', started: Date.now() })
      } else if (directCloudflare) {
        await cloudflare.publish(files)
      } else {
        const { downloadPortfolioWebsite } = await import('./exportPortfolioWebsite')
        downloadPortfolioWebsite(files)
        setExported(true)
      }
    } catch (cause) {
      if (review) backFromReview()
      if (cause.sha) {
        setDeployment({ repo: cause.repo, sha: cause.sha, repositoryUrl: cause.repositoryUrl, state: 'pending', started: Date.now() })
      }
      setError(cause.message)
    } finally {
      setExporting(false)
    }
  }

  return <>
    <button type="button" className="editor-action" onClick={() => dialog.current.showModal()}>Publish Portfolio Website</button>
    <dialog ref={dialog} className="publish-dialog" aria-labelledby="publish-heading"
      onClose={() => setReview(null)} onCancel={event => {
        if (review) { event.preventDefault(); backFromReview() }
      }}>
      <h2 id="publish-heading">Publish Portfolio Website</h2>
      <p>Publish with GitHub Pages or Cloudflare Pages, or download the website files.</p>
      {review && <section aria-labelledby="publication-review-heading">
        <h3 id="publication-review-heading" tabIndex={-1} ref={reviewHeading}>Review your website</h3>
        <p><strong>Destination</strong> {review.destinationName}</p>
        {review.publishesDirectly && <p>{review.previous === 'live'
          ? 'Publishing replaces the current public website.'
          : review.previous ? 'A previous publication may be incomplete. Publishing sends these files to the selected destination.'
            : 'Publishing makes this information public or replaces an existing website at this destination.'}
          {' '}You can publish again even if the content is unchanged.</p>}
        <ul>
          <li><strong>Public sections</strong> {review.sections.join(', ')}</li>
          <li><strong>Public contact information</strong> {review.contact.map(([label, value]) => `${label}: ${value}`).join(', ') || 'None'}</li>
          <li><strong>Hidden on the website</strong> {review.hidden.join(', ') || 'None'}</li>
          <li><strong>Resume download</strong> {review.resume || 'Not included'}</li>
          <li><strong>Portfolio images</strong> {review.images.join(', ') || 'None'}</li>
          <li><strong>Website files</strong> {review.fileNames.join(', ')}</li>
        </ul>
        {review.resume && <p>{resumePrivacyNotice}</p>}
        <p><a href={previewHref} target="_blank" rel="noopener">Preview the portfolio draft ↗</a></p>
        <div className="publish-actions">
          <button type="button" className="text-button" onClick={backFromReview}>Back</button>
          <button type="button" className="text-button" onClick={() => dialog.current.close()}>Cancel</button>
          <button type="button" className="editor-action" onClick={confirmPublication}>
            {review.publishesDirectly ? 'Confirm publication' : 'Download website ZIP'}
          </button>
        </div>
      </section>}
      {profile.resumeCompilation ? <form hidden={Boolean(review)} onSubmit={prepareReview}>
        <label className="field"><span>Destination</span>
          <select value={destination} disabled={exporting} onChange={event => chooseDestination(event.target.value)}>
            <option value="zip">Download website ZIP</option>
            <option value="github">GitHub Pages</option>
            <option value="cloudflare">Cloudflare Pages</option>
          </select>
        </label>
        {isCloudflare && <label className="field"><span>Publish method</span>
          <select value={manualCloudflare ? 'manual' : 'direct'} disabled={exporting} onChange={event => {
            setCloudflareMethod(event.target.value)
            setExported(false)
            setError('')
          }}>
            <option value="direct" disabled={cloudflareSetupRequired}>Publish directly</option>
            <option value="manual">Upload a ZIP manually</option>
          </select>
          {cloudflareSetupRequired && <small>Direct publishing requires a Cloudflare OAuth client for Folio Studio.</small>}
        </label>}
        {manualCloudflare && <p>Download the ZIP and upload it to your Cloudflare Pages project. For updates, use the same project to keep your website address.</p>}
        {directCloudflare && <>
          {!cloudflare.session && !cloudflare.error && <p role="status">Checking Cloudflare connection…</p>}
          {!cloudflare.session && cloudflare.error && <button type="button" className="text-button" onClick={cloudflare.checkConnection}>Check connection</button>}
          {cloudflare.session?.enabled && !cloudflare.account && <div className="publish-actions">
            <a className="editor-action" href={cloudflare.loginUrl} target="_blank" rel="noopener"
              onClick={cloudflare.startConnection}>Connect Cloudflare</a>
            {cloudflare.connecting && <button type="button" className="text-button" onClick={cloudflare.checkConnection}>Check connection</button>}
          </div>}
          {cloudflare.connecting && <p role="status">Sign in or create an account on Cloudflare, then approve access and return here.</p>}
          {cloudflare.account && <>
            <label className="field"><span>Cloudflare account</span>
              <select value={cloudflare.account} onChange={event => cloudflare.chooseAccount(event.target.value)} disabled={exporting || cloudflare.deployment?.state === 'publishing'}>
                {cloudflare.session.accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
              </select>
            </label>
            <button type="button" className="text-button" disabled={exporting} onClick={cloudflare.disconnect}>Disconnect Cloudflare</button>
            <label className="field"><span>Portfolio project name</span>
              <input required maxLength={58} pattern="[a-z0-9](?:[a-z0-9\-]{0,56}[a-z0-9])?"
                value={cloudflare.project} onChange={event => cloudflare.setProject(event.target.value)}
                disabled={exporting || cloudflare.deployment?.state === 'publishing'} />
              <small>Use a new name to create a site, or reuse your Folio Studio project name to update it at the same address.</small>
            </label>
          </>}
          {cloudflare.error && <p role="alert">{cloudflare.error}</p>}
          {cloudflare.deployment && <div className="publish-actions" role="status">
            {cloudflare.deployment.state === 'publishing' && <span>Publishing on Cloudflare Pages…</span>}
            {cloudflare.deployment.state === 'live' && <span>Live {cloudflare.deployment.url && <a href={cloudflare.deployment.url} target="_blank" rel="noopener">Open website ↗</a>}</span>}
            {cloudflare.deployment.state === 'failed' && <span>Deployment failed.</span>}
            {cloudflare.deployment.state === 'pending' && <button type="button" className="text-button" onClick={cloudflare.retryStatus}>Check deployment again</button>}
          </div>}
        </>}
        {destination === 'github' && <>
          {github?.enabled ? <div className="publish-actions">
            {github.login ? <button className="text-button" type="button" disabled={exporting}
              onClick={async () => {
                try {
                  await githubRequest('disconnect', { method: 'POST' }, account)
                  setGithub({ ...github, login: '' })
                  setDeployment(null)
                } catch (cause) { setError(cause.message) }
              }}>Disconnect {github.login}</button>
              : <a className="editor-action" href={`/api/github/login?connection=${connectionId}&owner=${encodeURIComponent(account)}`} target="_blank" rel="noopener"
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
          <small id="publish-resume-help">Download your PDF from the Resume editor, then choose the saved file here.</small>
        </div>}
        {source === 'drive' && <div className="field"><label htmlFor="publish-drive-url">Google Drive PDF sharing link</label>
          <input id="publish-drive-url" aria-describedby="publish-drive-help"
            type="url" value={link} required onChange={event => setLink(event.target.value)} />
          <small id="publish-drive-help">Set this PDF to Anyone with the link in Google Drive.</small>
        </div>}
        {source !== 'none' && <p>{resumePrivacyNotice}</p>}
        <p>The website and any included photo or resume will be public when uploaded to a public host.</p>
        {error && <p role="alert">{error}</p>}
        {exported && (manualCloudflare ? <>
          <p role="status">Website ZIP ready. Upload the ZIP directly to Cloudflare Pages.</p>
          <div className="publish-actions">
            <a href="https://dash.cloudflare.com/?to=/:account/workers-and-pages" target="_blank" rel="noopener">Open Cloudflare dashboard ↗</a>
            <a href="https://developers.cloudflare.com/pages/get-started/direct-upload/#drag-and-drop" target="_blank" rel="noopener">Cloudflare upload steps ↗</a>
          </div>
        </> : <p role="status">Website ZIP ready. Unzip it to get the files for your host.</p>)}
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
          {(!directCloudflare || cloudflare.account) && <button ref={reviewButton} className="editor-action" type="submit"
            disabled={exporting || (source === 'pdf' && !pdf)
              || (destination === 'github' && (!github?.login || github.installed === false || deployment?.state === 'publishing'))
              || (directCloudflare && cloudflare.deployment?.state === 'publishing')}>
            {exporting ? 'Preparing website…' : 'Review website'}
          </button>}
          <button className="text-button" type="button" onClick={() => dialog.current.close()}>Close</button>
        </div>
      </form> : <>
        <p>Add your name and some resume content before exporting your portfolio.</p>
        <button className="text-button" type="button" onClick={() => dialog.current.close()}>Close</button>
      </>}
    </dialog>
  </>
}
