import { headingLevels } from './resumeModel'

export const fonts = {
  helvetica: { label: 'Helvetica / Arial', css: 'Helvetica, Arial, sans-serif' },
  calibri: { label: 'Calibri', css: 'Calibri, "Segoe UI", sans-serif' },
  georgia: { label: 'Georgia', css: 'Georgia, serif' },
  times: { label: 'Times New Roman', css: '"Times New Roman", Times, serif' },
  palatino: { label: 'Palatino', css: '"Palatino Linotype", Palatino, Georgia, serif' },
  courier: { label: 'Courier New', css: '"Courier New", Courier, monospace' },
}

export const textRoles = [
  { id: 'name', label: 'Name', selector: 'body > header > h1' },
  { id: 'contact', label: 'Contact details', selector: 'body > header > .resume-contact' },
  ...headingLevels.flatMap(level => [
    { id: `heading${level}`, label: `Heading ${level}`, selector: `.heading-${level} > h${level}` },
    { id: `fields${level}`, label: `Heading ${level} subfields`, selector: `.heading-${level} > .heading-fields > span` },
  ]),
  { id: 'paragraph', label: 'Body paragraphs', selector: '.resume-body > p' },
  { id: 'list', label: 'List items', selector: '.heading-block li' },
]

export const margins = [
  { id: 'top', label: 'Top', value: 0.2 },
  { id: 'right', label: 'Right', value: 0.3 },
  { id: 'bottom', label: 'Bottom', value: 0.2 },
  { id: 'left', label: 'Left', value: 0.3 },
]

export const spacing = [
  { id: 'header', label: 'After contact header' },
  { id: 'contact', label: 'Between name and contact' },
  { id: 'block', label: 'Between heading blocks' },
  { id: 'heading', label: 'After block heading' },
  { id: 'fields', label: 'After heading subfields' },
  { id: 'paragraph', label: 'Between paragraphs' },
  { id: 'listItem', label: 'Between list items' },
  { id: 'lineHeight', label: 'Line height multiplier', value: 1.1, min: 0.8, max: 3, step: 0.05 },
]

function numberInRange(value, min, max, fallback) {
  if (value === '' || value == null) return fallback
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}

function validColor(color) {
  return /^#[\da-f]{6}$/i.test(color)
}

export function textDeclarations(choice = {}) {
  const font = Object.hasOwn(fonts, choice.font) ? fonts[choice.font].css : ''
  const size = numberInRange(choice.size, 6, 48)
  return [
    font && `font-family: ${font};`,
    size && `font-size: ${size}pt !important;`,
    ['normal', 'bold'].includes(choice.weight) && `font-weight: ${choice.weight};`,
    ['normal', 'italic'].includes(choice.slant) && `font-style: ${choice.slant};`,
    ['none', 'underline'].includes(choice.decoration) && `text-decoration: ${choice.decoration};`,
    validColor(choice.color) && `color: ${choice.color};`,
  ].filter(Boolean).join(' ')
}

export function spacingDeclaration(property, value, unit = 'pt', min = 0, max = 48) {
  const number = numberInRange(value, min, max)
  return number === undefined ? '' : `${property}: ${number}${unit} !important;`
}

export function localFormattingCss(profile) {
  if (profile.formatting.universal) return ''
  const rules = []
  function addRule(selector, declarations) {
    if (declarations) rules.push(`${selector} { ${declarations} }`)
  }
  function addText(selector, style, { marginTarget = selector, inline = false } = {}) {
    if (!style) return
    addRule(selector, [textDeclarations(style), spacingDeclaration('line-height', style.lineHeight, '', 0.8, 3)].join(' ').trim())
    if (validColor(style.color)) addRule(`${selector} a`, 'color: inherit;')
    const before = inline ? 'padding-top' : 'margin-top'
    const after = inline ? 'padding-bottom' : 'margin-bottom'
    addRule(marginTarget, [spacingDeclaration(before, style.before), spacingDeclaration(after, style.after)].join(' ').trim())
  }

  addText('body > header > h1', profile.nameStyle)
  addText('body > header > .resume-contact', profile.contactStyle)
  profile.blocks.forEach((block, index) => {
    const selector = `.heading-block[data-block="${index}"]`
    addText(`${selector} > :is(h1,h2,h3,h4,h5,h6)`, block.headingStyle)
    block.fields.forEach((field, position) => {
      addText(`${selector} > .heading-fields > [data-field="${position}"]`, field.style, { inline: true })
    })
    if (!block.bodyStyle) return
    const body = `${selector} > .resume-body`
    const { paragraph, listItem } = block.bodyStyle
    addText(`${body} :is(p,li)`, block.bodyStyle, { marginTarget: body })
    addRule(`${body} > p:has(+ p)`, spacingDeclaration('margin-bottom', paragraph))
    addRule(`${body} li:not(:last-child)`, spacingDeclaration('margin-bottom', listItem))
    if (numberInRange(paragraph, 0, 48) !== undefined) addRule(`${body} > p + p`, 'margin-top: 0 !important;')
    if (numberInRange(listItem, 0, 48) !== undefined) addRule(`${body} li + li`, 'margin-top: 0 !important;')
  })
  return rules.join('\n')
}

export function resumeMargins(formatting) {
  return margins.map(({ id, value }) => numberInRange(formatting.margins?.[id], 0, 2, value))
}

export function formattingCss(formatting) {
  const margin = resumeMargins(formatting).map(value => `${value}in`).join(' ')
  const rules = [
    `@page { margin: ${margin}; }`,
    `@media screen { body { padding: ${margin} !important; } }`,
  ]
  for (const { id, selector } of textRoles) {
    const choice = formatting.text?.[id]
    const declarations = textDeclarations(choice)
    if (declarations) rules.push(`${selector} { ${declarations} }`)
    if (validColor(choice?.color)) rules.push(`${selector} a { color: inherit; }`)
  }
  const spacingRules = {
    header: value => `body > header { display: flow-root; padding-bottom: ${value}pt; }`,
    contact: value => `body > header > h1 { margin-bottom: ${value}pt !important; } body > header > .resume-contact { margin-top: 0 !important; }`,
    block: value => `.heading-block { display: flow-root; margin-bottom: 0; } .heading-block + .heading-block { margin-top: ${value}pt; }`,
    heading: value => `.heading-block > :is(h1,h2,h3,h4,h5,h6) { margin-bottom: ${value}pt !important; }`,
    fields: value => `.heading-fields { padding-bottom: ${value}pt; }`,
    paragraph: value => `.resume-body > p:has(+ p) { margin-bottom: ${value}pt !important; } .resume-body > p + p { margin-top: 0 !important; }`,
    listItem: value => `.heading-block li:not(:last-child) { margin-bottom: ${value}pt; } .heading-block li + li { margin-top: 0; }`,
    lineHeight: value => `html, body { line-height: ${value} !important; }`,
  }
  for (const { id, min = 0, max = 48 } of spacing) {
    const value = numberInRange(formatting.spacing?.[id], min, max)
    if (value !== undefined) rules.push(spacingRules[id](value))
  }
  return rules.join('\n')
}
