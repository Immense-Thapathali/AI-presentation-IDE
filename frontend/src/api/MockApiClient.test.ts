import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockApiClient, mockControls } from './MockApiClient'
import { deckEngine } from '../features/engines'

const client = new MockApiClient()

beforeEach(() => {
  mockControls.reset()
  mockControls.setStepMs(10)
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('MockApiClient', () => {
  it('refuses to build an interactive slide and skips it in a deck build', async () => {
    const slide = await client.createSlide({
      type: 'interactive',
      title: 'Live',
    })
    await expect(client.buildSlide(slide.id)).rejects.toMatchObject({
      code: 'INVALID_SLIDE',
    })
    await client.buildAll()
    await vi.runAllTimersAsync()
    const { slides } = await client.project()
    expect(slides.find(({ id }) => id === slide.id)?.status).toBe('never-built')
  })

  it('returns contract-shaped project and health data', async () => {
    const health = await client.health()
    const project = await client.project()
    expect(health.builderMode).toBe('mock')
    expect(project.manifest.settings.aspectRatio).toBe('16:9')
    expect(project.slides).toHaveLength(3)
  })

  it('searches current saved project text literally with optional scope and bounds', async () => {
    const path = 'slides/002-magnetic-flux/slide.tex'
    await client.writeFile({ path, content: 'title\nA.B a.b\n' })
    await expect(
      client.searchFiles({
        query: 'a.b',
        directory: 'slides/002-magnetic-flux',
        limit: 1,
      }),
    ).resolves.toEqual({
      matches: [{ path, line: 2, column: 1, text: 'A.B a.b' }],
      truncated: true,
    })
    await expect(
      client.searchFiles({
        query: 'a.b',
        caseSensitive: true,
        limit: 1,
      }),
    ).resolves.toEqual({
      matches: [{ path, line: 2, column: 5, text: 'A.B a.b' }],
      truncated: false,
    })
    await expect(
      client.searchFiles({ query: 'a.b', directory: '../outside' }),
    ).rejects.toMatchObject({ code: 'INVALID_PATH' })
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
      expect.stringContaining('Mock Kernova Slides template'),
    )
  })

  it('creates Typst decks with Typst sources and keeps them per project', async () => {
    const created = await client.createProject({
      path: './typst',
      title: 'Typst lecture',
      engine: 'typst',
    })
    expect(deckEngine(created.manifest)).toBe('typst')
    const slide = await client.createSlide({ type: 'text', title: 'Flux' })
    await expect(
      client.readFile(`slides/${slide.id}/slide.typ`),
    ).resolves.toHaveProperty(
      'content',
      '#import "/template/deck.typ": *\n\n== Flux\n',
    )
    await expect(client.readFile('template/deck.typ')).resolves.toBeDefined()

    const demo = await client.openProject({ path: './demo-lecture' })
    expect(deckEngine(demo.manifest)).toBe('beamer')
    const reopened = await client.openProject({ path: './typst' })
    expect(deckEngine(reopened.manifest)).toBe('typst')
  })

  it('creates interactive slides with validated declarations and a fallback in either deck engine', async () => {
    for (const engine of ['beamer', 'typst'] as const) {
      await client.createProject({
        path: `./${engine}`,
        title: `${engine} interactive`,
        engine,
      })
      const slide = await client.createSlide({
        type: 'interactive',
        title: 'Wave canvas',
        parameters: {
          amplitude: { type: 'number', default: 1, min: 0, max: 4 },
          animated: { type: 'boolean', default: true },
          palette: {
            type: 'select',
            default: 'blue',
            options: ['blue', 'green'],
          },
        },
      })
      expect(slide.type).toBe('interactive')
      await expect(
        client.readFile(`slides/${slide.id}/slide.js`),
      ).resolves.toHaveProperty('content', '')
      const metadata = JSON.parse(
        (await client.readFile(`slides/${slide.id}/slide.json`)).content,
      )
      expect(metadata.parameters.amplitude).toMatchObject({
        default: 1,
        min: 0,
        max: 4,
      })
      expect(metadata.fallback).toBe('fallback.png')
      expect(client.interactiveFallbackUrl(slide.id)).toBeTruthy()
      const duplicate = await client.duplicateSlide(slide.id)
      const duplicatedMetadata = JSON.parse(
        (await client.readFile(`slides/${duplicate.id}/slide.json`)).content,
      )
      expect(duplicatedMetadata.parameters).toEqual(metadata.parameters)
    }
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

  it('creates imported video slides from project assets', async () => {
    const mp4 = new File(
      [new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70])],
      'experiment.mp4',
      { type: 'video/mp4' },
    )
    const poster = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      'experiment-poster.png',
      { type: 'image/png' },
    )
    const mediaAsset = await client.uploadAsset(mp4)
    const posterAsset = await client.uploadAsset(poster)
    const slide = await client.createSlide({
      type: 'video',
      title: 'Experiment',
      mediaPath: mediaAsset.path,
      posterPath: posterAsset.path,
    })

    expect(slide).toMatchObject({
      videoSource: 'imported',
      verified: null,
      status: 'ready',
    })
    await expect(
      client.readFile(`slides/${slide.id}/scene.py`),
    ).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' })
    const duplicate = await client.duplicateSlide(slide.id)
    expect(duplicate).toMatchObject({
      type: 'video',
      videoSource: 'imported',
      verified: null,
      status: 'ready',
    })
    await expect(
      client.readFile(`slides/${duplicate.id}/slide.json`),
    ).resolves.toHaveProperty(
      'content',
      expect.stringContaining('"media": "assets/experiment.mp4"'),
    )
  })

  it('creates and reorders sections without losing slide content', async () => {
    const first = await client.createSection('Fundamentals')
    const second = await client.createSection('Examples')
    await client.updateSection(first.id, { collapsed: true })
    await client.reorderSlides(
      ['002-magnetic-flux', '003-faradays-law', '001-title'],
      [
        { id: first.id, slides: ['002-magnetic-flux', '003-faradays-law'] },
        { id: second.id, slides: ['001-title'] },
      ],
    )
    let project = await client.project()
    expect(project.manifest.sections).toMatchObject([
      {
        id: first.id,
        title: 'Fundamentals',
        collapsed: true,
        slides: ['002-magnetic-flux', '003-faradays-law'],
      },
      { id: second.id, slides: ['001-title'] },
    ])
    expect(project.manifest.slides).toEqual([
      '002-magnetic-flux',
      '003-faradays-law',
      '001-title',
    ])
    await client.reorderSections([second.id, first.id])
    project = await client.project()
    expect(project.manifest.slides).toEqual([
      '001-title',
      '002-magnetic-flux',
      '003-faradays-law',
    ])
    await client.reorderSlides(project.manifest.slides, [
      { id: second.id, slides: [] },
      { id: first.id, slides: project.manifest.slides },
    ])
    await expect(client.deleteSection(second.id)).resolves.toBeUndefined()
    await expect(client.deleteSection(first.id)).rejects.toMatchObject({
      code: 'SECTION_NOT_EMPTY',
    })
  })

  it('persists global and per-video playback preferences', async () => {
    const project = await client.updateProjectSettings({
      videoAutoplay: true,
    })
    expect(project.manifest.settings.videoAutoplay).toBe(true)
    const slide = await client.updateSlide('003-faradays-law', {
      autoplay: false,
      volume: 0.4,
    })
    expect(slide.id).toBe('003-faradays-law')
    const metadata = await client.readFile('slides/003-faradays-law/slide.json')
    expect(JSON.parse(metadata.content)).toMatchObject({
      autoplay: false,
      volume: 0.4,
    })
  })

  it('keeps project edits isolated and cancels pending jobs on project switch', async () => {
    const path = 'slides/001-title/slide.tex'
    await client.writeFile({ path, content: 'Only in the demo project' })
    const job = await client.buildSlide('001-title')
    await client.createProject({ path: './other', title: 'Other lecture' })
    await vi.advanceTimersByTimeAsync(30)
    expect((await client.readFile(path)).content).not.toContain(
      'Only in the demo project',
    )
    expect(await client.jobs()).toEqual([])
    await client.openProject({ path: './demo-lecture' })
    expect((await client.readFile(path)).content).toBe(
      'Only in the demo project',
    )
    expect(await client.jobs()).toContainEqual(
      expect.objectContaining({ id: job.id, status: 'cancelled' }),
    )
  })

  it('duplicates and deletes a slide with its metadata and source', async () => {
    const source = '003-faradays-law'
    const copy = await client.duplicateSlide(source)
    const data = await client.readFile(`slides/${copy.id}/slide.json`)
    expect(JSON.parse(data.content)).toMatchObject({
      id: copy.id,
      type: 'video',
      scene: 'scene.py',
    })
    expect(
      (await client.readFile(`slides/${copy.id}/scene.py`)).content,
    ).toContain('class Scene')
    await client.deleteSlide(copy.id)
    await expect(client.readFile(data.path)).rejects.toMatchObject({
      code: 'FILE_NOT_FOUND',
    })
  })

  it('publishes progress and a diagnostic for MOCK_ERROR', async () => {
    const names: string[] = []
    client.subscribe((event) => names.push(event.name))
    const path = 'slides/001-title/slide.tex'
    await expect(
      client.writeFile({
        path,
        content: 'one\nMOCK_ERROR\n',
      }),
    ).resolves.toEqual({ path, written: true })
    const job = await client.buildSlide('001-title')
    await vi.advanceTimersByTimeAsync(30)
    const finished = (await client.jobs()).find((item) => item.id === job.id)
    expect(finished?.status).toBe('failed')
    expect(names).toEqual(
      expect.arrayContaining([
        'job.created',
        'job.updated',
        'file.changed',
        'slide.status',
        'diagnostics.updated',
        'project.reloaded',
      ]),
    )
    expect(await client.diagnostics('001-title')).toHaveLength(1)
  })
})
