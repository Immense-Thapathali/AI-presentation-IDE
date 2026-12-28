import { HttpApiClient } from './HttpApiClient'
import { MockApiClient } from './MockApiClient'
import type { ApiClient } from './client'
import { settingsStore } from '../features/commands/settingsStore'

export type { ApiClient } from './client'
export { ApiClientError } from './client'
export type * from './types'

export const apiMode =
  import.meta.env.VITE_API_MODE === 'live' ? 'live' : 'mock'
const baseUrl =
  settingsStore.get().apiBaseUrl || (import.meta.env.VITE_API_BASE_URL ?? '')

export const api: ApiClient =
  apiMode === 'live' ? new HttpApiClient(baseUrl) : new MockApiClient()

if (import.meta.env.DEV) {
  console.info(`[Kernova Slides] API mode: ${apiMode}`)
}
