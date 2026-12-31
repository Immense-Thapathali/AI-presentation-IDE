import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, type BuildMetadata, type SlideSummary } from '../../api'
import { acquirePdf } from '../output/pdfCache'
import { SlideThumbnail } from './SlideThumbnail'

vi.mock('../output/pdfCache', () => ({
  acquirePdf: vi.fn(() => ({
    promise: new Promise(() => {}),
    release: () => {},
  })),
}))

const slide: SlideSummary = {
  id: '001',
  title: 'One',
  type: 'text',
  depth: 'core',
  status: 'never-built',
  pageCount: null,
  verified: false,
}
const metadata = (builderMode: 'mock' | 'real', builtAt: string) =>
  ({
    builderMode,
    builtAt,
    inputHash: 'hash',
    pageCount: 1,
    quality: null,
  }) as BuildMetadata

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        private report: (entries: { isIntersecting: boolean }[]) => void,
      ) {}
      observe() {
        this.report([{ isIntersecting: true }])
      }
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(
        private report: (entries: { contentRect: { width: number } }[]) => void,
      ) {}
      observe() {
        this.report([{ contentRect: { width: 160 } }])
      }
      disconnect() {}
    },
  )
  vi.spyOn(api, 'artifactUrl').mockReturnValue('/slide.pdf')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(acquirePdf).mockClear()
})

it('shows each new build without a page count or a succeeded job', async () => {
  const lookup = vi
    .spyOn(api, 'buildMetadata')
    .mockResolvedValue(metadata('mock', '1'))
  const { container, rerender } = render(<SlideThumbnail slide={slide} />)
  const thumbnail = container.querySelector('.source-thumbnail')!
  expect(thumbnail).toHaveAttribute('data-empty', 'true')
  expect(lookup).not.toHaveBeenCalled()

  const loaded = () => vi.mocked(acquirePdf).mock.lastCall?.[0]
  rerender(<SlideThumbnail slide={{ ...slide, status: 'ready' }} />)
  await waitFor(() => expect(loaded()).toContain('mock%3A1'))
  expect(thumbnail).toHaveAttribute('data-empty', 'false')

  lookup.mockResolvedValue(metadata('real', '2'))
  rerender(<SlideThumbnail slide={{ ...slide, status: 'building' }} />)
  expect(thumbnail).toHaveAttribute('data-empty', 'false')
  rerender(<SlideThumbnail slide={{ ...slide, status: 'ready' }} />)
  await waitFor(() => expect(loaded()).toContain('real%3A2'))

  lookup.mockResolvedValue(metadata('real', '3'))
  await act(async () => {
    rerender(
      <SlideThumbnail slide={{ ...slide, status: 'ready' }} lastJobId="j" />,
    )
  })
  await waitFor(() => expect(loaded()).toContain('real%3A3'))
})
