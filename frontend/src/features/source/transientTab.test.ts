import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'
import { useSourceStore } from './useSourceWorkspace'

const path = (id: string) => `slides/${id}/slide.tex`
const store = () => useSourceStore.getState()
const select = (id: string) =>
  store().openFile({ path: path(id) }, { transient: true })

beforeEach(() => {
  vi.spyOn(api, 'readFile').mockImplementation(async (file) => ({
    path: file,
    content: file,
    expectedHash: 'hash',
  }))
  useWorkspaceStore.setState((state) => ({
    projectEpoch: state.projectEpoch + 1,
  }))
})
afterEach(() => vi.restoreAllMocks())

it('reuses the tab of a selected slide until it is edited or opened', async () => {
  await select('a')
  await select('b')
  expect(store().openPaths).toEqual([path('b')])

  store().setContent(path('b'), 'edited')
  await select('c')
  await store().openFile({ path: path('c') })
  await select('d')
  await select('e')
  expect(store().openPaths).toEqual([path('b'), path('c'), path('e')])
  expect(store().buffers[path('b')].content).toBe('edited')
  expect(store().buffers[path('d')]).toBeUndefined()
})
