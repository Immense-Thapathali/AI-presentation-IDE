import { useState } from 'react'
import { Dialog, DialogHeader } from './Dialog'
import {
  FONT_SIZE_RANGE,
  THEMES,
  validateApiBaseUrl,
  type SettingsStore,
} from './settingsStore'
import { useSettings } from './useSettings'
import type { ThemePreference } from './types'

export function SettingsDialog({
  onClose,
  store,
  apiMode = 'live',
  onReload = () => window.location.reload(),
}: {
  onClose: () => void
  store?: SettingsStore
  apiMode?: 'live' | 'mock'
  onReload?: () => void
}) {
  const { settings, update, reset } = useSettings(store)
  const [url, setUrl] = useState(settings.apiBaseUrl)
  const urlError = validateApiBaseUrl(url)
  const [initialUrl] = useState(settings.apiBaseUrl)
  const changed = settings.apiBaseUrl !== initialUrl

  return (
    <Dialog title="Settings" onClose={onClose}>
      <DialogHeader title="Settings" onClose={onClose} />
      <div className="cmd-body">
        <h3 className="cmd-section">Appearance</h3>
        <label className="cmd-row">
          <span>Theme</span>
          <select
            value={settings.theme}
            onChange={(e) =>
              update({ theme: e.target.value as ThemePreference })
            }
          >
            {THEMES.map((t) => (
              <option key={t} value={t}>
                {t === 'system'
                  ? 'Same as this computer'
                  : t === 'graphite'
                    ? 'Dark'
                    : 'Light'}
              </option>
            ))}
          </select>
        </label>
        <h3 className="cmd-section">Editing</h3>
        <label className="cmd-row">
          <span>Editor font size</span>
          <input
            type="number"
            min={FONT_SIZE_RANGE.min}
            max={FONT_SIZE_RANGE.max}
            value={settings.editorFontSize}
            onChange={(e) => update({ editorFontSize: Number(e.target.value) })}
          />
        </label>
        <label className="cmd-row">
          <span>Autosave</span>
          <input
            className="switch"
            type="checkbox"
            checked={settings.autosave}
            onChange={(e) => update({ autosave: e.target.checked })}
          />
        </label>
        <h3 className="cmd-section">Advanced</h3>
        <label className="cmd-row">
          <span>API base URL</span>
          <input
            type="text"
            value={url}
            placeholder="Same origin"
            aria-invalid={urlError ? true : undefined}
            aria-describedby="cmd-url-error"
            onChange={(e) => {
              setUrl(e.target.value)
              if (!validateApiBaseUrl(e.target.value))
                update({ apiBaseUrl: e.target.value })
            }}
          />
        </label>
        <p id="cmd-url-error" className="cmd-error" role="alert">
          {urlError}
        </p>
        {apiMode === 'mock' ? (
          <p className="cmd-status" role="note">
            Mock mode: the API base URL is saved but not used.
          </p>
        ) : (
          changed && (
            <p className="cmd-warn" role="status">
              Reload required: the API base URL only applies after the app
              restarts.{' '}
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={onReload}
              >
                Reload now
              </button>
            </p>
          )
        )}
        <footer className="cmd-footer">
          <button
            type="button"
            className="button button-ghost"
            onClick={() => {
              setUrl(reset().apiBaseUrl)
            }}
          >
            Reset
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={onClose}
          >
            Done
          </button>
        </footer>
      </div>
    </Dialog>
  )
}
