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

export function isProjectSearchShortcut(event: KeyboardEvent) {
  return (
    event.shiftKey &&
    !event.altKey &&
    (event.ctrlKey || event.metaKey) &&
    `Mod-Shift-${event.key.toLowerCase()}` === editorHelpKeys.projectSearch
  )
}
