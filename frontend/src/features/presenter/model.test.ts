import { describe, expect, it, vi } from 'vitest'
import type { BuildMetadata, SlideSummary } from '../../api'
import { resolveBuildOutput } from '../output/artifacts'
import {
  buildDeck,
  filterSlides,
  parseSlideDetails,
  startIndexFor,
  step,
} from './model'

function summary(
  id: string,
  overrides: Partial<SlideSummary> = {},
): SlideSummary {
  return {
    id,
    title: id,
    type: 'text',
    depth: 'core',
    status: 'ready',
    pageCount: 1,
    verified: null,
    ...overrides,
  }
}

function built(
  type: SlideSummary['type'],
  metadata: Partial<BuildMetadata> = {},
) {
  return resolveBuildOutput(type, {
    builderMode: 'mock',
    inputHash: '1'.repeat(64),
    builtAt: '2026-01-01T00:00:00Z',
    pageCount: type === 'text' ? 1 : null,
    ...metadata,
  })
}

describe('presenter deck', () => {
  it('opens on the chosen slide, the next available one, or the last before it', () => {
    const order = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
    const deck = [{ id: 'a' }, { id: 'c' }]
    expect(startIndexFor(order, deck, 'c')).toBe(1)
    expect(startIndexFor(order, deck, 'b')).toBe(1)
    expect(startIndexFor(order, deck, 'd')).toBe(1)
    expect(startIndexFor(order, deck, null)).toBe(0)
    expect(startIndexFor(order, deck, 'deleted')).toBe(0)
    expect(startIndexFor(order, [], 'a')).toBe(0)
  })

  it('reads bounded per-video autoplay and volume settings', () => {
    expect(
      parseSlideDetails(
        JSON.stringify({
          notes: 'speaker notes',
          caption: 'clip',
          autoplay: false,
          volume: 0.35,
        }),
      ),
    ).toEqual({
      notes: 'speaker notes',
      caption: 'clip',
      autoplay: false,
      volume: 0.35,
      interactiveParameters: {},
      interactiveValues: {},
    })
    expect(parseSlideDetails('{"autoplay":"yes","volume":4}')).toMatchObject({
      autoplay: null,
      volume: 1,
    })
  })
  it('uses imported video and poster endpoints without a build output', () => {
    const resolve = vi.fn((id, kind) => `${id}/${kind}`)
    const slides = buildDeck(
      [
        summary('imported', {
          type: 'video',
          videoSource: 'imported',
          status: 'ready',
          pageCount: null,
          verified: null,
        }),
      ],
      new Map(),
      vi.fn(),
      resolve,
    )
    expect(slides).toEqual([
      {
        id: 'imported',
        title: 'imported',
        type: 'video',
        url: 'imported/media',
        poster: 'imported/poster',
        mock: false,
      },
    ])
  })

  it('keeps interactive slides in the deck using their static fallback without a build', () => {
    const resolveFallback = vi.fn((id) => `${id}/fallback`)
    const slides = buildDeck(
      [
        summary('canvas', {
          type: 'interactive',
          status: 'never-built',
          pageCount: null,
        }),
      ],
      new Map(),
      vi.fn(),
      undefined,
      resolveFallback,
    )
    expect(slides).toEqual([
      {
        id: 'canvas',
        title: 'canvas',
        type: 'interactive',
        fallback: 'canvas/fallback',
        url: 'canvas/fallback',
        mock: false,
      },
    ])
    expect(resolveFallback).toHaveBeenCalledWith('canvas')
  })

  it('applies depth before selecting available outputs, retaining a previous PDF', () => {
    const summaries = [
      summary('core'),
      summary('deep', {
        depth: 'deep-dive',
        status: 'failed',
        pageCount: 2,
      }),
      summary('appendix', { depth: 'appendix' }),
      summary('missing', { status: 'never-built', pageCount: null }),
      summary('failed', { status: 'failed', pageCount: null }),
    ]
    const outputs = new Map([
      ['core', built('text')],
      ['deep', built('text', { pageCount: 2 })],
    ])
    const resolve = vi.fn((id, file) => `${id}/${file}`)
    expect(
      buildDeck(filterSlides(summaries, 'skip-appendix'), outputs, resolve).map(
        ({ id }) => id,
      ),
    ).toEqual(['core', 'deep'])
    expect(resolve.mock.calls).toEqual([
      ['core', 'slide.pdf'],
      ['deep', 'slide.pdf'],
    ])
    expect(filterSlides(summaries, 'core').map(({ id }) => id)).toEqual([
      'core',
      'missing',
      'failed',
    ])
  })

  it('uses only the saved video quality, independent of readiness and verification', () => {
    const video = { type: 'video', pageCount: null } as const
    const resolve = vi.fn((id, file) => `${id}/${file}`)
    const slides = buildDeck(
      [
        summary('low', { ...video, verified: true, status: 'failed' }),
        summary('high', { ...video, verified: false, status: 'stale' }),
        summary('missing', { ...video, verified: true }),
      ],
      new Map([
        ['low', built('video', { quality: 'low', builderMode: 'real' })],
        ['high', built('video', { quality: 'high' })],
        ['missing', built('video')],
      ]),
      resolve,
    )
    expect(slides).toMatchObject([
      { id: 'low', mock: false },
      { id: 'high', mock: true },
    ])
    expect(resolve.mock.calls).toEqual([
      ['low', 'scene.low.mp4'],
      ['low', 'poster.png'],
      ['high', 'scene.high.mp4'],
      ['high', 'poster.png'],
    ])
  })

  it('steps through PDF overlays before moving slides and honors actual page counts', () => {
    const slides = buildDeck(
      [summary('overlays', { pageCount: 4 }), summary('end')],
      new Map([
        ['overlays', built('text', { pageCount: 2 })],
        ['end', built('text')],
      ]),
      (id, file) => `${id}/${file}`,
    )
    const actualCounts = { overlays: 2 }
    const first = { index: 0, page: 1 }
    const secondPage = { index: 0, page: 2 }
    const last = { index: 1, page: 1 }
    expect(step(slides, secondPage, {}, 1)).toEqual(last)
    expect(step(slides, first, actualCounts, -1)).toBeNull()
    expect(step(slides, first, actualCounts, 1)).toEqual(secondPage)
    expect(step(slides, secondPage, actualCounts, 1)).toEqual(last)
    expect(step(slides, last, actualCounts, -1)).toEqual(secondPage)
    expect(step(slides, last, actualCounts, 1)).toBeNull()
  })
})
