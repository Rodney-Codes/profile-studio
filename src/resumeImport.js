import { linkedinProfileUrl } from './resumeContact.js'
import { newBlock, resumeSectionKind } from './resumeModel.js'

const emailPattern = /[\p{L}\d.!#$%&'*+/=?^_\x60{|}~-]+@[\p{L}\d.-]+\.[\p{L}]{2,}/iu
const phonePattern = /^(?:tel(?:ephone)?|phone|mobile)?\s*:?\s*((?:\+?\d|\(\+?\d{1,4}\))[\d(). -]{6,}\d)$/i
const namePattern = /^\p{L}[\p{L}\p{M}.'’ -]{1,76}$/u
const date = '(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?\\s+)?(?:19|20)\\d{2}'
const rangeEnd = '\\s*(?:[-–—]+|\\bto\\b)\\s*(?:' + date + '|present|current|now)'
const dateRange = new RegExp('^' + date + '(?:' + rangeEnd + ')?$', 'i')
const trailingRange = new RegExp('\\s+(' + date + rangeEnd + ')$', 'i')
const extraSection = /^(?:education(?: and training)?|certifications?(?: and licenses)?|awards(?: and honors)?|honou?rs(?: and awards)?|publications|volunteering|community involvement|languages|interests|references|achievements|training|activities)$/i
const listMarkers = [
  ['round', /^[•●○◦▪‣·]\s*/u],
  ['dash', /^[-–—]\s+/u],
  ['numbered', /^\d+[.)]\s+/u],
]

export function isDateRange(text) {
  return dateRange.test(text.trim())
}

function safeWebLink(value) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value)
    if (/^https?:$/.test(url.protocol) && url.hostname.includes('.') && !url.username && !url.password) return url.href
  } catch { /* Leave unusual links for review as text. */ }
  return ''
}

function contactDetails(lines) {
  const contact = { name: '', email: '', phone: '', linkedin: '', details: [] }
  const unplaced = []
  for (const { text, links } of lines) {
    const parts = text.split(/\s*[|•·]\s*/).filter(Boolean)
    for (const part of parts) {
      const value = part.trim()
      const email = value.match(emailPattern)?.[0]
      if (email && !contact.email) {
        contact.email = email
        const remainder = value.replace(email, '').replace(/^(?:e-?mail\s*:?\s*|[\s/,:–-])*$/i, '').trim()
        if (remainder) unplaced.push(remainder)
        continue
      }
      const phone = value.match(phonePattern)?.[1]
      const digits = phone?.replace(/\D/g, '').length
      if (digits >= 7 && digits <= 15 && !isDateRange(phone) && !contact.phone) {
        contact.phone = phone
        continue
      }
      const visibleLink = value.match(/(?:https?:\/\/|www\.|(?:[\w-]+\.)?linkedin\.com\/|github\.com\/)\S*/i)?.[0]
      const linkedIn = linkedinProfileUrl(visibleLink || '') ||
        (/^linkedin\b/i.test(value) ? links.map(linkedinProfileUrl).find(Boolean) : '')
      if (linkedIn && !contact.linkedin) {
        contact.linkedin = linkedIn
        continue
      }
      const labelLink = /^(?:github|portfolio|personal (?:site|website)|website)$/i.test(value) && links.find(link => !linkedinProfileUrl(link))
      const url = safeWebLink(visibleLink || labelLink || '')
      if (url) {
        contact.details.push({ id: crypto.randomUUID(), value, url })
        continue
      }
      if (!contact.name && unplaced.length === 0 && namePattern.test(value) && value.split(/\s+/).length <= 7 &&
          !/^(?:resume|curriculum vitae|cv|linkedin)$/i.test(value)) {
        contact.name = value
        continue
      }
      unplaced.push(value)
    }
  }
  contact.linkedin ||= lines.flatMap(line => line.links).map(linkedinProfileUrl).find(Boolean) ?? ''
  return { contact, unplaced }
}

function listMarker(text) {
  return listMarkers.find(([, pattern]) => pattern.test(text))
}

function setBody(block, lines) {
  const markers = lines.map(listMarker)
  const formats = new Set(markers.filter(Boolean).map(([format]) => format))
  if (markers[0] && formats.size === 1) {
    block.format = markers[0][0]
    const items = []
    lines.forEach((line, index) => {
      if (markers[index]) items.push(line.replace(markers[index][1], ''))
      else items[items.length - 1] += ' ' + line
    })
    block.body = items.join('\n')
  } else block.body = lines.join('\n')
}

function entryParts(text) {
  const parts = text.split(/\s*[|•·\t]\s*/).filter(Boolean)
  const last = parts.at(-1)
  const match = last?.match(trailingRange)
  if (match) parts.splice(parts.length - 1, 1, last.slice(0, match.index).trim(), match[1])
  return parts
}

function entryFields(parts, kind, fields = []) {
  const dates = parts.find(isDateRange)
  const remaining = parts.filter(part => part !== dates)
  const proposed = kind === 'experience' ? [remaining.shift(), remaining.shift(), dates] : [remaining.shift(), dates]
  const added = proposed.flatMap((value, slot) => {
    if (!value) return []
    if (fields.some(field => field.slot === slot)) {
      remaining.push(value)
      return []
    }
    return [{ id: crypto.randomUUID(), slot, value }]
  })
  return { added, remaining }
}

function atSameMargin(first, second) {
  return first && second && first.column === second.column && Math.abs(first.x - second.x) <= 4
}

function isEntryHeading(line, next, previous, entryLine, hasDate, nextHasDate, first) {
  const text = line.text
  if (text.length >= 105 || !/\p{L}/u.test(text) || /[.!?]$/.test(text) || isDateRange(text) || listMarker(text)) return false
  if (first) return true
  // A hanging indent marks a continuation of an achievement, even if it starts in bold.
  if (!atSameMargin(line, entryLine)) return false
  if (hasDate || nextHasDate) return true

  const before = previous?.page === line.page ? line.y - previous.y : 0
  const after = next?.page === line.page ? next.y - line.y : 0
  const followsBreak = before > 0 && after > 0 && before >= after * 1.2
  const headingType = line.font === entryLine.font && line.font !== previous?.font ||
    line.size > (previous?.size ?? line.size) * 1.06
  return Boolean(next && (headingType || followsBreak) &&
    (listMarker(next.text) || next.x > line.x + 4 || (headingType && followsBreak)))
}

export function parseResumeLines(lines) {
  const classify = ({ text }) => resumeSectionKind(text) || (extraSection.test(text.trim().replace(/:$/, '')) ? 'other' : '')
  const sectionFonts = lines.filter(classify).map(line => line.size)
  const minSectionFont = sectionFonts.length ? Math.min(...sectionFonts) : Infinity
  const firstContent = lines.findIndex(classify)
  const firstNonContact = lines.slice(1, 6).findIndex(line =>
    !emailPattern.test(line.text) && !phonePattern.test(line.text) && !line.links.length && !/linkedin\.com|github\.com/i.test(line.text))
  const count = firstContent >= 0 ? Math.min(firstContent, 8)
    : firstNonContact >= 0 ? firstNonContact + 1 : Math.min(lines.length, 6)
  const { contact, unplaced } = contactDetails(lines.slice(0, count))
  const blocks = []
  const warnings = []
  let current
  let section
  let kind
  let entryLine
  let body = []

  function start(level, heading) {
    if (current) setBody(current, body)
    body = []
    current = { ...newBlock(level), heading }
    blocks.push(current)
    return current
  }

  const content = lines.slice(count)
  for (const [index, line] of content.entries()) {
    const text = line.text
    if (/^(?:page\s+)?\d+\s*(?:of|\/)\s*\d+$/i.test(text)) continue
    const next = content[index + 1]
    const previous = content[index - 1]
    const indentedBody = entryLine && line.column === entryLine.column && line.x > entryLine.x + 4 && !listMarker(text)
    const labeledSection = indentedBody ? '' : classify(line)
    const visualSection = (line.size > minSectionFont * 1.04 ||
      (line.size >= minSectionFont && text === text.toUpperCase())) &&
      text.length <= 55 && /\p{L}/u.test(text) && !/[.!?]$/.test(text) && !isDateRange(text)
    if (labeledSection || (visualSection && !indentedBody && !listMarker(text))) {
      section = start(1, text)
      kind = labeledSection
      entryLine = null
      continue
    }
    if (!section) {
      unplaced.push(text)
      continue
    }
    const mappedCollection = kind === 'experience' || kind === 'projects'
    const collection = mappedCollection || /^education\b/i.test(section.heading)
    if (!collection || listMarker(text)) {
      body.push(text)
      continue
    }

    const parts = entryParts(text)
    const hasDate = parts.some(isDateRange)
    // Company, location and a right-aligned date usually share a row directly after the role.
    if (mappedCollection && current.level === 2 && !body.length && hasDate &&
        (isDateRange(text) || atSameMargin(line, entryLine)) &&
        current.fields.every(field => field.slot !== (kind === 'experience' ? 2 : 1))) {
      const { added, remaining } = entryFields(parts, kind, current.fields)
      current.fields.push(...added)
      body.push(...remaining)
      continue
    }

    const nextHasDate = atSameMargin(line, next) && entryParts(next.text).some(isDateRange)
    const first = current === section && !body.length
    if (isEntryHeading(line, next, previous, entryLine, hasDate, nextHasDate, first)) {
      const [title, ...details] = parts
      const block = start(2, mappedCollection ? title : text)
      entryLine = line
      if (mappedCollection) {
        const { added, remaining } = entryFields(details, kind)
        block.fields = added
        body.push(...remaining)
      }
      if (kind === 'projects') {
        const projectLink = line.links.map(safeWebLink).find(url => url && !linkedinProfileUrl(url))
        if (projectLink) block.url = projectLink
      }
      continue
    }
    body.push(text)
  }
  if (current) setBody(current, body)
  if (!blocks.length) warnings.push('No section headings were identified. Review the extracted text and add headings as needed.')
  return { ...contact, blocks, unplaced: unplaced.join('\n') || null, warnings }
}
