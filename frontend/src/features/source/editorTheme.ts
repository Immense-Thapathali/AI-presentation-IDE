import { HighlightStyle } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'

/* Colors are CSS variables so open editors follow theme changes immediately. */
export const sourceTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg-editor)',
    color: 'var(--text-1)',
    fontSize: 'var(--editor-font-size, 13px)',
  },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.7' },
  '.cm-content': {
    caretColor: 'var(--accent)',
    padding: 'var(--space-2) 0',
  },
  '.cm-line': { padding: '0 var(--space-3)' },
  '.cm-cursor': {
    borderLeftColor: 'var(--accent)',
    borderLeftWidth: '2px',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-editor)',
    color: 'var(--text-3)',
    border: 'none',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    minWidth: '32px',
    padding: '0 var(--space-1) 0 var(--space-3)',
  },
  '.cm-activeLine': { backgroundColor: 'var(--bg-hover)' },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--bg-hover)',
    color: 'var(--text-1)',
  },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
    {
      backgroundColor: 'var(--selection)',
    },
  '&.cm-focused .cm-matchingBracket': {
    backgroundColor: 'var(--bg-active)',
    outline: '1px solid var(--border-strong)',
  },
  '.cm-source-diagnostics': { width: '14px' },
  '.cm-panels, .cm-tooltip': {
    backgroundColor: 'var(--bg-panel)',
    color: 'var(--text-1)',
    borderColor: 'var(--border-hairline)',
  },
  '.cm-search .cm-textfield, .cm-search .cm-button': {
    background: 'var(--bg-editor)',
    color: 'var(--text-1)',
    borderColor: 'var(--border-strong)',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--selection)',
    color: 'var(--text-1)',
  },
  '.cm-jump-line': { backgroundColor: 'var(--accent-tint)' },
})

export const sourceHighlight = HighlightStyle.define([
  { tag: t.comment, color: 'var(--syntax-comment)', fontStyle: 'italic' },
  { tag: [t.keyword, t.operatorKeyword], color: 'var(--syntax-keyword)' },
  { tag: [t.tagName, t.macroName], color: 'var(--syntax-command)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--syntax-string)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--syntax-number)' },
  {
    tag: [t.function(t.variableName), t.function(t.definition(t.variableName))],
    color: 'var(--syntax-function)',
  },
  {
    tag: [t.typeName, t.className, t.standard(t.variableName)],
    color: 'var(--syntax-type)',
  },
  { tag: t.propertyName, color: 'var(--syntax-command)' },
  { tag: [t.bracket, t.punctuation, t.operator], color: 'var(--text-2)' },
  { tag: t.heading, color: 'var(--syntax-command)', fontWeight: '600' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '600' },
  { tag: t.invalid, color: 'var(--error)' },
])
