import { useId } from 'react'
import { sourceLabel } from './resumeSources'
import { portfolioTarget } from './portfolioNavigation'

export default function PortfolioSourcePicker({
  label, selected, groups, onChange, defaultValue = '', defaultLabel = 'Automatic', defaultStatus, target, allowCustom, allowHidden,
}) {
  const id = useId()
  const value = selected ?? defaultValue
  const currentGroup = groups.find(group => group.options.some(option => option.id === value))
  const custom = allowCustom && value === 'manual'
  const hidden = allowHidden && value === 'hidden'
  const status = hidden ? '' : value === defaultValue ? defaultStatus
    : custom ? '' : currentGroup ? (defaultStatus !== undefined ? `From ${currentGroup.label}` : '')
      : 'Choose a new resume source.'

  return <div className="field connection-picker" {...portfolioTarget(target)}>
    <label htmlFor={id}>{label}</label>
    <select id={id} value={value} aria-describedby={status ? `${id}-status` : undefined}
      onChange={event => onChange(event.target.value)}>
      <option value={defaultValue}>{defaultLabel}</option>
      {allowCustom && <option value="manual">Custom</option>}
      {allowHidden && <option value="hidden">Hidden</option>}
      {value !== defaultValue && !custom && !hidden && !currentGroup && <option value={value} disabled>Linked field was removed</option>}
      {groups.map(group => <optgroup key={group.id} label={allowHidden ? `Linked · ${group.label}` : group.label}>
        {group.options.map(option => <option key={option.id} value={option.id}>{sourceLabel(option)}</option>)}
      </optgroup>)}
    </select>
    {status && <small className="connection-source" id={`${id}-status`}>{status}</small>}
  </div>
}
