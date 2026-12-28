import { resumeSources } from './resumeSources'
import { plainInlineText } from './resumeText.js'
import { resumeCollection, resumeSectionBlocks } from './resumeModel'

const collectionFields = {
  experience: [
    ['title', 'Role', 'heading'], ['company', 'Company', 0], ['location', 'Location', 1],
    ['dates', 'Date range', 2], ['body', 'Achievements', 'body'],
  ],
  projects: [
    ['title', 'Project title', 'heading'], ['company', 'Tags or skills', 0],
    ['dates', 'Date or year', 1], ['body', 'Description', 'body'], ['url', 'Project link', 'url'],
  ],
}

export function loadCollectionSettings(saved) {
  return {
    addedIds: saved?.addedIds ?? [],
    order: saved?.order ?? [],
    fields: saved?.fields ?? {},
  }
}

function connectionSourceGroups(profile) {
  const summary = resumeSectionBlocks(profile.blocks, 'summary', profile.resumeCompilation?.summary)[0]
  return [
    {
      id: 'personal-details',
      label: 'Resume contact details',
      options: [
        ['resume-name', 'Full name', profile.name],
        ['resume-first', 'First name', profile.name.trim().split(/\s+/)[0] ?? ''],
        ['resume-initials', 'Initials from full name', nameInitials(profile.name)],
        ['resume-email', 'Email', profile.email],
        ['resume-phone', 'Phone', profile.phone],
        ['resume-linkedin', 'LinkedIn profile', profile.linkedin],
        ['resume-summary', summary ? `Summary from ${summary.heading}` : 'Summary (automatic)', summary?.body],
        ...profile.details.flatMap(detail => [
          [`detail:${detail.id}:text`, detail.value || 'Optional detail', detail.value],
          [`detail:${detail.id}:url`, `${detail.value || 'Optional detail'} URL`, detail.url],
        ]),
      ].map(([id, label, text]) => ({ id, label, text: text ?? '', format: 'paragraph' })),
    },
    ...resumeSources(profile.blocks).map((group, index) => {
      const block = profile.blocks[index]
      return {
        ...group,
        options: block.url ? [...group.options, { id: `heading-url:${block.id}`, label: 'Project link', text: block.url }] : group.options,
      }
    }),
  ]
}

function nameInitials(name) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return (words.length > 1 ? words.slice(0, 2).map(word => Array.from(word)[0]).join('') : words[0]?.slice(0, 2) ?? '').toUpperCase()
}

export function makeResumeConnections(profile) {
  const choices = profile.resumeConnections ?? {}
  const groups = connectionSourceGroups(profile)
  const options = new Map(groups.flatMap(group => group.options.map(option => [option.id, { ...option, path: `${group.label} → ${option.label}` }])))
  const text = source => options.get(source)?.text.trim() ?? ''
  const skillBlocks = resumeSectionBlocks(profile.blocks, 'skills', profile.resumeCompilation?.skills)
  const skills = skillBlocks.map(block => block.body.trim()).filter(Boolean).join('\n')
  const skillSource = skillBlocks.map(block => `${block.heading || 'Untitled'} → body`).join(' + ')
  const tokens = (value = skills) => [...new Set(plainInlineText(value).split(/[,\r\n]+/).map(item => item.trim()).filter(Boolean))]

  function collection(kind) {
    if (kind === 'experience') return profile.portfolioExperience.hidden ? []
      : resumeCollection(profile.blocks, kind, '', profile.resumeCompilation?.experience)
    const linked = resumeCollection(profile.blocks, kind, choices[kind], profile.resumeCompilation?.[kind])
    const settings = profile.portfolioProjects
    const records = [...linked, ...settings.addedIds.map(id => ({ id, custom: true }))]
    if (!settings.order.length) return records

    const byId = new Map(records.map(record => [record.id, record]))
    const order = new Set(settings.order)
    return [
      ...settings.order.map(id => byId.get(id)).filter(Boolean),
      ...records.filter(record => !order.has(record.id)),
    ]
  }

  function fieldSource(block, part) {
    if (part === 'heading' || part === 'body') return JSON.stringify([block.id, part])
    if (part === 'url') return `heading-url:${block.id}`
    const field = block.fields.some(item => Number.isInteger(item.slot))
      ? block.fields.find(item => item.slot === part)
      : block.fields[part]
    return field ? JSON.stringify([block.id, 'field', field.id]) : ''
  }

  function entryFields(kind, block) {
    return collectionFields[kind].map(([key, label, part]) => {
      const id = `${kind}:${block.id}:${key}`
      const automatic = block.custom ? undefined : options.get(fieldSource(block, part))
      if (kind === 'experience') return { id, key, label, current: automatic }
      const override = profile.portfolioProjects.fields[block.id]?.[key]
      const selected = override?.source ?? choices[id] ?? (block.custom ? 'manual' : '')
      const customText = override?.text ?? ''
      const hidden = override?.hidden === true
      const current = hidden ? undefined : selected === 'manual' ? { text: customText } : selected ? options.get(selected) : automatic
      return { id, key, label, selected, current, automatic, customText, hidden }
    })
  }

  function entries(kind) {
    return collection(kind).map(block => {
      const fields = entryFields(kind, block)
      const body = fields.find(field => field.key === 'body')
      return {
        id: block.id,
        ...Object.fromEntries(fields.map(field => [field.key, field.key === 'body' ? field.current?.text ?? ''
          : plainInlineText(field.current?.text)])),
        format: body.current?.format ?? 'paragraph',
      }
    }).filter(entry => entry.title.trim())
  }

  const skillValues = {
    introSkills: tokens(choices.introSkills ? text(choices.introSkills) : skills),
    tools: tokens(choices.tools ? text(choices.tools) : skills),
    skillBadgeTop: choices.skillBadgeTop ? plainInlineText(text(choices.skillBadgeTop)) : tokens()[0] ?? '',
    skillBadgeBottom: choices.skillBadgeBottom ? plainInlineText(text(choices.skillBadgeBottom)) : tokens()[1] ?? '',
  }

  return {
    choices, groups, options, text, collection, entries, entryFields, skillSource, skillValues,
  }
}
