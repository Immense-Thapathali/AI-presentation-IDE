import { create } from 'zustand'
import { api, type SlideId } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'
import { useSourceStore } from '../source/useSourceWorkspace'

interface NotesDraft {
  text: string
  error: string | null
}

interface NotesState {
  /** Notes as last read from or written to slide.json. */
  saved: Record<SlideId, string>
  /** Notes typed but not confirmed as written. */
  drafts: Record<SlideId, NotesDraft>
}

export const useNotesStore = create<NotesState>(() => ({
  saved: {},
  drafts: {},
}))

let generation = 0
let running = new Map<SlideId, Promise<boolean>>()
// Bumped by every edit and write, so a read that began earlier is discarded.
const revisions = new Map<SlideId, number>()
const reads = new Map<SlideId, number>()
const bump = (counts: Map<SlideId, number>, id: SlideId) => {
  const next = (counts.get(id) ?? 0) + 1
  counts.set(id, next)
  return next
}

const slideFile = (id: SlideId) => `slides/${id}/slide.json`

function notesIn(content: string) {
  const details: unknown = JSON.parse(content)
  return details &&
    typeof details === 'object' &&
    'notes' in details &&
    typeof details.notes === 'string'
    ? details.notes
    : ''
}

const without = <T>(record: Record<SlideId, T>, id: SlideId) => {
  const next = { ...record }
  delete next[id]
  return next
}

export const hasPendingNotes = () =>
  Object.keys(useNotesStore.getState().drafts).length > 0

export function editNotes(id: SlideId, text: string) {
  bump(revisions, id)
  useNotesStore.setState(({ drafts, saved }) => ({
    drafts:
      text === saved[id] && !running.has(id)
        ? without(drafts, id)
        : { ...drafts, [id]: { text, error: null } },
  }))
}

/** Reads notes from disk; an edit made meanwhile wins. Rejects if unreadable. */
export async function readNotes(id: SlideId) {
  const current = generation
  const read = bump(reads, id)
  const revision = revisions.get(id)
  const stale = () =>
    current !== generation ||
    read !== reads.get(id) ||
    revision !== revisions.get(id)
  try {
    const notes = notesIn((await api.readFile(slideFile(id))).content)
    if (stale() || useNotesStore.getState().drafts[id]) return
    useNotesStore.setState(({ saved }) => ({
      saved: { ...saved, [id]: notes },
    }))
  } catch (caught) {
    if (!stale()) throw caught
  }
}

function written(id: SlideId, text: string) {
  bump(revisions, id)
  useNotesStore.setState(({ drafts, saved }) => ({
    saved: { ...saved, [id]: text },
    drafts: drafts[id]?.text === text ? without(drafts, id) : drafts,
  }))
  void useSourceStore.getState().checkExternalChanges([slideFile(id)])
}

/** Writes the draft of one slide. Resolves to false if it could not be saved. */
export function saveNotes(id: SlideId): Promise<boolean> {
  const active = running.get(id)
  if (active) return active
  const current = generation
  const draftText = () => useNotesStore.getState().drafts[id]?.text
  const save = async () => {
    for (let text = draftText(); text !== undefined; text = draftText()) {
      // While a project opens, the backend may already serve the next one.
      if (useWorkspaceStore.getState().loading) return false
      try {
        await api.updateSlide(id, { notes: text })
      } catch (caught) {
        if (current !== generation) return false
        const error = caught instanceof Error ? caught.message : 'Try again.'
        useNotesStore.setState(({ drafts }) =>
          drafts[id]
            ? { drafts: { ...drafts, [id]: { ...drafts[id], error } } }
            : {},
        )
        return false
      }
      if (current !== generation) return true
      written(id, text)
    }
    return true
  }
  const jobs = running
  const job = save().finally(() => jobs.delete(id))
  jobs.set(id, job)
  return job
}

/** Saves every pending note. Await before the project or screen changes. */
export async function flushNotes(): Promise<boolean> {
  const ids = Object.keys(useNotesStore.getState().drafts)
  return (await Promise.all(ids.map(saveNotes))).every(Boolean)
}

/** Sends pending notes with requests that outlive the closing page. */
function flushOnExit() {
  if (useWorkspaceStore.getState().loading) return
  const current = generation
  for (const [id, { text }] of Object.entries(useNotesStore.getState().drafts))
    void api.updateSlide(id, { notes: text }, { keepalive: true }).then(
      () => {
        if (current === generation) written(id, text)
      },
      () => {},
    )
}
window.addEventListener('pagehide', flushOnExit)

useWorkspaceStore.subscribe((next, previous) => {
  if (
    next.loadedPath !== previous.loadedPath ||
    next.projectEpoch !== previous.projectEpoch
  ) {
    generation++
    running = new Map()
    revisions.clear()
    reads.clear()
    useNotesStore.setState({ saved: {}, drafts: {} })
    return
  }
  if (next.project === previous.project || !next.project) return
  const ids = new Set(next.project.slides.map((slide) => slide.id))
  const { drafts } = useNotesStore.getState()
  if (Object.keys(drafts).some((id) => !ids.has(id)))
    useNotesStore.setState({
      drafts: Object.fromEntries(
        Object.entries(drafts).filter(([id]) => ids.has(id)),
      ),
    })
})
