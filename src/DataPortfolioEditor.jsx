import { useLayoutEffect, useRef } from 'react'
import PortfolioHeroEditor from './PortfolioHeroEditor'
import PortfolioAboutEditor from './PortfolioAboutEditor'
import PortfolioSkillsEditor from './PortfolioSkillsEditor'
import PortfolioApproachEditor from './PortfolioApproachEditor'
import PortfolioProjectsEditor from './PortfolioProjectsEditor'
import { makeResumeConnections } from './resumeConnections'
import { findPortfolioTarget, highlightPortfolioTarget, portfolioTarget, portfolioTargetSelector } from './portfolioNavigation'

export default function DataPortfolioEditor({ profile, update, selection, onSelect, photoStorage }) {
  const editor = useRef(null)
  const connections = makeResumeConnections(profile)
  const setSource = (key, source) => update('resumeConnections', { ...connections.choices, [key]: source })

  useLayoutEffect(() => {
    if (!selection) return
    const panel = editor.current
    const target = findPortfolioTarget(panel, selection.key)
    if (!target) return
    let disclosure = target.closest('details')
    while (disclosure && panel.contains(disclosure)) {
      disclosure.open = true
      disclosure = disclosure.parentElement.closest('details')
    }
    highlightPortfolioTarget(panel, target)
    const control = target.matches('summary') ? target : target.querySelector('[data-portfolio-input]')
      ?? target.querySelector('textarea, input, select, button')
    control?.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [selection])

  return <div ref={editor} onClick={event => {
    const target = event.target.closest(portfolioTargetSelector)
    if (!target || !editor.current.contains(target)) return
    highlightPortfolioTarget(editor.current, target)
    onSelect(target.dataset.portfolioTarget)
  }}>
    <PortfolioHeroEditor profile={profile} connections={connections} setSource={setSource}
      onChange={value => update('portfolioHero', value)} onContactsChange={value => update('portfolioContacts', value)}
      selection={selection} photoStorage={photoStorage} />
    <PortfolioAboutEditor profile={profile} onChange={value => update('portfolioAbout', value)} />
    <PortfolioSkillsEditor profile={profile} connections={connections} setSource={setSource}
      onChange={value => update('portfolioSkills', value)} />
    <PortfolioApproachEditor profile={profile} onChange={value => update('portfolioApproach', value)} />
    <details className="section-order portfolio-about-editor">
      <summary {...portfolioTarget('experience')}>Experience</summary>
      <label className="field"><span>Experience visibility</span>
        <select value={profile.portfolioExperience.hidden ? 'hidden' : 'linked'}
          onChange={event => update('portfolioExperience', { hidden: event.target.value === 'hidden' })}>
          <option value="linked">Linked</option>
          <option value="hidden">Hidden</option>
        </select>
      </label>
    </details>
    <PortfolioProjectsEditor profile={profile} connections={connections} setSource={setSource} selection={selection}
      onChange={value => update('portfolioProjects', value)} />
  </div>
}
