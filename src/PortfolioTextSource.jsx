import PortfolioSourcePicker from './PortfolioSourcePicker'
import InlineTextEditor from './InlineTextEditor.jsx'
import FormattedText from './FormattedText.jsx'
import { portfolioTarget } from './portfolioNavigation'

export default function PortfolioTextSource({ label, field, groups, onChange, rows = 3, multiline = false, target }) {
  const selected = groups.flatMap(group => group.options).find(option => option.id === field.source)
  return <div className="hero-editor-field" {...portfolioTarget(target)}>
    <PortfolioSourcePicker label={`${label} source`} selected={field.source} groups={groups}
      defaultValue="manual" defaultLabel="Type it myself" onChange={source => onChange({ ...field, source })} />
    {field.source === 'manual' ? (multiline
      ? <InlineTextEditor label={label} rows={rows} value={field.text} portfolioInput onChange={text => onChange({ ...field, text })} />
      : <label className="field"><span>{label}</span>
        <input data-portfolio-input value={field.text} onChange={event => onChange({ ...field, text: event.target.value })} />
      </label>)
      : selected && <p className="linked-portfolio-value"><FormattedText value={selected.text || 'No text in the linked field yet'} /></p>}
  </div>
}
