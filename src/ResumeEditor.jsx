import { useState } from 'react'
import { bodyFormats, headingLevels, headingStyles, newBlock, resumeCollection, resumeProjectBlocks } from './resumeModel'
import { LocalTextFormatting } from './ResumeFormatting.jsx'

export default function ResumeEditor({ blocks, styles, universal, projectSection, matchedProjects, onChange, onStyleChange }) {
  const [expanded, setExpanded] = useState({})
  const [dragged, setDragged] = useState(null)
  const projectIds = new Set([
    ...resumeProjectBlocks(blocks),
    ...resumeCollection(blocks, 'projects', projectSection, matchedProjects),
  ].map(block => block.id))

  function update(index, patch) {
    onChange(blocks.map((block, position) => position === index ? { ...block, ...patch } : block))
  }

  function updateField(index, id, patch) {
    update(index, { fields: blocks[index].fields.map(field => field.id === id ? { ...field, ...patch } : field) })
  }

  function move(index, offset) {
    const next = [...blocks]
    const [block] = next.splice(index, 1)
    next.splice(index + offset, 0, block)
    onChange(next)
  }

  function addBlock() {
    const block = newBlock()
    setExpanded(current => ({ ...current, [block.id]: true }))
    onChange([...blocks, block])
  }

  return <section className="section-order" aria-labelledby="resume-content-heading">
    <div className="subheading"><h2 id="resume-content-heading">Resume content</h2></div>
    <details className="resume-level-styles">
      <summary>Heading styles</summary>
      <div className="field-grid">
        {headingLevels.map(level => <label className="field" key={level}>
          <span>Heading {level}</span>
          <select value={styles[level] || 'default'} onChange={event => onStyleChange({ ...styles, [level]: event.target.value })}>
            {Object.entries(headingStyles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>)}
      </div>
    </details>
    <div className="resume-block-list">
      {blocks.map((block, index) => <div className="resume-block" key={block.id} style={{ '--indent': Math.min(block.level - 1, 3) }}>
        <details open={Boolean(expanded[block.id])}>
          <summary draggable
            onClick={event => {
              event.preventDefault()
              setExpanded(current => ({ ...current, [block.id]: !current[block.id] }))
            }}
            onDragStart={event => {
              event.dataTransfer.setData('text/plain', block.id)
              event.dataTransfer.effectAllowed = 'move'
              setDragged(index)
            }}
            onDragOver={event => { if (dragged !== null) event.preventDefault() }}
            onDrop={event => {
              if (dragged === null) return
              event.preventDefault()
              move(dragged, index - dragged)
              setDragged(null)
            }}
            onDragEnd={() => setDragged(null)}>
            <span>Heading {block.level}</span> {block.heading || 'Untitled'}
          </summary>
          <div className="field-grid">
            <label className="field"><span>Heading level</span>
              <select value={block.level} onChange={event => update(index, { level: Number(event.target.value) })}>
                {headingLevels.map(level => <option key={level} value={level}>Heading {level}</option>)}
              </select>
            </label>
            <label className="field full"><span>Heading {block.level} value</span>
              <input value={block.heading} onChange={event => update(index, { heading: event.target.value })} />
            </label>
            {projectIds.has(block.id) && <label className="field full"><span>Project link <small>Optional</small></span>
              <input type="url" value={block.url ?? ''} onChange={event => update(index, { url: event.target.value })} />
            </label>}
            <LocalTextFormatting label="Heading formatting" value={block.headingStyle} disabled={universal}
              onChange={headingStyle => update(index, { headingStyle })} />
            {block.fields.map((field, position) => {
              const label = `Heading ${block.level}.${position + 1}`
              return <div className="full" key={field.id}>
                <div className="resume-subfield">
                  <label className="field"><span>{label}</span>
                    <input value={field.value} onChange={event => updateField(index, field.id, { value: event.target.value })} />
                  </label>
                  <button type="button" className="text-button" aria-label={`Remove ${label.toLowerCase()}`}
                    onClick={() => update(index, { fields: block.fields.filter(item => item.id !== field.id) })}>Remove</button>
                </div>
                <LocalTextFormatting label={`${label} formatting`} value={field.style} disabled={universal}
                  onChange={style => updateField(index, field.id, { style })} />
              </div>
            })}
            <button className="add-entry" type="button" onClick={() => update(index, {
              fields: [...block.fields, { id: crypto.randomUUID(), value: '' }],
            })}>+ Add heading {block.level}.{block.fields.length + 1}</button>
            <label className="field full"><span>Body format</span>
              <select value={block.format} onChange={event => update(index, { format: event.target.value })}>
                {Object.entries(bodyFormats).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="field full"><span>{block.format === 'paragraph' ? 'Body text' : 'Body text (one item per line)'}</span>
              <textarea rows="4" value={block.body} onChange={event => update(index, { body: event.target.value })} />
              <small><code>*italic*</code> · <code>**bold**</code> · <code>***bold and italic***</code> · <code>{'\\*'}</code> for an asterisk</small>
            </label>
            <LocalTextFormatting label="Body formatting" kind="body" value={block.bodyStyle} disabled={universal}
              onChange={bodyStyle => update(index, { bodyStyle })} />
            <div className="resume-actions">
              <button type="button" className="text-button" disabled={index === 0} onClick={() => move(index, -1)}>Move up</button>
              <button type="button" className="text-button" disabled={index === blocks.length - 1} onClick={() => move(index, 1)}>Move down</button>
              <button type="button" className="text-button" onClick={() => onChange(blocks.filter(item => item.id !== block.id))}>Remove block</button>
            </div>
          </div>
        </details>
      </div>)}
    </div>
    <button className="add-entry" type="button" onClick={addBlock}>+ Add heading block</button>
  </section>
}
