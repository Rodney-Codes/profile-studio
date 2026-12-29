import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { publicHttpUrl } from './publicHttpUrl'
import { portfolioTarget } from './portfolioNavigation'
import { prepareDrivePortrait } from './drivePortrait'
import { photoPlacement, photoSize } from './portfolioHero'

export default function PortfolioPhotoEditor({ photo, onChange, store, draft, portrait, onExpired, assertSessionActive, disabledReason }) {
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const update = useRef(onChange)
  const task = useRef(null)
  const url = publicHttpUrl(photo.url)
  const hasDrivePhoto = Boolean(photo.upload || photo.driveCutout)
  const hasPhoto = photo.source === 'url' ? Boolean(url) : photo.source === 'drive' && hasDrivePhoto

  useLayoutEffect(() => {
    update.current = onChange
  }, [onChange])

  useEffect(() => () => task.current?.abort(), [])

  function change(next) {
    task.current?.abort()
    task.current = null
    setProcessing(false)
    setError('')
    return update.current(next)
  }

  async function cleanBackground() {
    const controller = new AbortController()
    task.current = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)])
    setProcessing(true)
    setError('')
    try {
      assertSessionActive?.()
      const { removePortraitBackground } = await import('./removePortraitBackground')
      const original = photo.source === 'drive' ? await store.readPhoto(draft, photo.upload.id) : url
      const cutout = await removePortraitBackground(original, signal)
      signal.throwIfAborted()
      assertSessionActive?.()
      const next = photo.source === 'drive'
        ? { ...photo, driveCutout: await store.writePhoto(draft, await fetch(cutout).then(response => response.blob()), 'cutout') }
        : { ...photo, cutout }
      assertSessionActive?.()
      if (!controller.signal.aborted && !update.current(next)) {
        setError('Browser storage is full. The original image is still in use.')
      }
    } catch (cause) {
      if (cause.code === 'expired') onExpired(store)
      if (!controller.signal.aborted) {
        setError(signal.aborted ? 'Background removal took too long. Try again.' : cause.message)
      }
    } finally {
      if (task.current === controller) {
        task.current = null
        setProcessing(false)
      }
    }
  }

  async function upload(file) {
    const controller = new AbortController()
    task.current = controller
    setProcessing(true)
    setError('')
    try {
      assertSessionActive?.()
      const { image, transparent } = await prepareDrivePortrait(file)
      controller.signal.throwIfAborted()
      assertSessionActive?.()
      const reference = await store.writePhoto(draft, image)
      assertSessionActive?.()
      if (!controller.signal.aborted && !update.current({ ...photo, upload: { ...reference, transparent }, driveCutout: undefined })) {
        setError('The photo was uploaded, but the browser could not save it to your draft.')
      }
    } catch (cause) {
      if (cause.code === 'expired') onExpired(store)
      if (!controller.signal.aborted) setError(cause.message)
    } finally {
      if (task.current === controller) {
        task.current = null
        setProcessing(false)
      }
    }
  }

  return <details className="section-order">
    <summary {...portfolioTarget('intro/photo')}>Profile photo</summary>
    <div className="hero-editor-fields" {...portfolioTarget('intro/photo/source')}>
      <label className="field"><span>Photo source</span>
        <select value={photo.source} disabled={processing} onChange={event => change({ ...photo, source: event.target.value })}>
          <option value="none">Initials only</option>
          <option value="url">Image URL</option>
          <option value="drive">Upload photo to Google Drive</option>
        </select>
      </label>
      {photo.source === 'url' && <>
        <label className="field"><span>Photo URL</span>
          <input type="url" value={photo.url} placeholder="https://example.com/portrait.jpg"
            onChange={event => change({ ...photo, url: event.target.value, cutout: '' })} />
          <small>Use a direct image link that opens without signing in.</small>
        </label>
        <div className="draft-actions photo-actions">
          {photo.cutout
            ? <>
              <button className="text-button" type="button" disabled={processing} onClick={() => change({ ...photo, cutout: '' })}>Use original photo</button>
              <button className="text-button" type="button" disabled={!url || processing} onClick={cleanBackground}>Reprocess background</button>
            </>
            : <button className="editor-action" type="button" disabled={!url || processing} onClick={cleanBackground}>
              {processing ? 'Removing background…' : 'Remove background'}
            </button>}
        </div>
        {processing && <p className="connection-source" role="status">Processing the portrait in this browser.</p>}
        {photo.cutout && <p className="connection-source" role="status">Background removed.</p>}
      </>}
      {photo.source === 'drive' && (store ? <>
        <label className="field"><span>{hasDrivePhoto ? 'Replace photo' : 'Upload photo'}</span>
          <input type="file" accept=".png,image/png" disabled={processing} onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) upload(file)
          }} />
          <small>PNG up to 15 MB. Use a transparent PNG for a cutout. Publishing includes a copy of the selected photo.</small>
        </label>
        {photo.upload && <div className="draft-actions photo-actions">
          {photo.driveCutout
            ? <>
              <button className="text-button" type="button" disabled={processing} onClick={() => change({ ...photo, driveCutout: undefined })}>Use original photo</button>
              <button className="text-button" type="button" disabled={processing} onClick={cleanBackground}>Reprocess background</button>
            </>
            : !photo.upload.transparent && <button className="editor-action" type="button" disabled={processing || !portrait?.url} onClick={cleanBackground}>Remove background</button>}
        </div>}
        {processing && <p className="connection-source" role="status">Preparing your photo…</p>}
        {!processing && !portrait && <p className="connection-source" role="status">Looking for your saved photo…</p>}
        {portrait?.missing && !processing && <p className="connection-source">This draft has no saved photo. You can upload one above.</p>}
        {portrait?.url && !processing && <p className="connection-source" role="status">{photo.driveCutout ? 'Background removed. Photo saved.' : 'Photo saved.'}</p>}
        {portrait?.error && <p className="hero-photo-error" role="alert">{portrait.error}</p>}
      </> : <p className="connection-source">{disabledReason || 'Sign in to connect to Google Drive and use this photo source.'}</p>)}
      {hasPhoto && <fieldset className="portrait-size">
        <legend>Photo size</legend>
        {['width', 'height'].map(dimension => {
          const value = photo[dimension] ?? photoSize.default
          return <label className="field" key={dimension}>
            <span className="portrait-size-label"><span>{dimension === 'width' ? 'Width' : 'Height'}</span><span aria-hidden="true">{value}%</span></span>
            <input type="range" min={photoSize.min} max={photoSize.max} value={value} aria-valuetext={`${value}%`} disabled={processing}
              onChange={event => change({ ...photo, [dimension]: event.target.valueAsNumber })} />
          </label>
        })}
        <small className="connection-source">Use the same percentage on both controls to keep the photo’s proportions.</small>
        <button className="text-button" type="button" disabled={processing ||
          (photo.width ?? photoSize.default) === photoSize.default && (photo.height ?? photoSize.default) === photoSize.default}
          onClick={() => change({ ...photo, width: undefined, height: undefined })}>Reset photo size</button>
      </fieldset>}
      {hasPhoto && <fieldset className="portrait-size" disabled={processing}>
        <legend>Photo position and rotation</legend>
        {Object.entries(photoPlacement).map(([key, range]) => {
          const value = photo[key] ?? range.default
          const display = `${value}${range.unit}`
          return <label className="field" key={key}>
            <span className="portrait-size-label"><span>{range.label}</span><span aria-hidden="true">{display}</span></span>
            <input type="range" min={range.min} max={range.max} value={value} aria-valuetext={display}
              onChange={event => change({ ...photo, [key]: event.target.valueAsNumber })} />
          </label>
        })}
        <button className="text-button" type="button" disabled={Object.entries(photoPlacement).every(
          ([key, range]) => (photo[key] ?? range.default) === range.default,
        )} onClick={() => change({ ...photo, offsetX: undefined, offsetY: undefined, rotation: undefined })}>
          Reset position and rotation
        </button>
      </fieldset>}
      {error && <p className="hero-photo-error" role="alert">{error}</p>}
    </div>
  </details>
}
