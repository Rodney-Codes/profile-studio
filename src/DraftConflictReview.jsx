import { useId, useState } from 'react'
import { draftDifferences, mergeDraftChoices } from './draftDifferences'
import FormattedText from './FormattedText.jsx'
import { plainInlineText } from './resumeText.js'

function display(value) {
  if (value === undefined) return 'Not present'
  if (value === '') return 'Empty'
  return typeof value === 'string' ? <FormattedText value={value} />
    : JSON.stringify(value, (_, nested) => typeof nested === 'string' ? plainInlineText(nested) : nested, 2)
}

export default function DraftConflictReview({ device, drive, busy, onApply }) {
  const [position, setPosition] = useState(0)
  const [choices, setChoices] = useState({})
  const groupName = useId()
  const differences = draftDifferences(device, drive)
  const index = Math.min(position, differences.length - 1)
  const difference = differences[index]
  const remaining = differences.filter(item => !choices[item.id]).length

  function chooseAll(side) {
    setChoices(Object.fromEntries(differences.map(item => [item.id, side])))
  }

  return <div className="draft-conflict-review">
    {difference ? <>
      <p>Review each difference and choose which value to keep.</p>
      <div className="publish-actions">
        <button className="text-button" type="button" disabled={busy} onClick={() => chooseAll('device')}>Keep all from this device</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => chooseAll('drive')}>Keep all from Drive</button>
      </div>
      <div className="draft-conflict-navigation">
        <button className="text-button" type="button" disabled={busy || index === 0} onClick={() => setPosition(index - 1)}>Previous</button>
        <span role="status">Difference {index + 1} of {differences.length}</span>
        <button className="text-button" type="button" disabled={busy || index === differences.length - 1} onClick={() => setPosition(index + 1)}>Next</button>
      </div>
      <fieldset className="draft-conflict-values" disabled={busy}>
        <legend>{difference.label}</legend>
        {[['device', 'This device'], ['drive', 'Google Drive']].map(([side, label]) => <label key={side}>
          <span><input type="radio" name={groupName} checked={choices[difference.id] === side}
            onChange={() => setChoices({ ...choices, [difference.id]: side })} /> {label}</span>
          <pre>{display(difference[side])}</pre>
        </label>)}
      </fieldset>
      <p role="status">{remaining ? remaining + ' differences left to choose.' : 'All differences reviewed.'}</p>
    </> : <p>The drafts have the same content.</p>}
    <button className="editor-action" type="button" disabled={busy || remaining > 0}
      onClick={() => onApply(mergeDraftChoices(device, differences, choices))}>Save resolved draft</button>
  </div>
}
