const labels = {
  name: 'Full name', linkedin: 'LinkedIn profile', blocks: 'Resume content',
  fields: 'Subheadings', details: 'Contact details', formatting: 'Resume formatting',
  resumeDesign: 'Resume template', portfolioTemplate: 'Portfolio template',
  resumeCompilation: 'Automatic section links', resumeConnections: 'Resume sources',
  portfolioHero: 'Intro', portfolioContacts: 'Portfolio contact buttons', portfolioAbout: 'About', portfolioSkills: 'Skills',
  portfolioApproach: 'Approach', portfolioExperience: 'Experience', portfolioProjects: 'Projects',
}

function title(key) {
  const text = labels[key] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function matchingItems(left, right) {
  return left.length === right.length && left.length > 0 && left.every((item, index) =>
    isRecord(item) && isRecord(right[index]) && item.id === right[index].id,
  )
}

export function draftDifferences(device, drive) {
  const differences = []

  function compare(left, right, path, names) {
    if (Object.is(left, right)) return
    if (isRecord(left) && isRecord(right)) {
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        if (path.length === 0 && key === 'blankDraft') continue
        const before = Object.hasOwn(left, key) ? left[key] : undefined
        const after = Object.hasOwn(right, key) ? right[key] : undefined
        const nextNames = key === 'text' ? names : [...names, title(key)]
        compare(before, after, [...path, key], nextNames)
      }
      return
    }
    if (Array.isArray(left) && Array.isArray(right)) {
      if (matchingItems(left, right)) {
        left.forEach((item, index) => {
          const name = item.heading || right[index].heading || 'Item ' + (index + 1)
          compare(item, right[index], [...path, index], [...names, name])
        })
        return
      }
      if (JSON.stringify(left) === JSON.stringify(right)) return
    }
    differences.push({ id: JSON.stringify(path), path, label: names.join(' / '), device: left, drive: right })
  }

  compare(device, drive, [], [])
  return differences
}

export function mergeDraftChoices(device, differences, choices) {
  const merged = structuredClone(device)
  for (const { id, path, drive } of differences) {
    if (choices[id] !== 'drive') continue
    const parent = path.slice(0, -1).reduce((object, key) => object[key], merged)
    const key = path.at(-1)
    if (drive === undefined) delete parent[key]
    else Object.defineProperty(parent, key, {
      value: structuredClone(drive), enumerable: true, configurable: true, writable: true,
    })
  }
  return merged
}
