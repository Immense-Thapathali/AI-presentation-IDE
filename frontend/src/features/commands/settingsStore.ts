import type { ThemePreference, UiSettings } from './types'

export const SETTINGS_STORAGE_KEY = 'slideforge.ui-settings.v1'
export const FONT_SIZE_RANGE = { min: 10, max: 24 } as const
export const THEMES: ThemePreference[] = ['system', 'graphite', 'paper']

export const DEFAULT_SETTINGS: UiSettings = {
  theme: 'system',
  editorFontSize: 13,
  autosave: true,
  apiBaseUrl: '',
  view: 'preview',
  consoleOpen: false,
  notesOpen: true,
  navigatorOpen: true,
  inspectorOpen: true,
  ribbonCollapsed: false,
}

export type SettingsListener = (settings: UiSettings) => void

export function validateApiBaseUrl(value: string): string | null {
  const v = value.trim()
  if (
    v === '' ||
    (v.startsWith('/') && !v.startsWith('//') && !v.includes('\\'))
  )
    return null
  try {
    const u = new URL(v)
    return (u.protocol === 'http:' || u.protocol === 'https:') &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
      ? null
      : 'Use an http(s) URL or a path starting with /'
  } catch {
    return 'Use an http(s) URL or a path starting with /'
  }
}

export function sanitizeSettings(input: unknown): UiSettings {
  const o = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    unknown
  >
  const size = Number(o.editorFontSize)
  return {
    theme: THEMES.includes(o.theme as ThemePreference)
      ? (o.theme as ThemePreference)
      : DEFAULT_SETTINGS.theme,
    editorFontSize:
      Number.isFinite(size) && o.editorFontSize !== null
        ? Math.min(
            FONT_SIZE_RANGE.max,
            Math.max(FONT_SIZE_RANGE.min, Math.round(size)),
          )
        : DEFAULT_SETTINGS.editorFontSize,
    autosave:
      typeof o.autosave === 'boolean' ? o.autosave : DEFAULT_SETTINGS.autosave,
    apiBaseUrl:
      typeof o.apiBaseUrl === 'string' && !validateApiBaseUrl(o.apiBaseUrl)
        ? o.apiBaseUrl.trim()
        : DEFAULT_SETTINGS.apiBaseUrl,
    view: o.view === 'code' || o.view === 'split' ? o.view : 'preview',
    consoleOpen: o.consoleOpen === true,
    notesOpen: o.notesOpen !== false,
    navigatorOpen: o.navigatorOpen !== false,
    inspectorOpen: o.inspectorOpen !== false,
    ribbonCollapsed: o.ribbonCollapsed === true,
  }
}

export interface SettingsStore {
  get(): UiSettings
  update(patch: Partial<UiSettings>): UiSettings
  reset(): UiSettings
  subscribe(listener: SettingsListener): () => void
}

/** Persists UI preferences only. Storage failures leave in-memory state intact. */
export function createSettingsStore(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof window ===
  'undefined'
    ? null
    : window.localStorage,
  key = SETTINGS_STORAGE_KEY,
): SettingsStore {
  const listeners = new Set<SettingsListener>()
  const read = (): UiSettings => {
    try {
      const raw = storage?.getItem(key)
      return raw ? sanitizeSettings(JSON.parse(raw)) : { ...DEFAULT_SETTINGS }
    } catch {
      return { ...DEFAULT_SETTINGS }
    }
  }
  let state = read()
  const commit = (next: UiSettings) => {
    state = next
    try {
      storage?.setItem(key, JSON.stringify(next))
    } catch {
      /* quota or privacy mode: keep in memory */
    }
    listeners.forEach((l) => l(state))
    return state
  }
  return {
    get: () => state,
    update: (patch) => commit(sanitizeSettings({ ...state, ...patch })),
    reset: () => commit({ ...DEFAULT_SETTINGS }),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export const settingsStore = createSettingsStore()

export function resolveTheme(theme: ThemePreference): 'graphite' | 'paper' {
  if (theme !== 'system') return theme
  const light =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-color-scheme: light)').matches
  return light ? 'paper' : 'graphite'
}

/** Optional helper the host may call to reflect settings on the document. */
export function applySettingsToDocument(
  settings: UiSettings,
  root: HTMLElement = document.documentElement,
) {
  root.dataset.theme = resolveTheme(settings.theme)
  root.style.setProperty('--editor-font-size', `${settings.editorFontSize}px`)
}
