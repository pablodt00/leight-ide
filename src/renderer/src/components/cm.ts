// Loaded with import() the first time the Editor view is shown.
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language'
import { unifiedMergeView } from '@codemirror/merge'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { python } from '@codemirror/lang-python'
import { tags as t } from '@lezer/highlight'
import { detectEol } from '../eol'

const theme = EditorView.theme(
  {
    '&': {
      height: '100%',
      maxHeight: '100%',
      backgroundColor: 'var(--panel)',
      color: 'var(--text)',
      fontSize: '12.5px',
    },
    '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '23px', overflow: 'auto' },
    '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--muted)', border: 'none' },
    '.cm-activeLine': { backgroundColor: 'var(--selected)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-cursor': { borderLeftColor: 'var(--accent-text)' },
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
      {
        backgroundColor: 'var(--sel-bg)',
      },
    '.cm-changedLine': { backgroundColor: 'var(--added)' },
    '.cm-deletedChunk': { backgroundColor: 'var(--removed)' },
    '.cm-insertedLine, .cm-deletedLine': { backgroundColor: 'transparent' },
  },
  { dark: matchMedia('(prefers-color-scheme: dark)').matches },
)
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--syn-keyword)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--syn-number)' },
  {
    tag: [t.comment, t.lineComment, t.blockComment],
    color: 'var(--syn-comment)',
    fontStyle: 'italic',
  },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--syn-fn)' },
  { tag: [t.typeName, t.className], color: 'var(--syn-type)' },
  { tag: [t.heading], color: 'var(--text)', fontWeight: '600' },
  { tag: [t.link, t.url], color: 'var(--accent-text)' },
])

function language(path: string): Extension {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  if (['ts', 'tsx', 'mts', 'cts'].includes(ext))
    return javascript({ typescript: true, jsx: ext === 'tsx' })
  if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return javascript({ jsx: true })
  if (ext === 'json') return json()
  if (ext === 'md') return markdown()
  if (ext === 'css') return css()
  if (['html', 'htm'].includes(ext)) return html()
  if (ext === 'py') return python()
  return []
}

export interface Handle {
  setDoc(path: string, text: string): void
  keep(paths: Set<string>): void // forget the state of tabs that were closed
  setDiff(original: string | null): void
  focus(): void
  destroy(): void
}

export function createEditor(
  parent: HTMLElement,
  cb: { onChange(doc: { toString(): string }): void; onSave(): void },
): Handle {
  const diffSlot = new Compartment()
  const make = (path: string, text: string) =>
    EditorState.create({
      doc: text,
      extensions: [
        EditorState.lineSeparator.of(detectEol(text)),
        lineNumbers(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        indentOnInput(),
        bracketMatching(),
        syntaxHighlighting(highlight),
        theme,
        language(path),
        diffSlot.of([]),
        keymap.of([
          { key: 'Mod-s', preventDefault: true, run: () => (cb.onSave(), true) },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.contentAttributes.of({ 'aria-label': `Editing ${path}` }),
        // sliceDoc (not doc.toString) keeps CRLF line endings
        EditorView.updateListener.of(
          (u) => u.docChanged && cb.onChange({ toString: () => u.state.sliceDoc() }),
        ),
      ],
    })
  const view = new EditorView({ state: make('', ''), parent })
  // Scroll position and editor state (undo history, cursor, selection) per file: kept across tab
  // switches, and across a reload of the same file as long as its text is unchanged.
  const scrolls = new Map<string, number>()
  const states = new Map<string, EditorState>()
  let cur = ''
  return {
    setDoc: (path, text) => {
      if (cur) {
        scrolls.set(cur, view.scrollDOM.scrollTop)
        states.set(cur, view.state)
      }
      cur = path
      const saved = states.get(path)
      view.setState(saved && saved.sliceDoc() === text ? saved : make(path, text))
      const top = scrolls.get(path) ?? 0
      view.scrollDOM.scrollTop = top
      // the new content is measured on the next frame; set it again once the height is known
      requestAnimationFrame(() => (view.scrollDOM.scrollTop = top))
    },
    keep: (paths) => {
      for (const p of [...states.keys()]) if (!paths.has(p)) states.delete(p)
    },
    setDiff: (original) =>
      view.dispatch({
        effects: diffSlot.reconfigure(
          original === null ? [] : unifiedMergeView({ original, mergeControls: false }),
        ),
      }),
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  }
}
