import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpApiClient } from './HttpApiClient'

afterEach(() => vi.unstubAllGlobals())

it('uploads raw file bytes and encodes the filename separately', async () => {
  const asset = { path: 'assets/field-map.png' }
  const fetch = vi.fn().mockResolvedValue(Response.json(asset, { status: 201 }))
  vi.stubGlobal('fetch', fetch)
  const file = new File(['image bytes'], 'Field #map.PNG', {
    type: 'image/png',
  })

  await expect(
    new HttpApiClient('/slideforge/').uploadAsset(file),
  ).resolves.toEqual(asset)
  expect(fetch).toHaveBeenCalledWith(
    '/slideforge/api/assets?filename=Field%20%23map.PNG',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Asset-Mime-Type': 'image/png',
      },
      body: file,
    },
  )
})

it('derives a MIME header for browser files with missing metadata', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(
      Response.json({ path: 'assets/clip.mp4' }, { status: 201 }),
    )
  vi.stubGlobal('fetch', fetch)
  const file = new File(['video bytes'], 'clip.mp4')
  await new HttpApiClient().uploadAsset(file)
  expect(fetch).toHaveBeenCalledWith(
    '/api/assets?filename=clip.mp4',
    expect.objectContaining({
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Asset-Mime-Type': 'video/mp4',
      },
    }),
  )
})

it('sends only contract membership fields when reordering sections', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ slides: [] }))
  vi.stubGlobal('fetch', fetch)
  const section = {
    id: 'section-001',
    slides: ['001-title'],
    title: 'Examples',
    collapsed: false,
  }
  await new HttpApiClient().reorderSlides(['001-title'], [section])
  expect(fetch).toHaveBeenCalledWith(
    '/api/slides/order',
    expect.objectContaining({
      body: JSON.stringify({
        ids: ['001-title'],
        sections: [
          {
            id: 'section-001',
            slides: ['001-title'],
          },
        ],
      }),
    }),
  )
})

describe('HttpApiClient AI streaming', () => {
  const request = {
    slideId: '001-title',
    prompt: 'edit',
    contextHash: 'hash',
    consent: true as const,
  }
  const stream = (...chunks: string[]) =>
    new Response(
      new ReadableStream({
        start(controller) {
          chunks.forEach((chunk) =>
            controller.enqueue(new TextEncoder().encode(chunk)),
          )
          controller.close()
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
    )
  const propose = (response: Response, onDelta = vi.fn()) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
    return new HttpApiClient().aiPropose(request, {
      signal: new AbortController().signal,
      onDelta,
    })
  }

  it('reassembles events split across chunks', async () => {
    const onDelta = vi.fn()
    await expect(
      propose(
        stream(
          'event: delta\ndata: {"te',
          'xt":"a"}\n\nevent: proposal\ndata: {"proposalId":"p"}\n\n',
        ),
        onDelta,
      ),
    ).resolves.toEqual({ proposalId: 'p' })
    expect(onDelta).toHaveBeenCalledWith('a')
  })

  it('raises stream errors, JSON errors and truncated streams', async () => {
    await expect(
      propose(
        stream(
          'event: error\ndata: {"code":"AI_RATE_LIMITED","message":"Slow down"}\n\n',
        ),
      ),
    ).rejects.toMatchObject({ code: 'AI_RATE_LIMITED', message: 'Slow down' })
    await expect(
      propose(
        Response.json(
          { error: { code: 'AI_NOT_CONFIGURED', message: 'No key' } },
          { status: 503 },
        ),
      ),
    ).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED' })
    await expect(propose(stream())).rejects.toMatchObject({
      code: 'AI_PROVIDER_ERROR',
    })
  })
})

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

  it('encodes literal project search parameters and forwards cancellation', async () => {
    const result = { matches: [], truncated: false }
    const fetch = vi.fn().mockResolvedValue(Response.json(result))
    vi.stubGlobal('fetch', fetch)
    const client = new HttpApiClient('/slideforge/')
    const signal = new AbortController().signal
    await expect(
      client.searchFiles(
        {
          query: 'x & y\\',
          directory: 'slides/002-magnetic-flux',
          caseSensitive: false,
          limit: 2,
        },
        signal,
      ),
    ).resolves.toEqual(result)
    expect(fetch).toHaveBeenCalledWith(
      '/slideforge/api/files/search?query=x+%26+y%5C&directory=slides%2F002-magnetic-flux&caseSensitive=false&limit=2',
      expect.objectContaining({ signal }),
    )
  })

  describe('HttpApiClient file writes', () => {
    it('sends the last-read hash and returns the hash for the saved version', async () => {
      const expectedHash = '1'.repeat(64)
      const nextHash = '2'.repeat(64)
      const file = {
        path: 'slides/001-title/slide.tex',
        content: 'updated source',
        expectedHash,
      }
      const fetch = vi.fn().mockResolvedValue(
        Response.json({
          path: file.path,
          written: true,
          expectedHash: nextHash,
        }),
      )
      vi.stubGlobal('fetch', fetch)
      const client = new HttpApiClient('/slideforge/')

      await expect(client.writeFile(file)).resolves.toEqual({
        path: file.path,
        written: true,
        expectedHash: nextHash,
      })
      expect(fetch).toHaveBeenCalledWith(
        '/slideforge/api/files',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify(file),
        }),
      )
    })
  })
})

it('uses keepalive for closing-page updates that browsers accept', async () => {
  const fetch = vi.fn(async () => Response.json({}))
  vi.stubGlobal('fetch', fetch)
  const client = new HttpApiClient()
  await client.updateSlide('001', { notes: 'short' }, { keepalive: true })
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/slides/001',
    expect.objectContaining({ method: 'PATCH', keepalive: true }),
  )
  await client.updateSlide(
    '001',
    { notes: 'é'.repeat(40_000) },
    { keepalive: true },
  )
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/slides/001',
    expect.not.objectContaining({ keepalive: true }),
  )
})
