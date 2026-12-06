import { useState } from 'react'
import { fonts, margins, spacing, textRoles } from './resumeFormatSettings'

function NumberField({ label, value, placeholder, onChange, min, max, step, unit }) {
  return <label className="field">
    <span>{label}{unit && <small>{unit}</small>}</span>
    <input type="number" value={value ?? ''} placeholder={placeholder}
      min={min} max={max} step={step}
      onChange={event => onChange(event.target.value)}
      onBlur={event => {
        const target = event.currentTarget
        if (target.value !== '' && (target.validity.rangeUnderflow || target.validity.rangeOverflow)) {
          onChange(String(Math.min(max, Math.max(min, target.valueAsNumber))))
        }
      }} />
  </label>
}

export function TextStyleFields({ value, onChange, fallbackLabel = 'Template default' }) {
  const set = (key, next) => onChange({ ...value, [key]: next })
  return <>
    <label className="field"><span>Font</span>
      <select value={value.font ?? ''} onChange={event => set('font', event.target.value)}>
        <option value="">{fallbackLabel}</option>
        {Object.entries(fonts).map(([key, font]) => <option key={key} value={key}>{font.label}</option>)}
      </select>
    </label>
    <NumberField label="Font size" unit="pt" value={value.size} placeholder="Default" min={6} max={48} step={0.25}
      onChange={size => set('size', size)} />
    <div className="color-control">
      <label className="field"><span>Font color</span>
        <input type="color" value={value.color || '#000000'} onChange={event => set('color', event.target.value)} />
      </label>
      <button className="text-button" type="button" disabled={!value.color} onClick={() => set('color', '')}
        title={fallbackLabel}>Reset color</button>
    </div>
    {[
      ['weight', 'Weight', 'normal', 'Regular', 'bold', 'Bold'],
      ['slant', 'Style', 'normal', 'Upright', 'italic', 'Italic'],
      ['decoration', 'Underline', 'none', 'Off', 'underline', 'On'],
    ].map(([key, label, off, offLabel, on, onLabel]) => <label className="field" key={key}><span>{label}</span>
      <select value={value[key] ?? ''} onChange={event => set(key, event.target.value)}>
        <option value="">{fallbackLabel}</option>
        <option value={off}>{offLabel}</option>
        <option value={on}>{onLabel}</option>
      </select>
    </label>)}
  </>
}

export function TextFormattingFields({ value, onChange, kind, fallbackLabel }) {
  const set = (key, next) => onChange({ ...value, [key]: next })
  return <>
      <TextStyleFields value={value} onChange={onChange} fallbackLabel={fallbackLabel} />
      <NumberField label="Line height" value={value.lineHeight} placeholder="Default" min={0.8} max={3} step={0.05}
        onChange={next => set('lineHeight', next)} />
      <NumberField label="Space before" unit="pt" value={value.before} placeholder="Default" min={0} max={48} step={0.5}
        onChange={next => set('before', next)} />
      <NumberField label="Space after" unit="pt" value={value.after} placeholder="Default" min={0} max={48} step={0.5}
        onChange={next => set('after', next)} />
      {kind === 'body' && <>
        <NumberField label="Between paragraphs" unit="pt" value={value.paragraph} placeholder="Default" min={0} max={48} step={0.5}
          onChange={next => set('paragraph', next)} />
        <NumberField label="Between list items" unit="pt" value={value.listItem} placeholder="Default" min={0} max={48} step={0.5}
          onChange={next => set('listItem', next)} />
      </>}
  </>
}

export function LocalTextFormatting({ label, value = {}, onChange, disabled, kind, fallbackLabel = 'Use resume default' }) {
  return <details className="local-formatting">
    <summary>{label}{disabled && <small>Universal formatting active</small>}</summary>
    <fieldset className="field-grid" disabled={disabled} aria-label={label}>
      <TextFormattingFields value={value} onChange={onChange} kind={kind} fallbackLabel={fallbackLabel} />
    </fieldset>
  </details>
}

export default function ResumeFormatting({ value, onChange }) {
  const [selected, setSelected] = useState('name')
  const typography = value.text?.[selected] || {}

  function change(group, key, next) {
    onChange({ ...value, [group]: { ...value[group], [key]: next } })
  }

  return <details className="resume-formatting section-order">
    <summary>Resume formatting</summary>
    <label className="universal-formatting">
      <input type="checkbox" checked={Boolean(value.universal)}
        onChange={event => onChange({ ...value, universal: event.target.checked })} />
      Use universal formatting
    </label>
    <fieldset>
      <legend>Typography</legend>
      <div className="field-grid">
        <label className="field full"><span>Text to format</span>
          <select value={selected} onChange={event => setSelected(event.target.value)}>
            {textRoles.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <TextStyleFields value={typography} onChange={next => change('text', selected, next)} />
      </div>
    </fieldset>
    <fieldset>
      <legend>Page margins</legend>
      <div className="field-grid">
        {margins.map(({ id, label, value: initial }) => <NumberField key={id} label={label} unit="in"
          value={value.margins?.[id]} placeholder={initial} min={0} max={2} step={0.05}
          onChange={next => change('margins', id, next)} />)}
      </div>
    </fieldset>
    <fieldset>
      <legend>Spacing</legend>
      <div className="field-grid">
        {spacing.map(({ id, label, value: initial, min = 0, max = 48, step = 0.5 }) =>
          <NumberField key={id} label={label} unit={id === 'lineHeight' ? '' : 'pt'} value={value.spacing?.[id]}
            placeholder={id === 'lineHeight' ? initial : 'Default'} min={min} max={max} step={step}
            onChange={next => change('spacing', id, next)} />)}
      </div>
    </fieldset>
    <button className="text-button" type="button" onClick={() => onChange(value.universal ? { universal: true } : {})}>Reset universal settings</button>
  </details>
}
