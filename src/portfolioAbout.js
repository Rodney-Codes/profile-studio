import { resolvePortfolioField } from './portfolioFieldMode'
import { resumeSources } from './resumeSources'

const defaultIconIds = ['chart', 'database', 'server', 'trend', 'code', 'check']
export const impactIconIds = [...defaultIconIds, 'target', 'people', 'star']
const custom = text => ({ source: 'manual', text })

export function loadPortfolioAbout(saved) {
  const about = saved?.portfolioAbout
  return {
    subtitle: about?.subtitle ?? custom(''),
    cards: defaultIconIds.map((icon, index) => {
      const card = about?.cards?.[index]
      const fallbackIcon = ['database', 'server', 'code'].includes(icon) ? 'star' : icon
      return {
        id: `impact-${index + 1}`,
        icon: impactIconIds.includes(card?.icon) ? card.icon : fallbackIcon,
        value: card?.value ?? custom(''),
        title: card?.title ?? custom(''),
        description: card?.description ?? custom(''),
      }
    }),
  }
}

export function resolvePortfolioAbout(profile) {
  const { subtitle, cards } = profile.portfolioAbout
  const sources = new Map(resumeSources(profile.blocks).flatMap(group => group.options.map(option => [option.id, option.text])))
  const text = field => resolvePortfolioField(field, source => sources.get(source))
  return {
    subtitle: text(subtitle),
    cards: cards.map(card => ({
      id: card.id,
      icon: card.icon,
      value: text(card.value),
      title: text(card.title),
      description: text(card.description),
    })).filter(card => card.value || card.title || card.description),
  }
}
