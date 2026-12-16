import { newBlock } from './resumeModel.js'

export const contactFields = [
  ['name', 'Full name'], ['email', 'Email'], ['phone', 'Phone'], ['linkedin', 'LinkedIn profile'],
]

export function blockReviewItems(block) {
  return [
    [block.id, block.heading],
    ...block.fields.map(field => [field.id, field.value]),
    ['link:' + block.id, block.url],
    ['body:' + block.id, block.body],
  ]
}

export function reviewItems(review) {
  return [
    ...contactFields.map(([key]) => [key, review[key]]),
    ...review.details.map(detail => [detail.id, detail.value.trim() || detail.url]),
    ...review.blocks.flatMap(blockReviewItems),
    ['unplaced', review.unplaced],
  ].filter(([, value]) => value?.trim()).map(([id]) => id)
}

export function acceptedResume(review, decisions) {
  const accepted = id => decisions[id] === 'accepted'
  const contacts = Object.fromEntries(contactFields.filter(([id]) => accepted(id) && review[id].trim())
    .map(([id]) => [id, review[id].trim()]))
  const details = review.details.filter(detail => accepted(detail.id) && (detail.value.trim() || detail.url.trim()))
  const blocks = []
  const hierarchy = []
  for (const block of review.blocks) {
    while (hierarchy.length && hierarchy.at(-1).originalLevel >= block.level) hierarchy.pop()
    const level = (hierarchy.at(-1)?.importedLevel ?? 0) + 1
    const heading = accepted(block.id) ? block.heading.trim() : ''
    const fields = block.fields.filter(field => accepted(field.id) && field.value.trim())
    const url = accepted('link:' + block.id) ? block.url?.trim() : ''
    const body = accepted('body:' + block.id) ? block.body.trim() : ''
    hierarchy.push({ originalLevel: block.level, importedLevel: heading ? level : null })
    if (heading || fields.length || url || body) blocks.push({ ...block, level, heading, fields, url, body })
  }
  if (accepted('unplaced') && review.unplaced?.trim()) {
    blocks.push({ ...newBlock(), heading: 'Imported text', body: review.unplaced.trim() })
  }
  return { ...contacts, details, blocks }
}
