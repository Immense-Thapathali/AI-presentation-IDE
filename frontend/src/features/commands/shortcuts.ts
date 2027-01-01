import type { ShortcutEntry } from './types'

export const editorHelpKeys = {
  find: 'Mod-f',
  complete: 'Ctrl-Space',
  completeMac: 'Alt-i',
  projectSearch: 'Mod-Shift-f',
} as const

export const isMac = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const mod = () => (isMac() ? '⌘' : 'Ctrl+')

export function shortcutLabel(key: string) {
  return key
    .replace(/-[a-z]$/, (letter) => letter.toUpperCase())
    .replace('Mod-', mod())
    .replace('Shift-', 'Shift+')
    .replace('Ctrl-', 'Ctrl+')
    .replace('Alt-', isMac() ? 'Option+' : 'Alt+')
}

/** Keys owned by the editor, palette and dialogs, which cannot be changed. */
export function fixedShortcuts(): ShortcutEntry[] {
  const group = 'Source editor and dialogs'
  return [
    { group, label: 'Save the current file', keys: `${mod()}S` },
    {
      group,
      label: 'Find and replace in the current file',
      keys: shortcutLabel(editorHelpKeys.find),
    },
    {
      group,
      label: 'Show source completions',
      keys: [
        editorHelpKeys.complete,
        ...(isMac() ? [editorHelpKeys.completeMac] : []),
      ]
        .map(shortcutLabel)
        .join(' / '),
    },
    { group, label: 'Undo typing', keys: `${mod()}Z` },
    { group, label: 'Move palette selection', keys: '↑ ↓' },
    { group, label: 'Run palette command', keys: 'Enter' },
    { group, label: 'Close dialog or menu', keys: 'Esc' },
    { group, label: 'Slide context menu', keys: 'Shift+F10' },
  ]
}
