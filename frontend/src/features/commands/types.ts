export type ThemePreference = 'system' | 'graphite' | 'paper'

export interface UiSettings {
  theme: ThemePreference
  editorFontSize: number
  autosave: boolean
  apiBaseUrl: string
}

export type DepthFilter = 'full' | 'core' | 'skip-appendix'
export type VideoSlideMode = 'skip' | 'placeholder'

/** Matches POST /api/export/pdf body. */
export interface ExportPdfOptions {
  depthFilter: DepthFilter
  videoSlides: VideoSlideMode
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
  buildAll?: () => void
  newSlide?: () => void
  duplicateSlide?: () => void
  deleteSlide?: () => void
  setView?: (view: ViewPreset) => void
  present?: () => void
  togglePen?: () => void
  toggleLaser?: () => void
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
