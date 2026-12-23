import { describe, expect, it, vi } from 'vitest'
import type { SlideSummary } from '../../api'
import { buildDeck, filterSlides, step } from './model'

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

describe('presenter deck', () => {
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
    const resolve = vi.fn((id, file) => `${id}/${file}`)
    expect(
      buildDeck(filterSlides(summaries, 'skip-appendix'), true, resolve).map(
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

  it('prefers high video after verification while retaining low as a fallback', () => {
    const [video] = buildDeck(
      [summary('motion', { type: 'video', verified: true, pageCount: null })],
      false,
      (id, file) => `${id}/${file}`,
    )
    expect(video).toMatchObject({
      urls: ['motion/scene.high.mp4', 'motion/scene.low.mp4'],
      poster: 'motion/poster.png',
    })
  })

  it('steps through PDF overlays before moving slides and honors actual page counts', () => {
    const slides = buildDeck(
      [summary('overlays', { pageCount: 4 }), summary('end')],
      true,
      (id, file) => `${id}/${file}`,
    )
    const actualCounts = { overlays: 2 }
    const first = { index: 0, page: 1 }
    const secondPage = { index: 0, page: 2 }
    const last = { index: 1, page: 1 }
    expect(step(slides, first, actualCounts, -1)).toBeNull()
    expect(step(slides, first, actualCounts, 1)).toEqual(secondPage)
    expect(step(slides, secondPage, actualCounts, 1)).toEqual(last)
    expect(step(slides, last, actualCounts, -1)).toEqual(secondPage)
    expect(step(slides, last, actualCounts, 1)).toBeNull()
  })
})
