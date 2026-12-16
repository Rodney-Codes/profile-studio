import TextSource from './PortfolioTextSource'
import InlineTextEditor from './InlineTextEditor.jsx'
import { resumeSources } from './resumeSources'
import { approachIcons } from './approachIcons'
import { portfolioTarget } from './portfolioNavigation'

export default function PortfolioApproachEditor({ profile, onChange }) {
  const approach = profile.portfolioApproach
  const groups = resumeSources(profile.blocks)
  const updateCard = (id, patch) => onChange({
    ...approach,
    cards: approach.cards.map(card => card.id === id ? { ...card, ...patch } : card),
  })
  const updateStep = (index, patch) => onChange({
    ...approach, steps: approach.steps.map((step, position) => position === index ? { ...step, ...patch } : step),
  })

  return <details className="section-order portfolio-about-editor">
    <summary {...portfolioTarget('approach')}>Approach</summary>
    <div className="hero-editor-fields">
      <label className="field" {...portfolioTarget('approach/headline')}><span>Headline</span>
        <input value={approach.headline} onChange={event => onChange({ ...approach, headline: event.target.value })} />
      </label>
      <div {...portfolioTarget('approach/subtext')}>
        <InlineTextEditor label="Subtext" rows={2} value={approach.subtext} portfolioInput
          onChange={subtext => onChange({ ...approach, subtext })} />
      </div>
      {approach.cards.map((card, index) => {
        const { Icon, color } = approachIcons[card.icon]
        const target = `approach/${card.id}`
        return <details className="resume-block" key={card.id}>
          <summary {...portfolioTarget(target)}>Card {index + 1}</summary>
          <div className="hero-editor-fields">
            <div className="impact-icon-picker" {...portfolioTarget(`${target}/icon`)}>
              <span className="impact-icon-sample" style={{ backgroundColor: color }} aria-hidden="true"><Icon size={18} /></span>
              <label className="field"><span>Icon</span>
                <select value={card.icon} onChange={event => updateCard(card.id, { icon: event.target.value })}>
                  {Object.entries(approachIcons).map(([id, preset]) => <option key={id} value={id}>{preset.label}</option>)}
                </select>
              </label>
            </div>
            <TextSource label="Card title" field={card.title} groups={groups} target={`${target}/title`}
              onChange={title => updateCard(card.id, { title })} />
            <TextSource label="Card body" field={card.body} groups={groups} target={`${target}/body`} multiline
              onChange={body => updateCard(card.id, { body })} />
          </div>
        </details>
      })}
      <details className="resume-block">
        <summary {...portfolioTarget('approach/steps')}>My Approach steps</summary>
        <div className="hero-editor-fields">
          {approach.steps.map((step, index) => {
            const target = `approach/steps/${index}`
            return <details className="resume-block" key={index}>
              <summary {...portfolioTarget(target)}>Step {index + 1}</summary>
              <div className="hero-editor-fields">
                <TextSource label="Step title" field={step.title} groups={groups} target={`${target}/title`}
                  onChange={title => updateStep(index, { title })} />
                <TextSource label="Step description" field={step.body} groups={groups} target={`${target}/body`}
                  multiline onChange={body => updateStep(index, { body })} />
              </div>
            </details>
          })}
        </div>
      </details>
      <div {...portfolioTarget('approach/quote')}>
        <InlineTextEditor label="Closing quote" rows={2} value={approach.quote} portfolioInput
          onChange={quote => onChange({ ...approach, quote })} />
      </div>
    </div>
  </details>
}
