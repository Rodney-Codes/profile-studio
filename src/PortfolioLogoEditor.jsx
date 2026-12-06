import { useLayoutEffect, useRef, useState } from 'react'
import { Pencil, X } from 'lucide-react'
import { logoLabel, logoUrl } from './portfolioLogos'
import { portfolioTarget } from './portfolioNavigation'

export default function PortfolioLogoEditor({ logos, onChange, children }) {
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const input = useRef(null)

  useLayoutEffect(() => {
    if (editing !== null) {
      input.current?.focus()
      input.current?.select()
    }
  }, [editing])

  function reset() {
    setDraft('')
    setEditing(null)
    setError('')
  }

  function edit(logo) {
    setDraft(logo.url)
    setEditing(logo.id)
    setError('')
    if (editing === logo.id) {
      input.current?.focus()
      input.current?.select()
    }
  }

  function submit(event) {
    event.preventDefault()
    const url = logoUrl(draft)
    if (!url) {
      setError('Enter a direct image URL starting with https:// or http://.')
      return
    }
    const next = editing === null
      ? [...logos, { id: crypto.randomUUID(), url }]
      : logos.map(logo => logo.id === editing ? { ...logo, url } : logo)
    if (onChange(next)) {
      reset()
      input.current?.focus()
    }
  }

  return <details className="tech-ribbon-editor">
    <summary {...portfolioTarget('skills/tech')}>Tool logos</summary>
    <div className="hero-editor-fields">
      {children}
      <form className="logo-url-form" {...portfolioTarget('skills/tech/logos')} onSubmit={submit}>
        <label className="field">
          <span>{editing === null ? 'Icon image URL' : 'Edit icon image URL'}</span>
          <input ref={input} inputMode="url" placeholder="https://example.com/icon.svg" value={draft}
            aria-invalid={Boolean(error)} aria-describedby={error ? 'logo-url-error' : undefined}
            onChange={event => { setDraft(event.target.value); setError('') }}
            onKeyDown={event => {
              if (event.key === 'Escape' && editing !== null) {
                event.preventDefault()
                reset()
              }
            }} />
        </label>
        <button className="logo-submit" type="submit">{editing === null ? 'Add' : 'Save'}</button>
        {editing !== null && <button className="text-button" type="button" onClick={reset}>Cancel</button>}
      </form>
      {error && <p className="hero-photo-error" id="logo-url-error" role="alert">{error}</p>}
      <ul className="logo-chips" aria-label="Saved icons">
        {logos.map(logo => {
          const label = logoLabel(logo.url)
          return <li className="logo-chip" key={logo.id} {...portfolioTarget(`skills/tech/logos/${logo.id}`)} onDoubleClick={() => edit(logo)}>
            <span className="logo-chip-label" title={logo.url}>{label}</span>
            <button type="button" title="Edit URL" aria-label={`Edit ${label} icon`} onClick={() => edit(logo)}><Pencil size={12} aria-hidden="true" /></button>
            <button type="button" title="Remove icon" aria-label={`Remove ${label} icon`} onClick={() => {
              if (onChange(logos.filter(item => item.id !== logo.id)) && editing === logo.id) reset()
            }}><X size={14} aria-hidden="true" /></button>
          </li>
        })}
      </ul>
    </div>
  </details>
}
