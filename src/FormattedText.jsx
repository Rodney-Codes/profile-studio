import { escapeHtml, inlineText } from './resumeText.js'

export default function FormattedText({ value }) {
  const text = value ?? ''
  const html = inlineText(text)
  return html === escapeHtml(text) ? text : <span dangerouslySetInnerHTML={{ __html: html }} />
}
