export type ThemePreference = 'system' | 'graphite' | 'paper'

export interface UiSettings {
  theme: ThemePreference
  editorFontSize: number
  autosave: boolean
  apiBaseUrl: string
  view: ViewPreset
  consoleOpen: boolean
  notesOpen: boolean
  navigatorOpen: boolean
  textPanelOpen: boolean
  ribbonCollapsed: boolean
}

export type DepthFilter = 'full' | 'core' | 'skip-appendix'
export type VideoSlideMode = 'skip' | 'placeholder' | 'text'
export type PaperSize = 'slide' | 'a4' | 'letter'

/** Matches POST /api/export/pdf body. */
export interface ExportPdfOptions {
  depthFilter: DepthFilter
  videoSlides: VideoSlideMode
  slideIds?: string[]
  slideNumbers?: boolean
  paper?: PaperSize
  orientation?: 'landscape' | 'portrait'
}

/** Host-reported outcome of an accepted export request. Only a job id counts as accepted. */
export interface ExportSubmitResult {
  jobId: string
  downloadUrl?: string
}

export interface ExportStatus {
  state: 'idle' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  message?: string
  downloadUrl?: string
}

export type ViewPreset = 'split' | 'code' | 'preview'

/** Optional handlers; a missing handler renders the command disabled. */
export interface WorkspaceActions {
  buildSlide?: () => void
  /** Why the selected slide has nothing to build. */
  buildSlideBlocker?: string
  buildAll?: () => void
  newSlide?: () => void
  duplicateSlide?: () => void
  deleteSlide?: () => void
  setView?: (view: ViewPreset) => void
  present?: () => void
  presentFromCurrent?: () => void
}

export interface WorkspaceCommand {
  id: string
  title: string
  group: string
  shortcut?: string
  keywords?: string[]
  disabled?: boolean
  disabledReason?: string
  run: () => void
}

export interface ShortcutEntry {
  keys: string
  label: string
  group: string
}
