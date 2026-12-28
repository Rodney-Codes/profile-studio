import { inlineText, plainInlineText } from './resumeText.js'

export function resolvePortfolioField(field, linked) {
  if (field.hidden) return ''
  return (field.source === 'manual' ? field.text : linked(field.source) ?? '').trim()
}

export function changePortfolioFieldMode(field, selection, linked, multiline, confirmReplacement) {
  if (selection === 'hidden') return { ...field, hidden: true }
  const display = value => multiline ? value.trim() : plainInlineText(value).trim()
  if (selection === 'manual') {
    const text = field.source === 'manual' ? field.text : display(linked(field.source) ?? '')
    return { source: 'manual', text }
  }

  const comparable = value => multiline ? inlineText(display(value)) : display(value)
  if (!field.hidden && field.source === 'manual' && plainInlineText(field.text).trim()
    && comparable(field.text) !== comparable(linked(selection) ?? '') && !confirmReplacement()) return field
  return { source: selection, text: '' }
}
