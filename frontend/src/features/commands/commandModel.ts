import type { WorkspaceActions, WorkspaceCommand } from './types'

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
    disabledReason = 'Not available yet',
  ): WorkspaceCommand => ({
    id,
    title,
    group,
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
    host('present', 'Present from beginning', 'Present', actions.present),
    host(
      'present-current',
      'Present from current slide',
      'Present',
      actions.presentFromCurrent,
      'Select a slide first',
    ),
    host(
      'search-project',
      'Search project',
      'Source',
      canSearch ? () => open('project-search') : undefined,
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
      run: () => open('help'),
    },
    ...extraCommands,
  ]
}
