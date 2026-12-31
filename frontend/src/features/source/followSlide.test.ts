import { afterEach, expect, it, vi } from 'vitest'
import type { SlideSummary } from '../../api'
import { useSourceStore } from './useSourceWorkspace'

const slide = (id: string) => ({ id, type: 'text' }) as SlideSummary
const initial = useSourceStore.getState()

afterEach(() => useSourceStore.setState(initial, true))

it('keeps a file opened before the editor mounted, then follows selection', () => {
  const openFile = vi.fn(async () => {})
  const path = 'slides/002-b/slide.tex'
  useSourceStore.setState({ openFile, activePath: path, openPaths: [path] })

  useSourceStore.getState().followSlide(slide('001-a'))
  useSourceStore.getState().followSlide(slide('001-a'))
  expect(openFile).not.toHaveBeenCalled()

  useSourceStore.getState().followSlide(slide('003-c'))
  expect(openFile).toHaveBeenCalledWith(
    { path: 'slides/003-c/slide.tex' },
    { transient: true },
  )
})
