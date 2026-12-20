import {
  EditorView,
  lineNumbers,
  keymap,
  highlightActiveLine,
  drawSelection,
} from '@codemirror/view'
import { EditorState, Compartment } from '@codemirror/state'
import { javascript } from '@codemirror/lang-javascript'
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands'
import {
  bracketMatching,
  HighlightStyle,
  syntaxHighlighting,
  indentOnInput,
} from '@codemirror/language'
import { searchKeymap } from '@codemirror/search'
import { tags as t } from '@lezer/highlight'
const style = HighlightStyle.define([
  { tag: t.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [t.keyword, t.modifier], color: 'var(--accent)' },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName)],
    color: 'var(--mint)',
  },
  {
    tag: [t.typeName, t.className, t.standard(t.variableName)],
    color: 'var(--blue)',
  },
  { tag: [t.literal, t.number, t.bool], color: 'var(--orange)' },
  { tag: t.string, color: 'var(--mint)' },
  { tag: t.operator, color: 'var(--pink)' },
  { tag: t.propertyName, color: 'var(--blue)' },
])
export function editor(parent, label, change) {
  const mode = new Compartment()
  const view = new EditorView({
    parent,
    extensions: [
      lineNumbers(),
      EditorView.lineWrapping,
      mode.of(EditorState.readOnly.of(false)),
      javascript({ typescript: true }),
      syntaxHighlighting(style),
      bracketMatching(),
      drawSelection(),
      indentOnInput(),
      history(),
      EditorView.contentAttributes.of({
        'aria-label': label,
        spellcheck: 'false',
        autocapitalize: 'off',
        autocorrect: 'off',
      }),
      keymap.of([
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) change()
      }),
      parent.id === 'src' ? highlightActiveLine() : [],
    ],
  })
  return {
    get: () => view.state.doc.toString(),
    set(doc, readonly = false) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: doc },
        effects: mode.reconfigure([
          EditorState.readOnly.of(readonly),
          EditorView.editable.of(!readonly),
        ]),
      })
      view.scrollDOM.scrollTop = 0
    },
    focus: () => view.focus(),
    measure: () => view.requestMeasure(),
  }
}
