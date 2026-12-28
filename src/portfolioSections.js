export function portfolioSections(data) {
  const { about, approach, skillsSection: skills, experience, projectsSection } = data
  const radar = skills.axes.some(axis => axis.label)
  return {
    about: Boolean(about.subtitle || about.cards.length),
    radar,
    coreSkills: Boolean(skills.description || skills.tools.length || radar),
    ribbon: skills.logos.length > 0,
    approach: Boolean(approach.headline || approach.subtext || approach.quote || approach.cards.length || approach.steps.length),
    experience: experience.length > 0,
    projects: projectsSection.projects.length > 0,
  }
}
