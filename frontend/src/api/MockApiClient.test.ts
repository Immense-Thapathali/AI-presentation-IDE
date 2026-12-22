import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockApiClient, mockControls } from './MockApiClient'

const client = new MockApiClient()

beforeEach(() => {
  mockControls.reset()
  mockControls.setStepMs(10)
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('MockApiClient', () => {
  it('returns contract-shaped project and health data', async () => {
    const health = await client.health()
    const project = await client.project()
    expect(health.builderMode).toBe('mock')
    expect(project.manifest.settings.aspectRatio).toBe('16:9')
    expect(project.slides).toHaveLength(3)
  })

  it('opens and creates in-memory projects', async () => {
    await client.openProject({ path: 'C:\\Lectures\\Demo' })
    const project = await client.createProject({
      path: './new',
      title: 'New lecture',
    })
    expect(project.manifest.title).toBe('New lecture')
    expect(project.slides).toHaveLength(1)
    await expect(
      client.readFile('template/preamble.tex'),
    ).resolves.toHaveProperty(
      'content',
      expect.stringContaining('Mock SlideForge default template'),
    )
  })

  it('rejects invalid order without mutating slides', async () => {
    await expect(
      client.reorderSlides(['001-title', '001-title', '003-faradays-law']),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    expect((await client.project()).slides.map((slide) => slide.id)).toEqual([
      '001-title',
      '002-magnetic-flux',
      '003-faradays-law',
    ])
  })

  it('publishes progress and a diagnostic for MOCK_ERROR', async () => {
    const names: string[] = []
    client.subscribe((event) => names.push(event.name))
    await client.writeFile({
      path: 'slides/001-title/slide.tex',
      content: 'one\nMOCK_ERROR\n',
    })
    const job = await client.buildSlide('001-title')
    await vi.advanceTimersByTimeAsync(30)
    const finished = (await client.jobs()).find((item) => item.id === job.id)
    expect(finished?.status).toBe('failed')
    expect(names).toEqual(
      expect.arrayContaining([
        'job.created',
        'job.updated',
        'slide.status',
        'diagnostics.updated',
        'project.reloaded',
      ]),
    )
    expect(await client.diagnostics('001-title')).toHaveLength(1)
  })
})
