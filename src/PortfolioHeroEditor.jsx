import { useState } from 'react'
import { availabilityOptions, heroBadgeOptions } from './portfolioHero'
import PortfolioTextSource from './PortfolioTextSource'
import PortfolioSourcePicker from './PortfolioSourcePicker'
import PortfolioPhotoEditor from './PortfolioPhotoEditor'
import { portfolioTarget } from './portfolioNavigation'

const fields = [
  { key: 'initials', label: 'Logo initials' },
  { key: 'displayName', label: 'Display name' },
  { key: 'headline', label: 'Headline' },
  { key: 'introduction', label: 'Introduction', multiline: true },
]

const badgeSources = {
  experience: { value: 'yearsBadge' },
  skills: { label: 'skillBadgeTop', detail: 'skillBadgeBottom' },
}

export default function PortfolioHeroEditor({ profile, onChange, connections, setSource, selection, photoStorage }) {
  const hero = profile.portfolioHero
  const { groups, choices, options, skillSource } = connections
  const automaticSkills = skillSource || 'No matching skills section yet.'
  const [badgeId, setBadgeId] = useState('experience')
  const [badgeRequest, setBadgeRequest] = useState(null)
  const requestedBadge = selection?.key.match(/^intro\/badges\/([^/]+)/)?.[1]
  if (heroBadgeOptions.some(option => option.id === requestedBadge) && badgeRequest !== selection) {
    setBadgeRequest(selection)
    setBadgeId(requestedBadge)
  }
  const badge = heroBadgeOptions.find(option => option.id === badgeId)
  const badgeValues = hero.badges[badgeId] ?? {}
  return <section className="portfolio-hero-editor" aria-label="Portfolio intro">
    <details className="section-order portfolio-intro-editor" open>
      <summary {...portfolioTarget('intro')}>Intro</summary>
      <details className="section-order" open>
        <summary>Header and introduction</summary>
        <div className="hero-editor-fields">
          {fields.map(({ key, label, multiline }) => <PortfolioTextSource key={key}
            label={label} field={hero[key]} groups={groups} multiline={multiline} rows={5} target={`intro/${key}`}
            onChange={value => onChange({ ...hero, [key]: value })} />)}
          <label className="field" {...portfolioTarget('intro/initials/style')}><span>Logo style</span>
            <select value={hero.logoStyle} onChange={event => onChange({ ...hero, logoStyle: event.target.value })}>
              <option value="plain">Plain initials</option>
              <option value="code">Code brackets</option>
            </select>
          </label>
          <PortfolioSourcePicker label="Core skills source" groups={groups} selected={choices.introSkills} target="intro/coreSkills"
            defaultStatus={automaticSkills} onChange={source => setSource('introSkills', source)} />
        </div>
      </details>
      <details className="section-order">
        <summary {...portfolioTarget('intro/contact')}>Contact buttons</summary>
        <div className="hero-editor-fields">
          <PortfolioSourcePicker label="Schedule a Call source" groups={groups} selected={choices.email} target="intro/contact/email"
            defaultStatus={options.get('resume-email').path} onChange={source => setSource('email', source)} />
          <PortfolioSourcePicker label="View Profile source" groups={groups} selected={choices.linkedin} target="intro/contact/linkedin"
            defaultStatus={options.get('resume-linkedin').path} onChange={source => setSource('linkedin', source)} />
        </div>
      </details>
      <details className="section-order">
        <summary {...portfolioTarget('intro/availability')}>Availability</summary>
        <fieldset className="hero-availability" {...portfolioTarget('intro/availability/options')}>
          <legend>Open to</legend>
          {availabilityOptions.map(({ id, label }) => <label key={id}>
            <input type="checkbox" checked={hero.availability.includes(id)} onChange={event => {
              const availability = event.target.checked
                ? [...hero.availability, id]
                : hero.availability.filter(value => value !== id)
              onChange({ ...hero, availability })
            }} />
            {label}
          </label>)}
        </fieldset>
      </details>
      <PortfolioPhotoEditor photo={hero.photo} onChange={photo => onChange({ ...hero, photo })} {...photoStorage} />
      <details className="section-order">
        <summary {...portfolioTarget('intro/badges')}>Photo badges</summary>
        <div className="hero-editor-fields">
          <div className="hero-badge-tabs" role="radiogroup" aria-label="Photo badge to edit">
            {heroBadgeOptions.map(option => <label key={option.id} {...portfolioTarget(`intro/badges/${option.id}`)}>
              <input type="radio" name="hero-badge" value={option.id} checked={badgeId === option.id}
                onChange={() => setBadgeId(option.id)} />
              <span>{option.label}</span>
            </label>)}
          </div>
          <div className="hero-editor-field">
            {badge.fields.map(([key, label, placeholder]) => {
              const sourceKey = badgeSources[badgeId]?.[key]
              const selected = choices[sourceKey]
              const automatic = badgeValues[key] !== undefined ? 'Using the custom text below.'
                : badgeId === 'experience' ? 'Calculated from the connected experience dates.' : automaticSkills
              return <div className="hero-editor-field" key={key} {...portfolioTarget(`intro/badges/${badgeId}/${key}`)}>
                {sourceKey && <PortfolioSourcePicker label={`${label} source`} groups={groups} selected={selected}
                  defaultStatus={automatic} onChange={source => setSource(sourceKey, source)} />}
                {!selected && <label className="field"><span>{label}</span>
                  <input value={badgeValues[key] ?? ''} placeholder={placeholder}
                    onChange={event => onChange({
                      ...hero, badges: { ...hero.badges, [badgeId]: { ...badgeValues, [key]: event.target.value } },
                    })} />
                </label>}
              </div>
            })}
            <button className="text-button hero-badge-reset" type="button"
              disabled={Object.keys(badgeValues).length === 0}
              onClick={() => onChange({ ...hero, badges: { ...hero.badges, [badgeId]: {} } })}>
              Restore badge defaults
            </button>
          </div>
        </div>
      </details>
    </details>
  </section>
}
