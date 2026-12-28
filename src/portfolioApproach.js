import { resolvePortfolioField } from './portfolioFieldMode'
import { resumeSources } from './resumeSources'
import { impactIconIds } from './portfolioAbout'

export const approachIconIds = [...impactIconIds, 'bolt']

const defaultIcons = ['target', 'people', 'star']
const custom = text => ({ source: 'manual', text })

export function loadPortfolioApproach(saved) {
  const approach = saved?.portfolioApproach
  return {
    headline: approach?.headline ?? '',
    subtext: approach?.subtext ?? '',
    quote: approach?.quote ?? '',
    steps: Array.from({ length: 4 }, (_, index) => ({
      title: approach?.steps?.[index]?.title ?? custom(''),
      body: approach?.steps?.[index]?.body ?? custom(''),
    })),
    cards: defaultIcons.map((icon, index) => {
      const card = approach?.cards?.[index]
      return {
        id: `approach-${index + 1}`,
        icon: approachIconIds.includes(card?.icon) ? card.icon : icon,
        title: card?.title ?? custom(''),
        body: card?.body ?? custom(''),
      }
    }),
  }
}

export function resolvePortfolioApproach(profile) {
  const { headline, subtext, quote, cards, steps } = profile.portfolioApproach
  const sources = new Map(resumeSources(profile.blocks).flatMap(group =>
    group.options.map(option => [option.id, option.text]),
  ))
  const text = field => resolvePortfolioField(field, source => sources.get(source))
  return {
    headline: headline.trim(),
    subtext: subtext.trim(),
    quote: quote.trim(),
    steps: steps.map((step, index) => ({ index, title: text(step.title), body: text(step.body) }))
      .filter(step => step.title || step.body),
    cards: cards.map(card => ({
      id: card.id,
      icon: card.icon,
      title: text(card.title),
      body: text(card.body),
    })).filter(card => card.title || card.body),
  }
}
