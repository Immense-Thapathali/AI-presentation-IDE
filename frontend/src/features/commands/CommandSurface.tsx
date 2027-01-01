import { useCallback, useEffect, useMemo, useState } from 'react'
import { CommandPalette } from './CommandPalette'
import { ExportDialog } from './ExportDialog'
import { SettingsDialog } from './SettingsDialog'
import { ShortcutsHelp } from './ShortcutsHelp'
import { ProjectSearchPanel } from '../source/ProjectSearchPanel'
import type { FileSearchMatch, SlideId } from '../../api'
import { shortcutFor, useBindings } from '../keyboard/bindings'
import type { CommandId } from '../keyboard/commands'
import { useCommands } from '../keyboard/manager'
import { buildCommands } from './commandModel'
import type { SettingsStore } from './settingsStore'
import type {
  ExportPdfOptions,
  ExportStatus,
  ExportSubmitResult,
  ShortcutEntry,
  UiSettings,
  WorkspaceActions,
  WorkspaceCommand,
} from './types'

export type CommandDialog =
  | 'palette'
  | 'switcher'
  | 'export'
  | 'settings'
  | 'help'
  | 'project-search'
  | null

/** Palette entries that also have a shortcut, which users may have changed. */
const PALETTE_KEYS: Record<string, CommandId> = {
  welcome: 'file.new',
  'save-pos': 'file.save',
  'save-as-pos': 'file.saveAs',
  'export-pdf': 'file.export',
  settings: 'app.preferences',
  shortcuts: 'help.shortcuts',
  'search-project': 'search.project',
  'switch-slide': 'palette.switcher',
  'new-slide': 'slide.new',
  'duplicate-slide': 'slide.duplicate',
  'delete-slide': 'slide.delete',
  'move-up': 'slide.moveUp',
  'move-down': 'slide.moveDown',
  undo: 'edit.undo',
  redo: 'edit.redo',
  'build-slide': 'build.slide',
  'build-all': 'build.all',
  present: 'present.start',
  'present-current': 'present.current',
  'ai-assistant': 'view.ai',
  'fit-slide': 'view.zoomFit',
  'toggle-ribbon': 'view.ribbon',
  'toggle-console': 'view.console',
  problems: 'view.diagnostics',
  toolchain: 'view.toolchain',
}

export interface CommandSurfaceProps {
  actions?: WorkspaceActions
  extraCommands?: WorkspaceCommand[]
  extraShortcuts?: ShortcutEntry[]
  /** Slides offered by the quick switcher. */
  slides?: { id: SlideId; title: string }[]
  onSelectSlide?: (id: SlideId) => void
  /** Omit when the export endpoint is unavailable; the command is then disabled. */
  onExport?: (options: ExportPdfOptions) => Promise<ExportSubmitResult>
  exportStatus?: ExportStatus
  settingsStore?: SettingsStore
  apiMode?: 'live' | 'mock'
  shortcutsBlocked?: boolean
  onOpenSearchMatch?: (match: FileSearchMatch) => void
  latestExportUrl?: string
  onReload?: () => void
  onSettingsChange?: (settings: UiSettings) => void
  /** Controlled dialog state; omit for internal state. */
  dialog?: CommandDialog
  onDialogChange?: (dialog: CommandDialog) => void
}

export function CommandSurface({
  actions,
  extraCommands,
  extraShortcuts,
  slides,
  onSelectSlide,
  onExport,
  exportStatus,
  settingsStore,
  apiMode,
  shortcutsBlocked = false,
  onOpenSearchMatch,
  latestExportUrl,
  onReload,
  onSettingsChange,
  dialog: controlled,
  onDialogChange,
}: CommandSurfaceProps) {
  const [internal, setInternal] = useState<CommandDialog>(null)
  const dialog = controlled === undefined ? internal : controlled
  const setDialog = useCallback(
    (d: CommandDialog) => {
      if (controlled === undefined) setInternal(d)
      onDialogChange?.(d)
    },
    [controlled, onDialogChange],
  )

  useEffect(() => {
    if (!settingsStore || !onSettingsChange) return
    return settingsStore.subscribe(onSettingsChange)
  }, [settingsStore, onSettingsChange])

  const open = (next: CommandDialog, enabled = true) => ({
    enabled: !shortcutsBlocked && enabled,
    run: () => setDialog(next),
  })
  const toggle = (name: 'palette' | 'switcher', enabled = true) =>
    open(dialog === name ? null : name, enabled && dialog !== 'project-search')
  useCommands({
    'palette.open': toggle('palette'),
    'palette.switcher': toggle('switcher', !!onSelectSlide),
    'search.project': open(
      'project-search',
      !!onOpenSearchMatch && (!dialog || dialog === 'palette'),
    ),
    'help.shortcuts': open('help', !dialog),
    'file.export': open('export', !dialog && !!onExport),
    'app.preferences': open('settings', !dialog),
  })

  const overrides = useBindings((state) => state.overrides)
  const commands = useMemo(
    () =>
      buildCommands({
        actions,
        extraCommands,
        canExport: !!onExport,
        canSearch: !!onOpenSearchMatch,
        open: (d) => setDialog(d),
      }).map((command) => {
        const id = PALETTE_KEYS[command.id]
        return id && overrides
          ? { ...command, shortcut: shortcutFor(id) || undefined }
          : command
      }),
    [actions, extraCommands, onExport, onOpenSearchMatch, overrides, setDialog],
  )
  const close = () => setDialog(null)

  return (
    <>
      {dialog === 'palette' && (
        <CommandPalette commands={commands} onClose={close} />
      )}
      {dialog === 'switcher' && onSelectSlide && (
        <CommandPalette
          title="Go to slide"
          placeholder="Type a slide title or number…"
          commands={(slides ?? []).map((slide, index) => ({
            id: `slide-${slide.id}`,
            title: slide.title,
            group: `Slide ${index + 1}`,
            run: () => onSelectSlide(slide.id),
          }))}
          onClose={close}
        />
      )}
      {dialog === 'export' && onExport && (
        <ExportDialog
          onClose={close}
          onExport={onExport}
          status={exportStatus}
          mock={apiMode === 'mock'}
          latestExportUrl={latestExportUrl}
        />
      )}
      {dialog === 'settings' && (
        <SettingsDialog
          onClose={close}
          store={settingsStore}
          apiMode={apiMode}
          onReload={onReload}
        />
      )}
      {dialog === 'help' && (
        <ShortcutsHelp shortcuts={extraShortcuts} onClose={close} />
      )}
      {dialog === 'project-search' && onOpenSearchMatch && (
        <ProjectSearchPanel onClose={close} onOpen={onOpenSearchMatch} />
      )}
    </>
  )
}
