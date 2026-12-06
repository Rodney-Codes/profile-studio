import TextSource from './PortfolioTextSource'
import { resumeSources } from './resumeSources'
import { radarScore } from './portfolioSkills'
import PortfolioLogoEditor from './PortfolioLogoEditor'
import PortfolioSourcePicker from './PortfolioSourcePicker'
import { portfolioTarget } from './portfolioNavigation'

export default function PortfolioSkillsEditor({ profile, onChange, connections, setSource }) {
  const skills = profile.portfolioSkills
  const sourceGroups = resumeSources(profile.blocks)
  const updateAxis = (index, patch) => onChange({
    ...skills,
    axes: skills.axes.map((axis, position) => position === index ? { ...axis, ...patch } : axis),
  })

  return <details className="section-order portfolio-about-editor">
    <summary {...portfolioTarget('skills')}>Skills</summary>
    <div className="hero-editor-fields">
      <TextSource label="Section description" field={skills.description} groups={sourceGroups} target="skills/description"
        multiline onChange={description => onChange({ ...skills, description })} />
      <label className="field" {...portfolioTarget('skills/tools/heading')}><span>Skills list heading</span>
        <input value={skills.toolsHeading} onChange={event => onChange({ ...skills, toolsHeading: event.target.value })} />
      </label>
      <PortfolioSourcePicker label="Skills list source" groups={connections.groups} selected={connections.choices.tools} target="skills/tools"
        defaultStatus={connections.skillSource || 'No matching skills section yet.'}
        onChange={source => setSource('tools', source)} />
      <fieldset className="radar-editor" {...portfolioTarget('skills/radar')}>
        <legend>Radar chart</legend>
        {skills.axes.map((axis, index) => <div className="radar-editor-axis" key={index}
          {...portfolioTarget(`skills/radar/${index}`)}>
          <label className="field"><span>Skill {index + 1}</span>
            <input value={axis.label} onChange={event => updateAxis(index, { label: event.target.value })} />
          </label>
          <label className="field"><span>Value <small>0–100</small></span>
            <input type="number" min="0" max="100" step="any" value={axis.value}
              onChange={event => updateAxis(index, { value: event.target.value })}
              onBlur={event => {
                const value = event.target.value
                if (value === '' || Number(value) !== radarScore(value)) updateAxis(index, { value: radarScore(value) })
              }} />
          </label>
        </div>)}
      </fieldset>
      <PortfolioLogoEditor logos={skills.logos} onChange={logos => onChange({ ...skills, logos })}>
        <label className="field" {...portfolioTarget('skills/tech/heading')}><span>Ribbon heading</span>
          <input value={skills.ribbonHeading} onChange={event => onChange({ ...skills, ribbonHeading: event.target.value })} />
        </label>
        <TextSource label="Ribbon subtitle" field={skills.ribbonSubtitle} groups={sourceGroups} target="skills/tech/subtitle"
          multiline onChange={ribbonSubtitle => onChange({ ...skills, ribbonSubtitle })} />
      </PortfolioLogoEditor>
    </div>
  </details>
}
