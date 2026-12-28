import { resolvePortfolioField } from './portfolioFieldMode'
import { publicHttpUrl } from './publicHttpUrl'
import { plainInlineText } from './resumeText.js'

export const availabilityOptions = [
  { id: 'part-time', label: 'Part-time' },
  { id: 'full-time', label: 'Full-time' },
  { id: 'freelance', label: 'Freelance' },
]
const availabilityList = new Intl.ListFormat('en-US', { style: 'long', type: 'conjunction' })
export const photoSize = { min: 50, max: 160, default: 100 }
export const photoPlacement = {
  offsetX: { label: 'Horizontal position', min: -50, max: 50, default: 0, unit: '%' },
  offsetY: { label: 'Vertical position', min: -50, max: 50, default: 0, unit: '%' },
  rotation: { label: 'Rotation', min: -180, max: 180, default: 0, unit: '°' },
}

function photoAdjustment(value, range) {
  return Number.isFinite(value) ? Math.round(Math.min(range.max, Math.max(range.min, value))) : range.default
}
export const heroBadgeOptions = [
  { id: 'experience', label: 'Experience', fields: [
    ['value', 'Badge value', 'Calculated from resume dates'],
    ['label', 'Top line', 'Years'],
    ['detail', 'Bottom line', 'Experience'],
  ] },
  { id: 'projects', label: 'Projects', fields: [
    ['value', 'Badge value', 'Project count'],
    ['label', 'Top line', 'Projects'],
    ['detail', 'Bottom line', 'Delivered'],
  ] },
  { id: 'skills', label: 'Skills', fields: [
    ['label', 'Top line', 'First skill from resume'],
    ['detail', 'Bottom line', 'Second skill from resume'],
  ] },
]

function drivePhotoReference(value) {
  return /^[\w-]{1,160}$/.test(value?.id ?? '') && typeof value.version === 'string'
    ? { id: value.id, version: value.version } : null
}

export function loadPortfolioHero(saved, profile) {
  const name = profile.name.trim().split(/\s+/)[0] ?? ''
  const intro = profile.blocks.find(block => block.destination === 'summary')?.body ?? ''
  const hero = saved?.portfolioHero
  const photo = hero?.photo
  const originalUpload = drivePhotoReference(photo?.upload)
  const upload = originalUpload && { ...originalUpload,
    ...(typeof photo.upload.transparent === 'boolean' && { transparent: photo.upload.transparent }),
  }
  const driveCutout = drivePhotoReference(photo?.driveCutout)
  return {
    displayName: hero?.displayName ?? (profile.blankDraft ? { source: 'resume-first', text: '' } : { source: 'manual', text: name }),
    initials: hero?.initials ?? { source: 'resume-initials', text: '' },
    logoStyle: hero?.logoStyle ?? (profile.blankDraft ? 'plain' : 'code'),
    headline: hero?.headline ?? { source: 'manual', text: saved?.role ?? '' },
    introduction: hero?.introduction ?? (profile.blankDraft ? { source: 'resume-summary', text: '' } : { source: 'manual', text: intro }),
    badges: hero?.badges ?? {},
    availability: hero?.availability ?? (profile.blankDraft ? [] : ['full-time', 'freelance']),
    photo: {
      source: ['url', 'drive'].includes(photo?.source) ? photo.source : 'none',
      url: photo?.url ?? '',
      cutout: /^data:image\/(webp|png);base64,[a-z\d+/]+=*$/i.test(photo?.cutout ?? '') ? photo.cutout : '',
      ...(photo?.width !== undefined && { width: photoAdjustment(photo.width, photoSize) }),
      ...(photo?.height !== undefined && { height: photoAdjustment(photo.height, photoSize) }),
      ...(photo?.offsetX !== undefined && { offsetX: photoAdjustment(photo.offsetX, photoPlacement.offsetX) }),
      ...(photo?.offsetY !== undefined && { offsetY: photoAdjustment(photo.offsetY, photoPlacement.offsetY) }),
      ...(photo?.rotation !== undefined && { rotation: photoAdjustment(photo.rotation, photoPlacement.rotation) }),
      ...(upload && { upload }),
      ...(driveCutout && { driveCutout }),
    },
  }
}

export function resolvePortfolioHero(profile, connections, uploadedPortrait = '') {
  const hero = profile.portfolioHero
  const text = field => resolvePortfolioField(field, connections.text)
  const photo = hero.photo
  const availability = availabilityOptions.filter(option => hero.availability.includes(option.id)).map(option => option.id)
  const image = photo.source === 'url' ? publicHttpUrl(photo.url) : ''
  const badges = Object.fromEntries(heroBadgeOptions
    .filter(({ id }) => id !== 'experience' || connections.entries('experience').length)
    .map(({ id, fields }) => [id, Object.fromEntries(fields.flatMap(([key]) => {
      const value = hero.badges[id]?.[key]
      return typeof value === 'string' ? [[key, value]] : []
    }))]))
  if (badges.experience && connections.choices.yearsBadge) {
    badges.experience.value = plainInlineText(connections.text(connections.choices.yearsBadge))
  }
  return {
    displayName: plainInlineText(text(hero.displayName)),
    initials: plainInlineText(text(hero.initials)),
    logoStyle: hero.logoStyle,
    headline: text(hero.headline),
    introduction: text(hero.introduction),
    badges: {
      ...badges,
      skills: {
        label: connections.skillValues.skillBadgeTop,
        detail: connections.skillValues.skillBadgeBottom
          ? `${connections.skillValues.skillBadgeBottom}${profile.blankDraft ? '' : ' Expert'}` : '',
        ...badges.skills,
        ...(connections.choices.skillBadgeTop ? { label: connections.skillValues.skillBadgeTop } : {}),
        ...(connections.choices.skillBadgeBottom ? { detail: connections.skillValues.skillBadgeBottom } : {}),
      },
    },
    coreSkills: connections.skillValues.introSkills,
    availability: availabilityList.format(availability),
    photoUrl: photo.source === 'drive' ? uploadedPortrait : image ? photo.cutout || image : '',
    photoWidth: photoAdjustment(photo.width, photoSize),
    photoHeight: photoAdjustment(photo.height, photoSize),
    photoOffsetX: photoAdjustment(photo.offsetX, photoPlacement.offsetX),
    photoOffsetY: photoAdjustment(photo.offsetY, photoPlacement.offsetY),
    photoRotation: photoAdjustment(photo.rotation, photoPlacement.rotation),
    photoIsCutout: Boolean(photo.source === 'drive' ? photo.driveCutout || photo.upload?.transparent : image && photo.cutout),
  }
}
