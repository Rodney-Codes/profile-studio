import { plainInlineText } from './resumeText.js'

function sourceId(blockId, part, fieldId) {
  return JSON.stringify(fieldId === undefined ? [blockId, part] : [blockId, part, fieldId])
}

export function sourceLabel({ label, text }) {
  const words = plainInlineText(text).trim().split(/\s+/).filter(Boolean)
  if (!words.length) return `${label} · Empty`
  const excerpt = words.slice(0, 5).join(' ')
  return `${label} · ${excerpt}${words.length > 5 ? '…' : ''}`
}

export function resumeSources(blocks) {
  return blocks.map(block => ({
    id: block.id,
    label: block.heading.trim() || `Untitled heading ${block.level}`,
    options: [
      { id: sourceId(block.id, 'heading'), label: `Heading ${block.level}`, text: block.heading, format: 'paragraph' },
      ...block.fields.map((field, index) => ({
        id: sourceId(block.id, 'field', field.id), label: `Heading ${block.level}.${index + 1}`,
        text: field.value, format: 'paragraph',
      })),
      { id: sourceId(block.id, 'body'), label: `Body of heading ${block.level}`, text: block.body, format: block.format },
    ],
  }))
}
