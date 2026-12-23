import { useCallback, useEffect } from 'react'
import { create } from 'zustand'
import { api, ApiClientError } from '../../api'
import type {
  ApiEvent,
  FileNode,
  SlideId,
  SlideSummary,
  SlideType,
} from '../../api'
import { useWorkspaceStore } from '../../store/workspace'

export interface SourceBuffer {
  path: string
  saved: string
  content: string
  loading: boolean
  saving: boolean
  error: string | null
}

export interface SourceJump {
  path: string
  line?: number
  column?: number
  nonce: number
}

export interface SourceFileTarget {
  path: string
  line?: number
  column?: number
}

interface SourceState {
  buffers: Record<string, SourceBuffer>
  openPaths: string[]
  activePath: string | null
  jump: SourceJump | null
  autosave: boolean
  tree: FileNode | null
  treeLoading: boolean
  message: string | null
  openFile: (target: SourceFileTarget) => Promise<void>
  closeFile: (path: string) => void
  setActive: (path: string) => void
  setContent: (path: string, content: string) => void
  save: (path?: string) => Promise<boolean>
  saveAll: () => Promise<void>
  setAutosave: (value: boolean) => void
  loadTree: () => Promise<void>
  setMessage: (message: string | null) => void
}

const describe = (caught: unknown) =>
  caught instanceof ApiClientError
    ? `${caught.code}: ${caught.message}`
    : 'Unexpected error.'

let nonce = 0
let projectGeneration = 0

export const isDirty = (buffer: SourceBuffer | undefined) =>
  !!buffer && buffer.content !== buffer.saved

const failed = (path: string, error: string): SourceBuffer => ({
  path,
  saved: '',
  content: '',
  loading: false,
  saving: false,
  error,
})

export const useSourceStore = create<SourceState>((set, get) => ({
  buffers: {},
  openPaths: [],
  activePath: null,
  jump: null,
  autosave: false,
  tree: null,
  treeLoading: false,
  message: null,
  async openFile({ path, line, column }) {
    const generation = projectGeneration
    const state = get()
    set({
      openPaths: state.openPaths.includes(path)
        ? state.openPaths
        : [...state.openPaths, path],
      activePath: path,
      jump: line ? { path, line, column, nonce: ++nonce } : state.jump,
    })
    const existing = get().buffers[path]
    if (existing && !existing.error) return
    set((s) => ({
      buffers: {
        ...s.buffers,
        [path]: { ...failed(path, ''), loading: true, error: null },
      },
    }))
    try {
      const file = await api.readFile(path)
      if (generation !== projectGeneration) return
      set((s) =>
        s.buffers[path]
          ? {
              buffers: {
                ...s.buffers,
                [path]: {
                  path,
                  saved: file.content,
                  content: file.content,
                  loading: false,
                  saving: false,
                  error: null,
                },
              },
            }
          : s,
      )
    } catch (caught) {
      if (generation !== projectGeneration) return
      set((s) => ({
        buffers: { ...s.buffers, [path]: failed(path, describe(caught)) },
      }))
    }
  },
  closeFile(path) {
    set((s) => {
      const index = s.openPaths.indexOf(path)
      const openPaths = s.openPaths.filter((item) => item !== path)
      const buffers = { ...s.buffers }
      delete buffers[path]
      return {
        openPaths,
        buffers,
        activePath:
          s.activePath === path
            ? (openPaths[Math.min(index, openPaths.length - 1)] ?? null)
            : s.activePath,
      }
    })
  },
  setActive(activePath) {
    set({ activePath })
  },
  setContent(path, content) {
    set((s) =>
      s.buffers[path]
        ? { buffers: { ...s.buffers, [path]: { ...s.buffers[path], content } } }
        : s,
    )
  },
  async save(path) {
    const generation = projectGeneration
    const target = path ?? get().activePath
    const buffer = target ? get().buffers[target] : undefined
    if (!target || !buffer || buffer.saving || buffer.loading) return false
    if (!isDirty(buffer)) return true
    const content = buffer.content
    const patch = (change: Partial<SourceBuffer>) =>
      set((s) =>
        generation === projectGeneration && s.buffers[target]
          ? {
              buffers: {
                ...s.buffers,
                [target]: { ...s.buffers[target], ...change },
              },
            }
          : s,
      )
    patch({ saving: true })
    try {
      await api.writeFile({ path: target, content })
      if (generation !== projectGeneration) return false
      patch({ saved: content, saving: false })
      set({ message: null })
      return true
    } catch (caught) {
      if (generation !== projectGeneration) return false
      patch({ saving: false })
      set({ message: `Save failed for ${target}. ${describe(caught)}` })
      return false
    }
  },
  async saveAll() {
    await Promise.all(
      Object.values(get().buffers)
        .filter(isDirty)
        .map((buffer) => get().save(buffer.path)),
    )
  },
  setAutosave(autosave) {
    set({ autosave })
  },
  async loadTree() {
    const generation = projectGeneration
    set({ treeLoading: true })
    try {
      const tree = await api.fileTree()
      if (generation === projectGeneration) set({ tree, treeLoading: false })
    } catch (caught) {
      if (generation !== projectGeneration) return
      set({ treeLoading: false, message: describe(caught) })
    }
  },
  setMessage(message) {
    set({ message })
  },
}))

useWorkspaceStore.subscribe((next, previous) => {
  if (next.loadedPath === previous.loadedPath) return
  projectGeneration++
  useSourceStore.setState({
    buffers: {},
    openPaths: [],
    activePath: null,
    jump: null,
    tree: null,
    treeLoading: false,
    message: null,
  })
})

export function slidePathId(path: string): SlideId | null {
  const match = /^slides\/([^/]+)\//.exec(path)
  return match ? match[1] : null
}

export function primaryFile(slide: SlideSummary) {
  return `slides/${slide.id}/${slide.type === 'video' ? 'scene.py' : 'slide.tex'}`
}

function onEvent(event: ApiEvent) {
  const store = useSourceStore.getState()
  if (event.name === 'project.reloaded') {
    void store.loadTree()
    const ids = new Set(event.data.project.slides.map((slide) => slide.id))
    for (const path of store.openPaths) {
      const id = slidePathId(path)
      if (id && !ids.has(id)) store.closeFile(path)
    }
  } else if (event.name === 'file.changed' && event.data.origin !== 'app') {
    const generation = projectGeneration
    const buffer = store.buffers[event.data.path]
    if (buffer && !isDirty(buffer)) {
      void api
        .readFile(event.data.path)
        .then((file) => {
          if (generation !== projectGeneration) return
          const current = useSourceStore.getState().buffers[file.path]
          if (current && !isDirty(current)) {
            useSourceStore.setState((s) => ({
              buffers: {
                ...s.buffers,
                [file.path]: {
                  ...s.buffers[file.path],
                  saved: file.content,
                  content: file.content,
                },
              },
            }))
          }
        })
        .catch((caught: unknown) => {
          if (generation === projectGeneration) {
            store.setMessage(
              `Could not reload ${event.data.path}. ${describe(caught)}`,
            )
          }
        })
    }
  }
}

export function useSourceSession() {
  const loadedPath = useWorkspaceStore((s) => s.loadedPath)
  const projectLoaded = useWorkspaceStore((s) => s.project !== null)
  useEffect(() => {
    if (!projectLoaded) return
    void useSourceStore.getState().loadTree()
    return api.subscribe(onEvent)
  }, [loadedPath, projectLoaded])
}

export function useSourceWorkspace() {
  const project = useWorkspaceStore((s) => s.project)
  const selectedId = useWorkspaceStore((s) => s.selectedId)
  const diagnostics = useWorkspaceStore((s) => s.diagnostics)
  const setSelectedId = useWorkspaceStore((s) => s.setSelectedId)
  const run = useWorkspaceStore((s) => s.run)
  const source = useSourceStore()
  const slides = project?.slides ?? []

  const refresh = useCallback(async () => {
    const next = await api.project()
    useWorkspaceStore.setState((s) => ({
      project: next,
      selectedId: next.slides.some((slide) => slide.id === s.selectedId)
        ? s.selectedId
        : (next.slides[0]?.id ?? null),
    }))
    void useSourceStore.getState().loadTree()
  }, [])

  const selectSlide = useCallback(
    (id: SlideId) => {
      setSelectedId(id)
      const slide = useWorkspaceStore
        .getState()
        .project?.slides.find((item) => item.id === id)
      if (slide) {
        void useSourceStore.getState().openFile({ path: primaryFile(slide) })
      }
    },
    [setSelectedId],
  )

  const createSlide = useCallback(
    async (type: SlideType, title: string, afterId?: SlideId | null) => {
      const slide = await run(async () => {
        const created = await api.createSlide({ type, title, afterId })
        await refresh()
        return created
      })
      if (slide) selectSlide(slide.id)
      return slide
    },
    [refresh, run, selectSlide],
  )

  const duplicateSlide = useCallback(
    async (id: SlideId) => {
      const slide = await run(async () => {
        const copy = await api.duplicateSlide(id)
        await refresh()
        return copy
      })
      if (slide) selectSlide(slide.id)
      return slide
    },
    [refresh, run, selectSlide],
  )

  const deleteSlide = useCallback(
    async (id: SlideId) => {
      const list = useWorkspaceStore.getState().project?.slides ?? []
      const index = list.findIndex((slide) => slide.id === id)
      const neighbour = list[index + 1] ?? list[index - 1]
      await run(async () => {
        await api.deleteSlide(id)
        const store = useSourceStore.getState()
        store.openPaths
          .filter((path) => slidePathId(path) === id)
          .forEach((path) => store.closeFile(path))
        await refresh()
      })
      if (useWorkspaceStore.getState().selectedId === id && neighbour) {
        selectSlide(neighbour.id)
      }
    },
    [refresh, run, selectSlide],
  )

  const reorderSlides = useCallback(
    async (ids: SlideId[]) => {
      const previous = useWorkspaceStore.getState().project
      if (previous) {
        const byId = new Map(previous.slides.map((slide) => [slide.id, slide]))
        useWorkspaceStore.setState({
          project: {
            ...previous,
            slides: ids.flatMap((id) => byId.get(id) ?? []),
          },
        })
      }
      const ok = await run(async () => {
        await api.reorderSlides(ids)
        return true
      })
      if (!ok) useWorkspaceStore.setState({ project: previous })
    },
    [run],
  )

  const moveSlide = useCallback(
    (id: SlideId, delta: -1 | 1) => {
      const ids = (useWorkspaceStore.getState().project?.slides ?? []).map(
        (slide) => slide.id,
      )
      const from = ids.indexOf(id)
      const to = from + delta
      if (from < 0 || to < 0 || to >= ids.length) return Promise.resolve()
      ids.splice(to, 0, ids.splice(from, 1)[0])
      return reorderSlides(ids)
    },
    [reorderSlides],
  )

  return {
    ...source,
    slides,
    selectedId,
    diagnostics,
    selectSlide,
    createSlide,
    duplicateSlide,
    deleteSlide,
    moveSlide,
    reorderSlides,
    jumpTo: source.openFile,
  }
}

export type SourceWorkspace = ReturnType<typeof useSourceWorkspace>
