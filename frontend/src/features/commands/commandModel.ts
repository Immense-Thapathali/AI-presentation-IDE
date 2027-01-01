import type { ShortcutEntry, WorkspaceActions, WorkspaceCommand } from './types'
import { editorHelpKeys, isMac, mod, shortcutLabel } from './shortcuts'

interface BuildArgs {
  actions?: WorkspaceActions
  extraCommands?: WorkspaceCommand[]
  canExport: boolean
  canSearch?: boolean
  open: (d: 'export' | 'settings' | 'help' | 'project-search') => void
}

export function buildCommands({
  actions = {},
  extraCommands = [],
  canExport,
  canSearch,
  open,
}: BuildArgs): WorkspaceCommand[] {
  const host = (
    id: string,
    title: string,
    group: string,
    fn: (() => void) | undefined,
    shortcut?: string,
    disabledReason = 'Not available yet',
  ): WorkspaceCommand => ({
    id,
    title,
    group,
    shortcut,
    disabled: !fn,
    disabledReason: fn ? undefined : disabledReason,
    run: () => fn?.(),
  })
  return [
    host(
      'build-slide',
      'Build slide',
      'Build',
      actions.buildSlide,
      `${mod()}Enter`,
      actions.buildSlideBlocker,
    ),
    host('build-all', 'Build all', 'Build', actions.buildAll),
    host('new-slide', 'New text slide', 'Slides', actions.newSlide),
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
      'View: Source',
      'View',
      actions.setView && (() => actions.setView!('code')),
    ),
    host(
      'view-preview',
      'View: Slide',
      'View',
      actions.setView && (() => actions.setView!('preview')),
    ),
    host('present', 'Present from beginning', 'Present', actions.present, 'F5'),
    host(
      'present-current',
      'Present from current slide',
      'Present',
      actions.presentFromCurrent,
      'Shift+F5',
      'Select a slide first',
    ),
    host(
      'search-project',
      'Search project',
      'Source',
      canSearch ? () => open('project-search') : undefined,
      shortcutLabel(editorHelpKeys.projectSearch),
    ),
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
    {
      group: 'General',
      label: 'Collapse or expand the ribbon',
      keys: 'Ctrl+F1',
    },
    { group: 'Palette', label: 'Move selection', keys: '↑ ↓' },
    { group: 'Palette', label: 'Run command', keys: 'Enter' },
    { group: 'Build', label: 'Build slide', keys: `${mod()}Enter` },
    { group: 'Source', label: 'Save the current file', keys: `${mod()}S` },
    {
      group: 'Source',
      label: 'Find and replace in the current file',
      keys: shortcutLabel(editorHelpKeys.find),
    },
    {
      group: 'Source',
      label: 'Show source completions',
      keys: [
        editorHelpKeys.complete,
        ...(isMac() ? [editorHelpKeys.completeMac] : []),
      ]
        .map(shortcutLabel)
        .join(' / '),
    },
    {
      group: 'Source',
      label: 'Search saved project files',
      keys: shortcutLabel(editorHelpKeys.projectSearch),
    },
    { group: 'Source', label: 'Reorder the selected slide', keys: 'Alt+↑ / ↓' },
    {
      group: 'Presenter',
      label: 'Start from beginning (workspace)',
      keys: 'F5',
    },
    {
      group: 'Presenter',
      label: 'Start from current slide (workspace)',
      keys: 'Shift+F5',
    },
    {
      group: 'Presenter',
      label: 'Next step (starts a waiting video first)',
      keys: '→ / ↓ / Space / Enter / Page Down / N',
    },
    {
      group: 'Presenter',
      label: 'Previous step',
      keys: '← / ↑ / Page Up / Backspace / P',
    },
    { group: 'Presenter', label: 'First / last step', keys: 'Home / End' },
    { group: 'Presenter', label: 'Go to slide number', keys: 'Number, Enter' },
    { group: 'Presenter', label: 'Jump to slide', keys: 'G' },
    { group: 'Presenter', label: 'Black screen', keys: 'B / .' },
    { group: 'Presenter', label: 'White screen', keys: 'W / ,' },
    { group: 'Presenter', label: 'Play / pause video', keys: 'K' },
    { group: 'Presenter', label: 'Mute video', keys: 'M' },
    { group: 'Presenter', label: 'Video slower / faster', keys: '< / >' },
    { group: 'Presenter', label: 'Toggle fullscreen', keys: 'F' },
    { group: 'Presenter', label: 'Show notes / timer', keys: 'S / T' },
    {
      group: 'Presenter',
      label: 'Toggle pen / erase ink',
      keys: `${mod()}P / E`,
    },
    {
      group: 'Presenter',
      label: 'Laser pointer',
      keys: `Hold L or ${mod()}L`,
    },
    { group: 'Presenter', label: 'End presentation', keys: 'Esc / -' },
    ...extra,
  ]
}
