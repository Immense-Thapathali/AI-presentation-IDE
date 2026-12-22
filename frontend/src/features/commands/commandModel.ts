import type { ShortcutEntry, WorkspaceActions, WorkspaceCommand } from './types'

const isMac = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const mod = () => (isMac() ? '⌘' : 'Ctrl+')

interface BuildArgs {
  actions?: WorkspaceActions
  extraCommands?: WorkspaceCommand[]
  canExport: boolean
  open: (d: 'export' | 'settings' | 'help') => void
}

export function buildCommands({
  actions = {},
  extraCommands = [],
  canExport,
  open,
}: BuildArgs): WorkspaceCommand[] {
  const host = (
    id: string,
    title: string,
    group: string,
    fn: (() => void) | undefined,
    shortcut?: string,
  ): WorkspaceCommand => ({
    id,
    title,
    group,
    shortcut,
    disabled: !fn,
    disabledReason: fn ? undefined : 'Not available yet',
    run: () => fn?.(),
  })
  return [
    host(
      'build-slide',
      'Build slide',
      'Build',
      actions.buildSlide,
      `${mod()}Enter`,
    ),
    host('build-all', 'Build all', 'Build', actions.buildAll),
    host('new-slide', 'New slide', 'Slides', actions.newSlide),
    host(
      'duplicate-slide',
      'Duplicate slide',
      'Slides',
      actions.duplicateSlide,
    ),
    host('delete-slide', 'Delete slide', 'Slides', actions.deleteSlide),
    host(
      'view-split',
      'View: Split',
      'View',
      actions.setView && (() => actions.setView!('split')),
    ),
    host(
      'view-code',
      'View: Code only',
      'View',
      actions.setView && (() => actions.setView!('code')),
    ),
    host(
      'view-preview',
      'View: Preview only',
      'View',
      actions.setView && (() => actions.setView!('preview')),
    ),
    host('present', 'Present', 'Present', actions.present),
    host('pen', 'Toggle pen', 'Present', actions.togglePen),
    host('laser', 'Toggle laser pointer', 'Present', actions.toggleLaser),
    {
      id: 'export-pdf',
      title: 'Export PDF…',
      group: 'File',
      keywords: ['handout'],
      disabled: !canExport,
      disabledReason: canExport ? undefined : 'Export is not connected',
      run: () => open('export'),
    },
    {
      id: 'settings',
      title: 'Settings…',
      group: 'File',
      run: () => open('settings'),
    },
    {
      id: 'shortcuts',
      title: 'Keyboard shortcuts',
      group: 'Help',
      shortcut: '?',
      run: () => open('help'),
    },
    ...extraCommands,
  ]
}

export function buildShortcuts(extra: ShortcutEntry[] = []): ShortcutEntry[] {
  return [
    { group: 'General', label: 'Command palette', keys: `${mod()}K` },
    { group: 'General', label: 'Keyboard shortcuts', keys: '?' },
    { group: 'General', label: 'Close dialog', keys: 'Esc' },
    { group: 'Palette', label: 'Move selection', keys: '↑ ↓' },
    { group: 'Palette', label: 'Run command', keys: 'Enter' },
    { group: 'Build', label: 'Build slide', keys: `${mod()}Enter` },
    ...extra,
  ]
}
