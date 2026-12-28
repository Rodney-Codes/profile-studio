import { resolvePortfolioField } from './portfolioFieldMode'
import { resumeSources } from './resumeSources'
import { publicHttpUrl } from './publicHttpUrl'
import { loadCollectionSettings } from './resumeConnections'

export function loadPortfolioProjects(saved) {
  const settings = saved?.portfolioProjects
  return {
    ...loadCollectionSettings(settings),
    subtitle: settings?.subtitle ?? { source: 'manual', text: '' },
    imageLinks: Array.isArray(settings?.imageLinks) ? settings.imageLinks : [],
  }
}

export function projectImages(imageLinks) {
  return imageLinks.flatMap(link => {
    const url = publicHttpUrl(link.url)
    return url ? [{ id: link.id, url }] : []
  })
}

export function projectImageAt(images, projectIndex) {
  return images.length ? images[projectIndex % images.length] : undefined
}

export function resolvePortfolioProjects(profile, connections) {
  const { subtitle, imageLinks } = profile.portfolioProjects
  const source = resumeSources(profile.blocks).flatMap(group => group.options).find(option => option.id === subtitle.source)
  const images = projectImages(imageLinks)
  return {
    subtitle: resolvePortfolioField(subtitle, () => source?.text),
    projects: connections.entries('projects').map(({ url, ...entry }, index) => {
      const image = projectImageAt(images, index)
      return {
        ...entry,
        repoUrl: publicHttpUrl(url),
        imageUrl: image?.url ?? '',
        imageId: image?.id,
      }
    }),
  }
}
