import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  api,
  type BuildMetadata,
  type Job,
  type Project,
  type SlideSummary,
} from '../../api'
import { useBuildOutputs } from './useBuildOutputs'

vi.mock('../../api', () => ({ api: { buildMetadata: vi.fn() } }))

const lookup = vi.mocked(api.buildMetadata)
const manifest: Project['manifest'] = {
  version: 1,
  title: 'Test',
  author: '',
  slides: [],
  settings: {
    aspectRatio: '16:9',
    previewVideoQuality: 'low',
    finalVideoQuality: 'high',
  },
}

function video(
  id: string,
  status: SlideSummary['status'] = 'ready',
): SlideSummary {
  return {
    id,
    title: id,
    status,
    type: 'video',
    depth: 'core',
    pageCount: null,
    verified: false,
  }
}

function metadata(quality: 'low' | 'high'): BuildMetadata {
  return {
    builderMode: 'mock',
    inputHash: '1'.repeat(64),
    builtAt: '2026-01-01T00:00:00Z',
    pageCount: null,
    quality,
  }
}

function deferredLookup() {
  let finish!: (value: BuildMetadata | null) => void
  const pending = new Promise<BuildMetadata | null>((resolve) => {
    finish = resolve
  })
  return { pending, finish }
}

describe('build output lookups', () => {
  beforeEach(() => lookup.mockReset())

  it('discards results for an obsolete selection and build revision', async () => {
    const first = deferredLookup()
    const other = deferredLookup()
    const latest = deferredLookup()
    lookup
      .mockReturnValueOnce(first.pending)
      .mockReturnValueOnce(other.pending)
      .mockReturnValueOnce(latest.pending)
    const originalSlide = video('001-test')
    const otherSlide = video('002-other')
    const job: Job = {
      id: 'build-all-1',
      kind: 'build-all',
      slideId: null,
      quality: null,
      status: 'succeeded',
      progress: 1,
      startedAt: null,
      finishedAt: null,
    }
    const { rerender, result } = renderHook(
      ({ slide, jobs }: { slide: SlideSummary; jobs: Job[] }) =>
        useBuildOutputs(manifest, [slide], jobs),
      { initialProps: { slide: originalSlide, jobs: [] } },
    )
    await waitFor(() =>
      expect(lookup).toHaveBeenNthCalledWith(1, originalSlide.id),
    )
    rerender({ slide: otherSlide, jobs: [] })
    await waitFor(() =>
      expect(lookup).toHaveBeenNthCalledWith(2, otherSlide.id),
    )
    rerender({ slide: originalSlide, jobs: [job] })
    await waitFor(() =>
      expect(lookup).toHaveBeenNthCalledWith(3, originalSlide.id),
    )
    expect(result.current.checking).toBe(true)
    await act(async () => latest.finish(metadata('high')))
    await act(async () => {
      first.finish(metadata('low'))
      other.finish(metadata('low'))
    })
    expect(result.current.outputs.get(originalSlide.id)).toMatchObject({
      quality: 'high',
    })
    expect(result.current.outputs.has(otherSlide.id)).toBe(false)
  })

  it('does not request never-built slides or drain obsolete preflight requests', async () => {
    const slow = deferredLookup()
    const slides = [
      video('000-never-built', 'never-built'),
      ...Array.from({ length: 8 }, (_, index) => video(`00${index + 1}-test`)),
    ]
    lookup.mockReturnValue(slow.pending)
    const { unmount } = renderHook(() => useBuildOutputs(manifest, slides, []))
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(4))
    expect(lookup).not.toHaveBeenCalledWith('000-never-built')
    unmount()
    await act(async () => slow.finish(null))
    expect(lookup).toHaveBeenCalledTimes(4)
  })
})
