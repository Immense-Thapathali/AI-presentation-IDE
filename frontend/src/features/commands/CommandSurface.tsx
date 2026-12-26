import { useCallback, useEffect, useMemo, useState } from 'react'
import { CommandPalette } from './CommandPalette'
import { ExportDialog } from './ExportDialog'
import { SettingsDialog } from './SettingsDialog'
import { ShortcutsHelp } from './ShortcutsHelp'
import { buildCommands, buildShortcuts } from './commandModel'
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

export type CommandDialog = 'palette' | 'export' | 'settings' | 'help' | null

export interface CommandSurfaceProps {
  actions?: WorkspaceActions
  extraCommands?: WorkspaceCommand[]
  extraShortcuts?: ShortcutEntry[]
  /** Omit when the export endpoint is unavailable; the command is then disabled. */
  onExport?: (options: ExportPdfOptions) => Promise<ExportSubmitResult>
  exportStatus?: ExportStatus
  settingsStore?: SettingsStore
  apiMode?: 'live' | 'mock'
  shortcutsBlocked?: boolean
  latestExportUrl?: string
  onReload?: () => void
  onSettingsChange?: (settings: UiSettings) => void
  /** Controlled dialog state; omit for internal state. */
  dialog?: CommandDialog
  onDialogChange?: (dialog: CommandDialog) => void
}

function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null
  if (!el?.closest) return false
  return !!el.closest(
    'input,textarea,select,[contenteditable=""],[contenteditable="true"],.cm-editor',
  )
}

export function CommandSurface({
  actions,
  extraCommands,
  extraShortcuts,
  onExport,
  exportStatus,
  settingsStore,
  apiMode,
  shortcutsBlocked = false,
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

  useEffect(() => {
    if (shortcutsBlocked) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        e.key.toLowerCase() === 'k'
      ) {
        e.preventDefault()
        setDialog(dialog === 'palette' ? null : 'palette')
      } else if (
        e.key === '?' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !dialog &&
        !isTypingTarget(e.target)
      ) {
        e.preventDefault()
        setDialog('help')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, setDialog, shortcutsBlocked])

  const commands = useMemo(
    () =>
      buildCommands({
        actions,
        extraCommands,
        canExport: !!onExport,
        open: (d) => setDialog(d),
      }),
    [actions, extraCommands, onExport, setDialog],
  )
  const shortcuts = useMemo(
    () => buildShortcuts(extraShortcuts),
    [extraShortcuts],
  )
  const close = () => setDialog(null)

  return (
    <>
      {dialog === 'palette' && (
        <CommandPalette commands={commands} onClose={close} />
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
        <ShortcutsHelp shortcuts={shortcuts} onClose={close} />
      )}
    </>
  )
}
