import { resolvePortfolioField } from './portfolioFieldMode'
import { resumeSources } from './resumeSources'
import { loadPortfolioLogos } from './portfolioLogos'

export function loadPortfolioSkills(saved) {
  const skills = saved?.portfolioSkills
  return {
    description: skills?.description ?? { source: 'manual', text: '' },
    toolsHeading: skills?.toolsHeading ?? 'Skills & Tools',
    ribbonHeading: skills?.ribbonHeading ?? 'Tools I Use',
    ribbonSubtitle: skills?.ribbonSubtitle ?? { source: 'manual', text: '' },
    logos: loadPortfolioLogos(skills?.logos),
    axes: Array.from({ length: 6 }, (_, index) => ({
      label: skills?.axes?.[index]?.label ?? '',
      value: skills?.axes?.[index]?.value ?? 0,
    })),
  }
}

export function radarScore(value) {
  const score = Number(value)
  return Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : 0
}

export function resolvePortfolioSkills(profile, connections) {
  const { description, toolsHeading, ribbonHeading, ribbonSubtitle, axes, logos } = profile.portfolioSkills
  const sources = new Map(resumeSources(profile.blocks).flatMap(group => group.options.map(option => [option.id, option.text])))
  const resolve = field => resolvePortfolioField(field, source => sources.get(source))
  return {
    description: resolve(description),
    toolsHeading: toolsHeading.trim(),
    ribbonHeading: ribbonHeading.trim(),
    ribbonSubtitle: resolve(ribbonSubtitle),
    tools: connections.skillValues.tools,
    axes: axes.map(axis => ({ label: axis.label.trim(), value: radarScore(axis.value) })),
    logos,
  }
}
