import PortfolioSourcePicker from './PortfolioSourcePicker'
import InlineTextEditor from './InlineTextEditor.jsx'
import FormattedText from './FormattedText.jsx'
import { portfolioTarget } from './portfolioNavigation'
import { changePortfolioFieldMode } from './portfolioFieldMode'
import { plainInlineText } from './resumeText'

export default function PortfolioTextSource({ label, field, groups, onChange, rows = 3, multiline = false, target }) {
  const linked = source => groups.flatMap(group => group.options).find(option => option.id === source)?.text
  const selected = linked(field.source)
  const mode = field.hidden ? 'hidden' : field.source
  return <div className="hero-editor-field" {...portfolioTarget(target)}>
    <PortfolioSourcePicker label={`${label} source`} selected={mode} groups={groups} allowHidden
      defaultValue="manual" defaultLabel="Custom" onChange={selection => {
        const next = changePortfolioFieldMode(field, selection, linked, multiline,
          () => window.confirm(`Replace the custom ${label.toLowerCase()} with the current resume value?`))
        if (next !== field) onChange(next)
      }} />
    {mode === 'manual' ? (multiline
      ? <InlineTextEditor label={label} rows={rows} value={field.text} portfolioInput onChange={text => onChange({ ...field, text })} />
      : <label className="field"><span>{label}</span>
        <input data-portfolio-input value={field.text} onChange={event => onChange({ ...field, text: event.target.value })} />
      </label>)
      : mode !== 'hidden' && <p className="linked-portfolio-value">{selected
        ? multiline ? <FormattedText value={selected} /> : plainInlineText(selected)
        : 'No text in the linked field yet'}</p>}
  </div>
}
