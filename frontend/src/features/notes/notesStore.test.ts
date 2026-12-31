import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, type SlideSummary } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'
import {
  editNotes,
  flushNotes,
  hasPendingNotes,
  readNotes,
  saveNotes,
  useNotesStore,
} from './notesStore'

const id = '001-title'
const summary = { id } as SlideSummary
const file = (notes: string) => ({
  path: `slides/${id}/slide.json`,
  content: JSON.stringify({ notes }),
  expectedHash: 'hash',
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}
const openProject = () =>
  useWorkspaceStore.setState((state) => ({
    projectEpoch: state.projectEpoch + 1,
    loading: false,
  }))

beforeEach(openProject)
afterEach(() => vi.restoreAllMocks())

it('sends pending notes with keepalive when the page closes', () => {
  const update = vi
    .spyOn(api, 'updateSlide')
    .mockReturnValue(new Promise(() => {}))
  editNotes(id, 'typed')
  void saveNotes(id)
  editNotes(id, 'typed just now')
  window.dispatchEvent(new Event('pagehide'))
  expect(update).toHaveBeenLastCalledWith(
    id,
    { notes: 'typed just now' },
    { keepalive: true },
  )
})

it('saves text typed during a save and keeps the draft when saving fails', async () => {
  const first = deferred<SlideSummary>()
  const update = vi
    .spyOn(api, 'updateSlide')
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue(summary)
  editNotes(id, 'one')
  const saved = saveNotes(id)
  editNotes(id, 'two')
  first.resolve(summary)
  await expect(saved).resolves.toBe(true)
  expect(update.mock.calls.map(([, request]) => request.notes)).toEqual([
    'one',
    'two',
  ])
  expect(hasPendingNotes()).toBe(false)

  update.mockRejectedValueOnce(new Error('Disk full.'))
  editNotes(id, 'three')
  await expect(flushNotes()).resolves.toBe(false)
  expect(useNotesStore.getState().drafts[id]).toEqual({
    text: 'three',
    error: 'Disk full.',
  })
})

it('never saves into another project with the same slide id', async () => {
  const update = vi.spyOn(api, 'updateSlide').mockResolvedValue(summary)
  editNotes(id, 'old project')
  useWorkspaceStore.setState({ loading: true })
  await saveNotes(id)
  window.dispatchEvent(new Event('pagehide'))
  openProject()
  await saveNotes(id)
  expect(update).not.toHaveBeenCalled()
  expect(hasPendingNotes()).toBe(false)
})

it('ignores a slow read that finishes after newer notes were saved', async () => {
  vi.spyOn(api, 'updateSlide').mockResolvedValue(summary)
  const slow = deferred<ReturnType<typeof file>>()
  vi.spyOn(api, 'readFile').mockReturnValueOnce(slow.promise)
  const read = readNotes(id)
  editNotes(id, 'newer')
  await saveNotes(id)
  slow.resolve(file('older'))
  await read
  expect(useNotesStore.getState().saved[id]).toBe('newer')
})

it('drops the draft of a deleted slide', () => {
  const project = (slides: SlideSummary[]) =>
    ({ manifest: {}, slides }) as unknown as ReturnType<
      typeof useWorkspaceStore.getState
    >['project']
  useWorkspaceStore.setState({ project: project([summary]) })
  editNotes(id, 'unsaved')
  useWorkspaceStore.setState({ project: project([]) })
  expect(hasPendingNotes()).toBe(false)
  useWorkspaceStore.setState({ project: null })
})
