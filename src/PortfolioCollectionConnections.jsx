import { useLayoutEffect, useRef, useState } from 'react'
import PortfolioSourcePicker from './PortfolioSourcePicker'
import InlineTextEditor from './InlineTextEditor.jsx'
import { resumeSectionBlocks } from './resumeModel'
import { sourceLabel } from './resumeSources'
import { portfolioTarget } from './portfolioNavigation'
import { changePortfolioFieldMode } from './portfolioFieldMode'
import FormattedText from './FormattedText'

function EntryConnections({ kind, block, connections, selection, title, actions, added }) {
  const [open, setOpen] = useState(added)
  const disclosure = useRef(null)
  const target = `${kind}/${block.id}`
  const revealField = selection?.key.startsWith(`${target}/`)

  useLayoutEffect(() => {
    if (!added) return
    disclosure.current.open = true
    disclosure.current.querySelector('[data-portfolio-input]')?.focus()
  }, [added])

  return <details ref={disclosure} className="resume-block" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary {...portfolioTarget(target)}>{title}</summary>
    {(open || revealField) && <div className="hero-editor-fields">
      <div className="collection-entry-actions">
        <button className="text-button" type="button" aria-label={`Move ${title} up`}
          disabled={!actions.canMoveUp} onClick={() => actions.move(-1)}>Move up</button>
        <button className="text-button" type="button" aria-label={`Move ${title} down`}
          disabled={!actions.canMoveDown} onClick={() => actions.move(1)}>Move down</button>
        {block.custom && <button className="text-button" type="button" onClick={actions.remove}>Remove entry</button>}
      </div>
      {connections.entryFields(kind, block).map(field => <div className="hero-editor-field" key={field.id}
        {...portfolioTarget(`${target}/${field.key}`)}>
        <PortfolioSourcePicker label={field.label} selected={field.hidden ? 'hidden' : field.selected} groups={connections.groups}
          defaultLabel={block.custom ? 'No source' : 'Linked automatically'} allowCustom allowHidden
          defaultStatus={field.automatic ? sourceLabel(field.automatic) : block.custom ? '' : 'No matching field in this entry.'}
          onChange={selection => {
            const current = { source: field.selected, text: field.customText, hidden: field.hidden }
            const next = changePortfolioFieldMode(current, selection,
              source => source ? connections.text(source) : field.automatic?.text,
              field.key === 'body', () => window.confirm(`Replace the custom ${field.label.toLowerCase()} with the current resume value?`))
            if (next !== current) actions.setField(field.key, next)
          }} />
        {!field.hidden && field.selected === 'manual' && (field.key === 'body'
          ? <InlineTextEditor label={`${field.label} text`} value={field.customText} portfolioInput
            onChange={text => actions.setField(field.key, { source: 'manual', text })} />
          : <label className="field"><span>{field.key === 'url' ? 'Project URL' : `${field.label} text`}</span>
            <input data-portfolio-input type={field.key === 'url' ? 'url' : 'text'} value={field.customText}
              onChange={event => actions.setField(field.key, { source: 'manual', text: event.target.value })} />
          </label>)}
        {!field.hidden && field.selected !== 'manual' && field.current?.text &&
          <p className="linked-portfolio-value"><FormattedText value={field.current.text} /></p>}
      </div>)}
    </div>}
  </details>
}

export default function PortfolioCollectionConnections({ kind, profile, connections, setSource, selection, onChange }) {
  const [addedId, setAddedId] = useState(null)
  const settings = profile.portfolioProjects
  const selected = connections.choices[kind]
  const entries = connections.collection(kind)
  const sectionNames = selected ? profile.blocks.find(block => block.id === selected)?.heading
    : resumeSectionBlocks(profile.blocks, kind, profile.resumeCompilation?.[kind]).map(block => block.heading).join(' + ')
  const options = profile.blocks.filter(block => block.heading.trim() || block.id === selected).map(block => ({
    id: block.id, label: `Heading ${block.level}`, text: block.heading,
  }))
  const count = connections.entries(kind).length

  function addEntry() {
    const id = crypto.randomUUID()
    if (onChange({ ...settings, addedIds: [...settings.addedIds, id] })) setAddedId(id)
  }

  function entryActions(id, index) {
    return {
      canMoveUp: index > 0,
      canMoveDown: index < entries.length - 1,
      move(offset) {
        const order = entries.map(entry => entry.id)
        const [entryId] = order.splice(index, 1)
        order.splice(index + offset, 0, entryId)
        onChange({ ...settings, order })
      },
      remove() {
        const fields = { ...settings.fields }
        delete fields[id]
        onChange({
          ...settings, fields, addedIds: settings.addedIds.filter(entryId => entryId !== id),
          order: settings.order.filter(entryId => entryId !== id),
        })
      },
      setField(key, field) {
        onChange({ ...settings, fields: {
          ...settings.fields,
          [id]: { ...settings.fields[id], [key]: field },
        } })
      },
    }
  }

  return <div className="hero-editor-fields">
    <PortfolioSourcePicker label="Resume section" selected={selected} target={`${kind}/source`}
      groups={[{ id: 'resume-headings', label: 'Resume headings', options }]}
      defaultStatus={sectionNames || 'No matching resume section yet.'}
      onChange={source => setSource(kind, source)} />
    <p className="connection-source">{count
      ? `${count} ${count === 1 ? 'entry' : 'entries'} shown on the portfolio.`
      : 'This section is hidden until an entry has a title.'}</p>
    {entries.map((block, index) => <EntryConnections key={block.id} kind={kind} block={block}
      title={`Project ${index + 1}`} actions={entryActions(block.id, index)} added={block.id === addedId}
      connections={connections} selection={selection} />)}
    <div className="collection-entry-actions">
      <button className="add-entry" type="button" onClick={addEntry}>+ Add project</button>
      {settings.order.length > 0 && <button className="text-button" type="button"
        onClick={() => onChange({ ...settings, order: [] })}>Use resume order</button>}
    </div>
  </div>
}
