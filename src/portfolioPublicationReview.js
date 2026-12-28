import { portfolioSections } from './portfolioSections.js'

const contactLabels = { email: 'Email', linkedin: 'LinkedIn', phone: 'Mobile number' }

function hasHiddenField(value) {
  if (!value || typeof value !== 'object') return false
  return (value.hidden === true && typeof value.source === 'string') || Object.values(value).some(hasHiddenField)
}

export function portfolioPublicationReview(profile, data, files, pdf, driveUrl) {
  const { about, coreSkills, ribbon, approach, experience, projects } = portfolioSections(data)
  const hidden = [
    ...Object.entries(contactLabels).filter(([key]) => profile.portfolioContacts[key].hidden).map(([, label]) => label),
    ...[
      ['Intro fields', profile.portfolioHero], ['About fields', profile.portfolioAbout],
      ['Skills fields', profile.portfolioSkills], ['Approach fields', profile.portfolioApproach],
      ['Project fields', profile.portfolioProjects],
    ].filter(([, settings]) => hasHiddenField(settings)).map(([label]) => label),
    ...(profile.portfolioExperience.hidden ? ['Experience'] : []),
  ]
  return {
    sections: ['Intro', about && 'About', (coreSkills || ribbon) && 'Skills',
      approach && 'Approach', experience && 'Experience', projects && 'Projects'].filter(Boolean),
    contact: Object.entries(contactLabels).filter(([key]) => data.contact[key]).map(([key, label]) => [
      label, key === 'email' ? decodeURIComponent(data.contact[key].slice('mailto:'.length)) : data.contact[key],
    ]),
    hidden,
    images: [
      ...(data.hero.photoUrl ? ['Profile photo'] : []),
      ...new Set(data.projectsSection.projects.filter(project => project.imageUrl).map(project => project.imageUrl)),
      ...new Set(data.skillsSection.logos.map(logo => logo.url)),
    ],
    fileNames: Object.keys(files),
    resume: pdf ? pdf.name : driveUrl ? 'Public Google Drive PDF link' : '',
  }
}
