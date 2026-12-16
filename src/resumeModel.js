export const headingLevels = [1, 2, 3, 4, 5, 6]
export const headingStyles = {
  default: 'Template default',
  ruled: 'With divider',
  compact: 'Compact',
  uppercase: 'Uppercase',
}
export const bodyFormats = {
  paragraph: 'Paragraphs',
  round: 'Round bullets',
  dash: 'Dash bullets',
  numbered: 'Numbered list',
}

export function newBlock(level = 1) {
  return { id: crypto.randomUUID(), level, heading: '', fields: [], body: '', format: 'paragraph' }
}

const sectionPatterns = {
  summary: /^(?:(?:professional|career|profile)\s+)?summary$|^(?:profile|about me|objective)$/i,
  skills: /^(?:(?:technical|core)\s+)?skills$|^(?:(?:technical skills|skills|languages)\s*(?:&|and)\s*tools|tools\s*(?:&|and)\s*technologies|tech stack|(?:core )?competencies|(?:areas of )?expertise|capabilities)$/i,
  projects: /^(?:(?:featured|selected|personal|academic|key)\s+)?projects$|^(?:project work|case studies|campaigns|selected work|portfolio)$/i,
  experience: /^(?:(?:professional|work|relevant|industry|volunteer)\s+)?experience$|^(?:work|(?:work|career) history|employment(?: history)?|professional journey|internships?)$/i,
}

export function resumeSectionKind(heading) {
  const text = heading.trim().replace(/:\s*$/, '')
  return Object.keys(sectionPatterns).find(kind => sectionPatterns[kind].test(text)) ?? ''
}

function detectedSections(blocks, kind) {
  const textSection = kind === 'skills' || kind === 'summary'
  const tagged = blocks.filter(block => block.id === kind || (textSection && block.destination === kind))
  return tagged.length ? tagged : blocks.filter(block => !block.destination && resumeSectionKind(block.heading) === kind)
}

export function compileResumeSections(blocks, previous = {}) {
  const existing = new Set(blocks.map(block => block.id))
  return Object.fromEntries(Object.keys(sectionPatterns).map(kind => {
    const connected = (previous[kind] ?? []).filter(id => existing.has(id))
    return [kind, connected.length ? connected : detectedSections(blocks, kind).map(block => block.id)]
  }))
}

export function resumeSectionBlocks(blocks, kind, matchedIds) {
  if (!matchedIds?.length) return detectedSections(blocks, kind)
  const matched = new Set(matchedIds)
  return blocks.filter(block => matched.has(block.id))
}

export function resumeCollection(blocks, kind, sectionId, matchedIds) {
  if (sectionId) {
    const index = blocks.findIndex(block => block.id === sectionId)
    if (index < 0) return []
    const root = blocks[index]
    const children = []
    for (const block of blocks.slice(index + 1)) {
      if (block.level <= root.level) break
      if (block.level === root.level + 1 && block.heading.trim()) children.push(block)
    }
    return children.length ? children : root.heading.trim() ? [root] : []
  }
  const roots = new Set(resumeSectionBlocks(blocks, kind, matchedIds).map(block => block.id))
  let sectionLevel = null
  return blocks.filter(block => {
    if (roots.has(block.id)) {
      sectionLevel = block.level
      return false
    }
    if (sectionLevel !== null && block.level <= sectionLevel) sectionLevel = null
    return Boolean(block.heading.trim()) && (
      block.destination === kind || (!block.destination && sectionLevel !== null && block.level === sectionLevel + 1)
    )
  })
}

export function resumeProjectBlocks(blocks) {
  return resumeCollection(blocks, 'projects')
}

// Import the previous editor's named sections once. The document itself only knows levels and text.
export function importLegacyBlocks(profile) {
  const block = (id, level, heading, body = '', values = [], format = 'paragraph', destination, url) => ({
    id, level, heading, body, format, destination, url,
    fields: values.map((value, index) => ({ id: `${id}-${index}`, slot: index, value: value ?? '' })),
  })
  const sections = {
    summary: [block('summary', 1, 'Professional Summary', profile.summary, [], 'paragraph', 'summary')],
    experience: [
      block('experience', 1, 'Professional Experience'),
      ...profile.experience.map((item, index) => block(`job-${index}`, 2, item.title,
        item.bullets.join('\n'), [item.company, item.location, item.dates], 'round', 'experience')),
    ],
    projects: [
      block('projects', 1, 'Projects'),
      ...profile.projects.map((item, index) => block(`project-${index}`, 2, item.title,
        item.bullets.join('\n'), [item.company, item.dates], 'paragraph', 'projects', item.repoUrl)),
    ],
    education: [
      block('education', 1, 'Education'),
      ...profile.education.map((item, index) => block(`school-${index}`, 2, item.school,
        item.detail, [item.year], 'paragraph', 'education')),
    ],
    skills: [block('skills', 1, 'Technical Skills', profile.skills, ['Languages & Tools'], 'paragraph', 'skills')],
  }
  return Object.values(sections).flat()
}
