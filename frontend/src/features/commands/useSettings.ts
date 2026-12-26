import { useCallback, useSyncExternalStore } from 'react'
import { settingsStore, type SettingsStore } from './settingsStore'
import type { UiSettings } from './types'

export function useSettings(store: SettingsStore = settingsStore) {
  const settings = useSyncExternalStore(store.subscribe, store.get, store.get)
  const update = useCallback(
    (patch: Partial<UiSettings>) => store.update(patch),
    [store],
  )
  return { settings, update, reset: store.reset }
}
