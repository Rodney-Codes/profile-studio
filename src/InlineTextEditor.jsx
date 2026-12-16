import { useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { Schema, DOMParser as EditorDOMParser } from 'prosemirror-model'
import { EditorState } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { baseKeymap, splitBlock, toggleMark } from 'prosemirror-commands'
import { closeHistory, history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import 'prosemirror-view/style/prosemirror.css'
import { inlineSize, inlineText, storeInlineRun, validInlineSize } from './resumeText.js'

const formats = [
  { name: 'bold', label: 'Bold', icon: 'B', flag: 1 },
  { name: 'italic', label: 'Italic', icon: 'I', flag: 2 },
  { name: 'underline', label: 'Underline', icon: 'U', flag: 4 },
  { name: 'strike', label: 'Strikethrough', icon: 'S', flag: 8 },
]

const sizes = [
  { name: 'larger', label: 'Increase font size', icon: '+', delta: inlineSize.step },
  { name: 'smaller', label: 'Decrease font size', icon: '−', delta: -inlineSize.step },
]

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    text: { inline: true },
  },
  marks: {
    bold: {
      inclusive: false,
      parseDOM: [{ tag: 'strong' }, { tag: 'b' }, { style: 'font-weight', getAttrs: value => /^(?:bold|[6-9]00)$/i.test(value) ? null : false }],
      toDOM: () => ['strong', 0],
    },
    italic: { inclusive: false, parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
    underline: {
      inclusive: false,
      parseDOM: [{ tag: 'u' }, { style: 'text-decoration', getAttrs: value => /\bunderline\b/.test(value) ? null : false },
        { style: 'text-decoration-line', getAttrs: value => /\bunderline\b/.test(value) ? null : false }],
      toDOM: () => ['u', 0],
    },
    strike: {
      inclusive: false,
      parseDOM: [{ tag: 's' }, { tag: 'strike' }, { tag: 'del' },
        { style: 'text-decoration', getAttrs: value => /\bline-through\b/.test(value) ? null : false }],
      toDOM: () => ['s', 0],
    },
    size: {
      inclusive: false,
      attrs: { percent: { default: inlineSize.normal } },
      parseDOM: [{ tag: 'span[data-folio-size]', getAttrs: element => ({ percent: validInlineSize(element.dataset.folioSize) }) }],
      toDOM: mark => ['span', { 'data-folio-size': mark.attrs.percent, style: 'font-size:' + mark.attrs.percent + '%' }, 0],
    },
  },
})

const commands = Object.fromEntries(formats.map(format => [format.name, toggleMark(schema.marks[format.name])]))
const ignoreFormattingShortcut = () => true
const plugins = [
  history(),
  keymap({
    'Mod-b': ignoreFormattingShortcut, 'Mod-i': ignoreFormattingShortcut, 'Mod-u': ignoreFormattingShortcut,
    'Mod-Shift-x': ignoreFormattingShortcut, 'Mod-z': undo, 'Mod-Shift-z': redo, 'Mod-y': redo, 'Shift-Enter': splitBlock,
  }),
  keymap(baseKeymap),
]

function documentFromText(value) {
  const container = document.createElement('div')
  for (const line of value.split(/\r?\n/)) {
    const paragraph = document.createElement('p')
    paragraph.innerHTML = inlineText(line)
    container.append(paragraph)
  }
  return EditorDOMParser.fromSchema(schema).parse(container, { preserveWhitespace: 'full' })
}

function textFromDocument(doc) {
  const lines = []
  doc.forEach(paragraph => {
    let line = ''
    paragraph.forEach(node => {
      const marks = formats.reduce((flags, format) =>
        schema.marks[format.name].isInSet(node.marks) ? flags | format.flag : flags, 0)
      line += storeInlineRun(node.text, marks, schema.marks.size.isInSet(node.marks)?.attrs.percent)
    })
    lines.push(line)
  })
  return lines.join('\n')
}

function selectedText(state) {
  const { from, to } = state.selection
  return state.doc.textBetween(from, to)
}

function selectedMarks(state) {
  const { from, to } = state.selection
  return formats.reduce((flags, format) =>
    state.doc.rangeHasMark(from, to, schema.marks[format.name]) ? flags | format.flag : flags, 0)
}

function resizeText(view, delta) {
  const { doc, selection: { from, to }, tr } = view.state
  const mark = schema.marks.size
  doc.nodesBetween(from, to, (node, position) => {
    if (!node.isText) return
    const before = mark.isInSet(node.marks)?.attrs.percent ?? inlineSize.normal
    const after = Math.max(inlineSize.min, Math.min(inlineSize.max, before + delta))
    if (before === after) return
    const start = Math.max(from, position)
    const end = Math.min(to, position + node.nodeSize)
    tr.removeMark(start, end, mark)
    if (after !== inlineSize.normal) tr.addMark(start, end, mark.create({ percent: after }))
  })
  if (tr.docChanged) view.dispatch(closeHistory(tr))
}

export default function InlineTextEditor({ label, value, onChange, rows = 3, portfolioInput = false }) {
  const id = useId()
  const host = useRef(null)
  const editor = useRef(null)
  const currentText = useRef(value)
  const [selection, setSelection] = useState({ hasText: false, marks: 0 })
  const notifyChange = useEffectEvent(text => onChange(text))

  useLayoutEffect(() => {
    const view = new EditorView(host.current, {
      state: EditorState.create({ doc: documentFromText(currentText.current), plugins }),
      attributes: { role: 'textbox', 'aria-labelledby': id, 'aria-multiline': 'true',
        ...(portfolioInput ? { 'data-portfolio-input': '' } : {}) },
      handleDOMEvents: {
        beforeinput(_, event) {
          if (!event.inputType?.startsWith('format')) return false
          event.preventDefault()
          return true
        },
      },
      dispatchTransaction(transaction) {
        view.updateState(view.state.apply(transaction))
        const hasText = Boolean(selectedText(view.state))
        setSelection({ hasText, marks: hasText ? selectedMarks(view.state) : 0 })
        if (transaction.docChanged) {
          const text = textFromDocument(view.state.doc)
          if (text !== currentText.current) {
            currentText.current = text
            notifyChange(text)
          }
        }
      },
    })
    editor.current = view
    return () => {
      editor.current = null
      view.destroy()
    }
  }, [id, portfolioInput])

  useLayoutEffect(() => {
    if (value === currentText.current) return
    currentText.current = value
    const view = editor.current
    const doc = documentFromText(value)
    if (!doc.eq(view.state.doc)) {
      view.updateState(EditorState.create({ doc, plugins }))
      view.dispatch(view.state.tr)
    }
  }, [value])

  function apply(control) {
    const view = editor.current
    if (!selectedText(view.state)) return
    if (control.delta) resizeText(view, control.delta)
    else commands[control.name](view.state, transaction => view.dispatch(closeHistory(transaction)))
    view.focus()
  }

  return <div className="field inline-text-field">
    <span id={id}>{label}</span>
    <div className="inline-text-box">
      <div ref={host} className="inline-text-editor" style={{ '--inline-editor-rows': rows }} />
      <div className="inline-text-toolbar" role="group" aria-label={'Inline formatting for ' + label}>
        {[...sizes, ...formats].map(control => <span key={control.name} title={control.label}>
          <button type="button" className={'inline-text-' + control.name} aria-label={control.label}
            aria-pressed={control.flag ? Boolean(selection.marks & control.flag) : undefined}
            disabled={!selection.hasText} onMouseDown={event => event.preventDefault()} onClick={() => apply(control)}>
            {control.icon}
          </button>
        </span>)}
      </div>
    </div>
  </div>
}
