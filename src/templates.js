import { escapeHtml, inlineText, renderBody } from './resumeText'
import documentTemplate from './imported/resume/document.html?raw'
import resumeStyles from './imported/resume/resume.css?raw'
import { resumeFontCss } from './resumeFonts'
import { compileResumeSections, headingLevels, headingStyles, importLegacyBlocks } from './resumeModel'
import { formattingCss, localFormattingCss } from './resumeFormatSettings'
import { resolveResumeDesign, resumeDesigns } from './resumeDesigns'
import { loadPortfolioHero, resolvePortfolioHero } from './portfolioHero'
import { isLinkedInDetail, linkedinProfileUrl, mailtoUrl } from './resumeContact'
import { loadPortfolioAbout, resolvePortfolioAbout } from './portfolioAbout'
import { loadPortfolioSkills, resolvePortfolioSkills } from './portfolioSkills'
import { loadPortfolioApproach, resolvePortfolioApproach } from './portfolioApproach'
import { loadPortfolioProjects, resolvePortfolioProjects } from './portfolioProjectData'
import { makeResumeConnections } from './resumeConnections'
import { resolvePortfolioField } from './portfolioFieldMode'

export function loadProfile(saved) {
  const legacyLinkedIn = saved?.details?.find(isLinkedInDetail)
  const legacy = {
    summary: saved?.summary ?? '',
    skills: saved?.skills ?? '',
    experience: saved?.experience?.every?.(item => Array.isArray(item.bullets)) ? saved.experience : [],
    projects: saved?.projects?.every?.(item => Array.isArray(item.bullets)) ? saved.projects : [],
    education: saved?.education ?? [],
  }
  const blocks = saved?.blocks ?? importLegacyBlocks(legacy)
  const profile = {
    name: saved?.name ?? '',
    resumeDesign: resolveResumeDesign(saved?.resumeDesign),
    portfolioTemplate: saved?.portfolioTemplate,
    email: saved?.email ?? '',
    phone: saved?.phone ?? '',
    linkedin: saved?.linkedin ?? legacyLinkedIn?.url ?? '',
    details: saved?.details?.filter(detail => !isLinkedInDetail(detail)) ?? [],
    blocks,
    resumeCompilation: saved?.resumeCompilation === null ? null : saved?.resumeCompilation ?? compileResumeSections(blocks),
    blankDraft: saved?.blankDraft === true,
    headingStyles: saved?.headingStyles ?? {},
    formatting: saved?.formatting ?? {},
    nameStyle: saved?.nameStyle,
    contactStyle: saved?.contactStyle,
    portfolioAbout: loadPortfolioAbout(saved),
    portfolioSkills: loadPortfolioSkills(saved),
    portfolioApproach: loadPortfolioApproach(saved),
    portfolioProjects: loadPortfolioProjects(saved),
    resumeConnections: Object.fromEntries(Object.entries(saved?.resumeConnections ?? {}).filter(([key]) =>
      key !== 'experience' && !key.startsWith('experience:'))),
    portfolioExperience: { hidden: saved?.portfolioExperience?.hidden === true },
    portfolioContacts: {
      email: saved?.portfolioContacts?.email ?? { source: saved?.resumeConnections?.email || 'resume-email', text: '' },
      linkedin: saved?.portfolioContacts?.linkedin ?? { source: saved?.resumeConnections?.linkedin || 'resume-linkedin', text: '' },
      phone: saved?.portfolioContacts?.phone ?? { source: 'resume-phone', text: '', hidden: true },
    },
  }
  return { ...profile, portfolioHero: loadPortfolioHero(saved, profile) }
}

function webUrl(value) {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

export function portfolioData(profile, uploadedPortrait) {
  const connections = makeResumeConnections(profile)
  const lines = block => block.body.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const contact = key => resolvePortfolioField(profile.portfolioContacts[key], connections.text)
  const linkedin = linkedinProfileUrl(contact('linkedin'))
  const email = contact('email')
  const phone = contact('phone')
  const hero = resolvePortfolioHero(profile, connections, uploadedPortrait)
  const projectsSection = resolvePortfolioProjects(profile, connections)
  return {
    name: hero.displayName,
    hero,
    about: resolvePortfolioAbout(profile),
    skillsSection: resolvePortfolioSkills(profile, connections),
    approach: resolvePortfolioApproach(profile),
    projectsSection,
    contact: {
      linkedin,
      email: mailtoUrl(email),
      ...(/^\+?[\d(). -]+$/.test(phone) && /\d/.test(phone) && { phone }),
    },
    projectBadgeDefault: { value: String(projectsSection.projects.length), detail: 'Featured' },
    experience: connections.entries('experience').map(entry => ({ ...entry, bullets: lines(entry) })),
  }
}

function link(value, href) {
  return href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(value)}</a>` : escapeHtml(value)
}

function renderBlock(block, styles, index) {
  const level = headingLevels.includes(block.level) ? block.level : 1
  const tag = `h${level}`
  const style = Object.hasOwn(headingStyles, styles[level]) ? styles[level] : 'default'
  const value = block.url ? link(block.heading, webUrl(block.url)) : inlineText(block.heading)
  const heading = block.heading.trim() ? `<${tag}>${value}</${tag}>` : ''
  const fields = block.fields.map((field, position) => field.value.trim()
    ? `<span data-field="${position}">${inlineText(field.value)}</span>` : '').join('')
  if (!heading && !fields && !block.body.trim()) return ''
  const divider = heading && (style === 'ruled' || (style === 'default' && level === 1)) ? '<hr>' : ''
  const extras = fields ? `<div class="heading-fields">${fields}</div>` : ''
  const body = block.body.trim() ? `<div class="resume-body">${renderBody(block)}</div>` : ''
  return `<section data-block="${index}" class="heading-block heading-${level} style-${style}">${divider}${heading}${extras}${body}</section>`
}

const blockStyles = `
  .heading-block { margin: 0.4em 0; }
  .resume-body { display: flow-root; }
  .heading-block > :is(h1,h2,h3,h4,h5,h6) { text-align: left; margin: 0.2em 0 !important; }
  .heading-1 > h1 { font-size: 1.15em; }
  .heading-2 > h2 { font-size: 1.05em; font-variant: normal; }
  .heading-3 > h3 { font-size: 1em; }
  .heading-4 > h4, .heading-5 > h5, .heading-6 > h6 { font-size: .95em; }
  .heading-fields { display: flex; flex-wrap: wrap; gap: .25em; }
  .heading-fields > span + span::before { content: "·"; margin-right: .25em; }
  .heading-fields > span:last-child:not(:first-child) { margin-left: auto; }
  .heading-fields > span:last-child:not(:first-child)::before { content: none; }
  .style-compact > :is(h1,h2,h3,h4,h5,h6) { font-size: .95em; }
  .style-uppercase > :is(h1,h2,h3,h4,h5,h6) { text-transform: uppercase; }
  ol { margin: .12em 0 .16em; padding-left: 1.5em; }
  .dash-list { list-style-type: "–  "; }
`

export function resumeDocument(profile) {
  const details = profile.details.filter(item => item.value.trim()).map(item => link(item.value, webUrl(item.url)))
  const linkedin = linkedinProfileUrl(profile.linkedin)
  const contact = [
    escapeHtml(profile.phone), profile.email.trim() && link(profile.email.trim(), mailtoUrl(profile.email)),
    linkedin && link('LinkedIn', linkedin), ...details,
  ]
    .filter(Boolean).join(' | ')
  const body = profile.blocks.map((block, index) => renderBlock(block, profile.headingStyles, index)).join('')
  const design = resumeDesigns[resolveResumeDesign(profile.resumeDesign)]
  const styles = [resumeFontCss, resumeStyles, blockStyles, design.css, formattingCss(profile.formatting), localFormattingCss(profile)].join('\n')
  const parts = {
    STYLES: `<meta name="viewport" content="width=device-width"><style>${styles}</style>`,
    BODY: `<header><h1>${escapeHtml(profile.name)}</h1><p class="resume-contact">${contact}</p></header>${body}`,
  }
  return documentTemplate.replace(/__RESUME_DOCUMENT_(STYLES|BODY)__/g, (_, part) => parts[part])
}
