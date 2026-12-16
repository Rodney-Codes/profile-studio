import { resumeSources } from './resumeSources'
import { impactIcons } from './impactIcons'
import TextSource from './PortfolioTextSource'
import { portfolioTarget } from './portfolioNavigation'

export default function PortfolioAboutEditor({ profile, onChange }) {
  const about = profile.portfolioAbout
  const groups = resumeSources(profile.blocks)
  const updateCard = (id, patch) => onChange({
    ...about,
    cards: about.cards.map(card => card.id === id ? { ...card, ...patch } : card),
  })

  return <details className="section-order portfolio-about-editor">
    <summary {...portfolioTarget('about')}>About</summary>
    <div className="hero-editor-fields">
      <TextSource label="Section subtitle" field={about.subtitle} groups={groups} target="about/subtitle" multiline
        onChange={subtitle => onChange({ ...about, subtitle })} />
      {about.cards.map((card, index) => {
        const { Icon, color } = impactIcons[card.icon]
        const target = `about/${card.id}`
        return <details className="resume-block" key={card.id}>
          <summary {...portfolioTarget(target)}>Card {index + 1}</summary>
          <div className="hero-editor-fields">
            <div className="impact-icon-picker" {...portfolioTarget(`${target}/icon`)}>
              <span className="impact-icon-sample" style={{ backgroundColor: color }} aria-hidden="true"><Icon size={18} /></span>
              <label className="field"><span>Icon</span>
                <select value={card.icon} onChange={event => updateCard(card.id, { icon: event.target.value })}>
                  {Object.entries(impactIcons).map(([id, preset]) => <option key={id} value={id}>{preset.label}</option>)}
                </select>
              </label>
            </div>
            <TextSource label="Metric value" field={card.value} groups={groups} target={`${target}/value`} onChange={value => updateCard(card.id, { value })} />
            <TextSource label="Subtext" field={card.title} groups={groups} target={`${target}/title`} onChange={title => updateCard(card.id, { title })} />
            <TextSource label="Card body" field={card.description} groups={groups} target={`${target}/body`} multiline
              onChange={description => updateCard(card.id, { description })} />
          </div>
        </details>
      })}
    </div>
  </details>
}
