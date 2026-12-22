import { HttpApiClient } from './HttpApiClient'
import { MockApiClient } from './MockApiClient'
import type { ApiClient } from './client'

export type { ApiClient } from './client'
export { ApiClientError } from './client'
export type * from './types'

const mode = import.meta.env.VITE_API_MODE ?? 'mock'
const baseUrl = import.meta.env.VITE_API_BASE_URL ?? ''

export const api: ApiClient =
  mode === 'live' ? new HttpApiClient(baseUrl) : new MockApiClient()

if (import.meta.env.DEV) {
  console.info(`[SlideForge] API mode: ${mode}`)
}
