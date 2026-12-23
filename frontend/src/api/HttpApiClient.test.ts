import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpApiClient } from './HttpApiClient'

afterEach(() => vi.unstubAllGlobals())

describe('HttpApiClient build metadata', () => {
  const client = new HttpApiClient('/slideforge/')
  const id = '004-coil-demo'

  it('requests the artifact fresh and returns the recorded video quality', async () => {
    const metadata = {
      inputHash: '1'.repeat(64),
      builtAt: '2026-01-01T00:00:00Z',
      builderMode: 'mock',
      pageCount: null,
      quality: 'low',
    }
    const fetch = vi.fn().mockResolvedValue(Response.json(metadata))
    vi.stubGlobal('fetch', fetch)

    await expect(client.buildMetadata(id)).resolves.toEqual(metadata)
    expect(fetch).toHaveBeenCalledWith(
      '/slideforge/artifacts/004-coil-demo/build/meta.json',
      expect.objectContaining({ cache: 'no-store' }),
    )
  })

  it('distinguishes a missing artifact from an unavailable route', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: 'FILE_NOT_FOUND', message: 'Not built' } },
          { status: 404 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: 'NOT_FOUND', message: 'No route' } },
          { status: 404 },
        ),
      )
    vi.stubGlobal('fetch', fetch)

    await expect(client.buildMetadata(id)).resolves.toBeNull()
    await expect(client.buildMetadata(id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No route',
    })
  })
})
