import { useEffect, useRef, useState } from 'react'
import { bodyFormats, headingLevels } from './resumeModel.js'
import { acceptedResume, blockReviewItems, contactFields, reviewItems } from './resumeImportReview.js'

function ReviewItem({ id, label, value, state, selected, onSelect, onDecide, children }) {
  const [editing, setEditing] = useState(false)
  if (state === 'deleted') return null
  const hasValue = Boolean(value?.trim())
  return <div className="resume-import-item" role="group" aria-label={label}>
    <div className="resume-import-item-header">
      <label>
        <input type="checkbox" aria-label={'Select ' + label} checked={hasValue && selected} disabled={!hasValue}
          onChange={event => onSelect(id, event.target.checked)} />
        {label}
      </label>
      <span className="resume-import-item-state" data-state={state}>{hasValue ? state || 'pending' : 'Empty'}</span>
    </div>
    {editing ? children : <p className="resume-import-item-value">{hasValue ? value : 'No text identified'}</p>}
    <div className="publish-actions">
      <button type="button" className="text-button" onClick={() => setEditing(!editing)}>
        {editing ? 'Done' : 'Modify'}
      </button>
      <button type="button" className="text-button" disabled={!hasValue || state === 'accepted'}
        onClick={() => onDecide([id], 'accepted')}>Accept</button>
      <button type="button" className="text-button" disabled={!hasValue || state === 'rejected'}
        onClick={() => onDecide([id], 'rejected')}>Reject</button>
      <button type="button" className="text-button" onClick={() => onDecide([id], 'deleted')}>Delete</button>
    </div>
  </div>
}

export default function ResumeImport({ hasResume, onApply }) {
  const dialog = useRef(null)
  const request = useRef(null)
  const [review, setReview] = useState(null)
  const [decisions, setDecisions] = useState({})
  const [selection, setSelection] = useState({})
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => () => request.current?.abort(), [])

  function clearImport() {
    request.current?.abort()
    request.current = null
    setReview(null)
    setDecisions({})
    setSelection({})
    setBusy(false)
    setConfirmed(false)
    setError('')
  }

  async function chooseFile(event) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file) return
    clearImport()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    try {
      const { readResumePdf } = await import('./readResumePdf.js')
      if (controller.signal.aborted) return
      const parsed = await readResumePdf(file, controller.signal)
      if (!controller.signal.aborted) setReview(parsed)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause.message || 'The PDF could not be imported.')
    } finally {
      if (!controller.signal.aborted) {
        request.current = null
        setBusy(false)
      }
    }
  }

  function updateBlock(id, patch) {
    setReview({ ...review, blocks: review.blocks.map(block => block.id === id ? { ...block, ...patch } : block) })
  }

  function updateDetail(id, patch) {
    setReview({ ...review, details: review.details.map(detail => detail.id === id ? { ...detail, ...patch } : detail) })
  }

  function decide(ids, state) {
    setDecisions(current => ({ ...current, ...Object.fromEntries(ids.map(id => [id, state])) }))
    setSelection(current => ({ ...current, ...Object.fromEntries(ids.map(id => [id, false])) }))
    setConfirmed(false)
  }

  const ids = review ? reviewItems(review).filter(id => decisions[id] !== 'deleted') : []
  const selectedIds = ids.filter(id => selection[id])
  const accepted = ids.filter(id => decisions[id] === 'accepted').length
  const rejected = ids.filter(id => decisions[id] === 'rejected').length

  function itemProps(id, label, value) {
    return { id, label, value, state: decisions[id], selected: Boolean(selection[id]), onDecide: decide,
      onSelect: (key, checked) => setSelection(current => ({ ...current, [key]: checked })) }
  }

  function apply() {
    if (!accepted || (hasResume && !confirmed)) return
    if (onApply(acceptedResume(review, decisions))) dialog.current.close()
    else setError('The editor could not save the import. Your current draft is still open.')
  }

  return <>
    <button type="button" className="editor-action editor-action-secondary" onClick={() => dialog.current.showModal()}>
      Import PDF
    </button>
    <dialog ref={dialog} className="publish-dialog resume-import-dialog" aria-labelledby="resume-import-title" onClose={clearImport}>
      <h2 id="resume-import-title">Import a resume</h2>
      {review && <div className="resume-import-toolbar" aria-label="Import review actions">
        <p role="status">
          <strong>{accepted} of {ids.length} accepted</strong>
          <span>{selectedIds.length} selected · {ids.length - accepted - rejected} pending · {rejected} rejected</span>
        </p>
        <div className="publish-actions">
          <button type="button" className="editor-action" disabled={!selectedIds.length}
            onClick={() => decide(selectedIds, 'accepted')}>Accept selected</button>
          <button type="button" className="editor-action editor-action-secondary" disabled={accepted === ids.length}
            onClick={() => decide(ids, 'accepted')}>Accept all</button>
          <button type="button" className="editor-action editor-action-secondary" disabled={rejected === ids.length}
            onClick={() => decide(ids, 'rejected')}>Reject all</button>
        </div>
      </div>}
      <p>Choose a PDF with selectable text. The file is read on this device. Only accepted details are applied to your draft.</p>
      <label className="field">
        <span>Resume PDF</span>
        <input type="file" accept=".pdf,application/pdf" onChange={chooseFile} />
      </label>
      {busy && <p role="status">Reading PDF…</p>}
      {error && <p role="alert">{error}</p>}
      {review && <div className="resume-import-review">
        <h3>Review extracted details</h3>
        {review.warnings.map(warning => <p key={warning}>{warning}</p>)}
        <div className="field-grid">
          {contactFields.map(([key, label]) => <ReviewItem key={key} {...itemProps(key, label, review[key])}>
            <label className="field"><span>{label}</span>
              <input value={review[key]} onChange={event => setReview({ ...review, [key]: event.target.value })} />
            </label>
          </ReviewItem>)}
          {review.details.map(detail => <ReviewItem key={detail.id}
            {...itemProps(detail.id, 'Other link', [detail.value, detail.url].filter(Boolean).join('\n'))}>
            <label className="field"><span>Link label</span>
              <input value={detail.value} onChange={event => updateDetail(detail.id, { value: event.target.value })} />
            </label>
            <label className="field"><span>URL</span>
              <input type="url" value={detail.url} onChange={event => updateDetail(detail.id, { url: event.target.value })} />
            </label>
          </ReviewItem>)}
        </div>
        {review.blocks.filter(block => decisions[block.id] !== 'deleted' || blockReviewItems(block)
          .some(([id, value]) => decisions[id] !== 'deleted' && value?.trim()))
          .map(block => <details className="resume-block" key={block.id}>
          <summary>{decisions[block.id] === 'deleted' ? 'Entry details' : block.heading || 'Untitled'} <small>Heading {block.level}</small></summary>
          <div className="field-grid">
            <ReviewItem {...itemProps(block.id, 'Heading', block.heading)}>
              <label className="field"><span>Heading</span>
                <input value={block.heading} onChange={event => updateBlock(block.id, { heading: event.target.value })} />
              </label>
              <label className="field"><span>Heading level</span>
                <select value={block.level} onChange={event => updateBlock(block.id, { level: Number(event.target.value) })}>
                  {headingLevels.map(level => <option key={level} value={level}>Heading {level}</option>)}
                </select>
              </label>
            </ReviewItem>
            {block.fields.map(field => {
              const label = 'Heading ' + block.level + '.' + (field.slot + 1)
              return <ReviewItem key={field.id} {...itemProps(field.id, label, field.value)}>
                <label className="field"><span>{label}</span>
                  <input value={field.value} onChange={event => updateBlock(block.id, { fields: block.fields.map(item =>
                    item.id === field.id ? { ...item, value: event.target.value } : item) })} />
                </label>
              </ReviewItem>
            })}
            {typeof block.url === 'string' && <ReviewItem {...itemProps('link:' + block.id, 'Project link', block.url)}>
              <label className="field"><span>Project link</span>
                <input type="url" value={block.url} onChange={event => updateBlock(block.id, { url: event.target.value })} />
              </label>
            </ReviewItem>}
            <div className="full">
              <ReviewItem {...itemProps('body:' + block.id, 'Body', block.body)}>
                <label className="field"><span>Body format</span>
                  <select value={block.format} onChange={event => updateBlock(block.id, { format: event.target.value })}>
                    {Object.entries(bodyFormats).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="field"><span>Body</span>
                  <textarea rows="3" value={block.body} onChange={event => updateBlock(block.id, { body: event.target.value })} />
                </label>
              </ReviewItem>
            </div>
          </div>
        </details>)}
        {review.unplaced !== null && <ReviewItem {...itemProps('unplaced', 'Text Folio Studio couldn’t place', review.unplaced)}>
          <label className="field"><span>Unplaced text</span>
            <textarea rows="4" value={review.unplaced} onChange={event => setReview({ ...review, unplaced: event.target.value })} />
          </label>
        </ReviewItem>}
        {hasResume && accepted > 0 && <label className="resume-import-confirm">
          <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          Apply accepted changes to this draft. If you accept any resume sections, those sections replace the current resume content.
        </label>}
      </div>}
      <div className="publish-actions">
        {review && <button className="editor-action" type="button" onClick={apply}
          disabled={!accepted || (hasResume && !confirmed)}>Apply import</button>}
        <button className="text-button" type="button" onClick={() => dialog.current.close()}>Cancel</button>
      </div>
    </dialog>
  </>
}
