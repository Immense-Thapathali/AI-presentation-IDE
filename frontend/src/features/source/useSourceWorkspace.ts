import { useCallback, useEffect } from 'react'
import { create } from 'zustand'
import { flushNotes } from '../notes/notesStore'
import { api, apiMode, ApiClientError } from '../../api'
import type {
  ApiEvent,
  FileNode,
  SlideId,
  SlideLayout,
  SlideSummary,
  SlideType,
  DeckSection,
  SectionId,
  SectionMembership,
} from '../../api'
import { createVideoPoster } from '../../api/videoAsset'
import { useWorkspaceStore } from '../../store/workspace'
import { deckEngine, ENGINES } from '../engines'
import { movedOrder } from './slideOrder'

export interface SourceBuffer {
  path: string
  saved: string
  content: string
  expectedHash?: string | null
  loading: boolean
  saving: boolean
  error: string | null
}

export interface ExternalFileConflict {
  content: string | null
  expectedHash?: string | null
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
  externalChanges: Record<string, ExternalFileConflict>
  openPaths: string[]
  activePath: string | null
  jump: SourceJump | null
  autosave: boolean
  tree: FileNode | null
  treeLoading: boolean
  message: string | null
  followedSlideId: SlideId | null
  /** Tab opened by selecting a slide; the next slide reuses it until edited. */
  transientPath: string | null
  openFile: (
    target: SourceFileTarget,
    options?: { transient?: boolean },
  ) => Promise<void>
  followSlide: (slide: SlideSummary) => void
  closeFile: (path: string) => void
  setActive: (path: string) => void
  setContent: (path: string, content: string) => void
  save: (path?: string) => Promise<boolean>
  saveAll: () => Promise<void>
  checkExternalChanges: (paths?: string[]) => Promise<void>
  reloadExternal: (path: string) => void
  keepLocal: (path: string) => void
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
const checkingPaths = new Set<string>()

export const isDirty = (buffer: SourceBuffer | undefined) =>
  !!buffer && (buffer.content !== buffer.saved || buffer.expectedHash === null)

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
  externalChanges: {},
  openPaths: [],
  activePath: null,
  jump: null,
  autosave: false,
  tree: null,
  treeLoading: false,
  message: null,
  followedSlideId: null,
  transientPath: null,
  followSlide(slide) {
    const { activePath, followedSlideId, openPaths, openFile } = get()
    set({ followedSlideId: slide.id })
    // The editor loads lazily: a file opened before it mounted stays active.
    if (activePath && (followedSlideId ?? slide.id) === slide.id) return
    if (!openPaths.some((path) => path.startsWith(`slides/${slide.id}/`)))
      void openFile({ path: primaryFile(slide) }, { transient: true })
  },
  async openFile({ path, line, column }, { transient = false } = {}) {
    const generation = projectGeneration
    const state = get()
    const { openPaths, transientPath } = state
    const isOpen = openPaths.includes(path)
    const previous = transientPath ? state.buffers[transientPath] : undefined
    const reused =
      transient &&
      !isOpen &&
      previous &&
      !isDirty(previous) &&
      !previous.saving &&
      !state.externalChanges[previous.path]
        ? previous.path
        : null
    const buffers = { ...state.buffers }
    if (reused) delete buffers[reused]
    set({
      buffers,
      openPaths: isOpen
        ? openPaths
        : reused
          ? openPaths.map((item) => (item === reused ? path : item))
          : [...openPaths, path],
      transientPath:
        transient && !isOpen
          ? path
          : !transient && transientPath === path
            ? null
            : transientPath,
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
                  expectedHash: file.expectedHash,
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
      const externalChanges = { ...s.externalChanges }
      delete externalChanges[path]
      return {
        openPaths,
        buffers,
        externalChanges,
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
        ? {
            buffers: { ...s.buffers, [path]: { ...s.buffers[path], content } },
            transientPath: s.transientPath === path ? null : s.transientPath,
          }
        : s,
    )
  },
  async save(path) {
    const generation = projectGeneration
    const target = path ?? get().activePath
    const buffer = target ? get().buffers[target] : undefined
    if (
      !target ||
      !buffer ||
      buffer.saving ||
      buffer.loading ||
      get().externalChanges[target]
    )
      return false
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
      const result = await api.writeFile({
        path: target,
        content,
        ...(buffer.expectedHash !== undefined
          ? { expectedHash: buffer.expectedHash }
          : {}),
      })
      if (generation !== projectGeneration) return false
      patch({
        saved: content,
        expectedHash: result.expectedHash,
        saving: false,
      })
      set((s) => {
        const externalChanges = { ...s.externalChanges }
        delete externalChanges[target]
        return { externalChanges }
      })
      set({ message: null })
      return true
    } catch (caught) {
      if (generation !== projectGeneration) return false
      patch({ saving: false })
      if (caught instanceof ApiClientError && caught.code === 'CONFLICT') {
        await get().checkExternalChanges([target])
      }
      set({ message: `Save failed for ${target}. ${describe(caught)}` })
      return false
    }
  },
  async saveAll() {
    await Promise.all(
      Object.values(get().buffers)
        .filter(
          (buffer) => isDirty(buffer) && !get().externalChanges[buffer.path],
        )
        .map((buffer) => get().save(buffer.path)),
    )
  },
  async checkExternalChanges(paths) {
    const generation = projectGeneration
    const targets = paths ?? get().openPaths
    await Promise.all(
      targets.map(async (path) => {
        const initial = get().buffers[path]
        if (
          !initial ||
          initial.loading ||
          initial.saving ||
          checkingPaths.has(path)
        )
          return
        checkingPaths.add(path)
        try {
          const file = await api.readFile(path)
          if (generation !== projectGeneration) return
          set((s) => {
            const current = s.buffers[path]
            if (!current || current.saving) return s
            const externalChanges = { ...s.externalChanges }
            if (file.content === current.saved) {
              delete externalChanges[path]
              if (
                current.expectedHash === file.expectedHash &&
                !s.externalChanges[path]
              )
                return s
              return {
                externalChanges,
                buffers: {
                  ...s.buffers,
                  [path]: { ...current, expectedHash: file.expectedHash },
                },
              }
            }
            if (file.content === current.content) {
              delete externalChanges[path]
              return {
                externalChanges,
                buffers: {
                  ...s.buffers,
                  [path]: {
                    ...current,
                    saved: file.content,
                    expectedHash: file.expectedHash,
                  },
                },
              }
            }
            if (!isDirty(current)) {
              delete externalChanges[path]
              return {
                externalChanges,
                buffers: {
                  ...s.buffers,
                  [path]: {
                    ...current,
                    saved: file.content,
                    content: file.content,
                    expectedHash: file.expectedHash,
                  },
                },
              }
            }
            return {
              externalChanges: {
                ...externalChanges,
                [path]: {
                  content: file.content,
                  expectedHash: file.expectedHash,
                },
              },
            }
          })
        } catch (caught) {
          if (generation !== projectGeneration) return
          if (
            caught instanceof ApiClientError &&
            caught.code === 'FILE_NOT_FOUND'
          ) {
            set((s) =>
              s.buffers[path] &&
              !s.buffers[path].saving &&
              s.buffers[path].expectedHash !== null
                ? {
                    externalChanges: {
                      ...s.externalChanges,
                      [path]: { content: null },
                    },
                  }
                : s,
            )
            return
          }
          set({
            message: `Could not check ${path} for external changes. ${describe(caught)}`,
          })
        } finally {
          checkingPaths.delete(path)
        }
      }),
    )
  },
  reloadExternal(path) {
    const conflict = get().externalChanges[path]
    if (!conflict || conflict.content === null) return
    set((s) => {
      const current = s.buffers[path]
      if (!current) return s
      const externalChanges = { ...s.externalChanges }
      delete externalChanges[path]
      return {
        externalChanges,
        buffers: {
          ...s.buffers,
          [path]: {
            ...current,
            saved: conflict.content,
            content: conflict.content,
            expectedHash: conflict.expectedHash,
          },
        },
        message: null,
      }
    })
  },
  keepLocal(path) {
    const conflict = get().externalChanges[path]
    if (!conflict) return
    set((s) => {
      const current = s.buffers[path]
      if (!current) return s
      const externalChanges = { ...s.externalChanges }
      delete externalChanges[path]
      return {
        externalChanges,
        buffers: {
          ...s.buffers,
          [path]: {
            ...current,
            expectedHash:
              conflict.content === null ? null : conflict.expectedHash,
          },
        },
        message: null,
      }
    })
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
  if (
    next.loadedPath === previous.loadedPath &&
    next.projectEpoch === previous.projectEpoch
  )
    return
  projectGeneration++
  useSourceStore.setState({
    buffers: {},
    externalChanges: {},
    openPaths: [],
    activePath: null,
    jump: null,
    tree: null,
    treeLoading: false,
    message: null,
    followedSlideId: null,
    transientPath: null,
  })
})

export function slidePathId(path: string): SlideId | null {
  const match = /^slides\/([^/]+)\//.exec(path)
  return match ? match[1] : null
}

export function primaryFile(slide: SlideSummary) {
  if (slide.type === 'video' && slide.videoSource === 'imported') {
    return `slides/${slide.id}/slide.json`
  }
  if (slide.type === 'interactive') return `slides/${slide.id}/slide.js`
  const engine = deckEngine(useWorkspaceStore.getState().project?.manifest)
  return `slides/${slide.id}/${slide.type === 'video' ? 'scene.py' : ENGINES[engine].textSource}`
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
    void store.checkExternalChanges([event.data.path])
  }
}

export function useSourceSession() {
  const projectEpoch = useWorkspaceStore((s) => s.projectEpoch)
  const projectLoaded = useWorkspaceStore((s) => s.project !== null)
  useEffect(() => {
    if (!projectLoaded) return
    void useSourceStore.getState().loadTree()
    const unsubscribe = api.subscribe(onEvent)
    if (apiMode !== 'live') return unsubscribe
    const timer = window.setInterval(
      () => void useSourceStore.getState().checkExternalChanges(),
      3000,
    )
    return () => {
      unsubscribe()
      window.clearInterval(timer)
    }
  }, [projectEpoch, projectLoaded])
}

export function useSourceWorkspace() {
  const project = useWorkspaceStore((s) => s.project)
  const selectedId = useWorkspaceStore((s) => s.selectedId)
  const diagnostics = useWorkspaceStore((s) => s.diagnostics)
  const setSelectedId = useWorkspaceStore((s) => s.setSelectedId)
  const run = useWorkspaceStore((s) => s.run)
  const source = useSourceStore()
  const slides = project?.slides ?? []
  const sections = project?.manifest.sections ?? []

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
        void useSourceStore
          .getState()
          .openFile({ path: primaryFile(slide) }, { transient: true })
      }
    },
    [setSelectedId],
  )

  const createSlide = useCallback(
    async (
      type: SlideType,
      title: string,
      afterId?: SlideId | null,
      layout?: SlideLayout,
      sectionId?: SectionId,
    ) => {
      const slide = await run(async () => {
        const created = await api.createSlide({
          type,
          title,
          afterId,
          layout,
          sectionId,
        })
        await refresh()
        return created
      })
      if (slide) selectSlide(slide.id)
      return slide
    },
    [refresh, run, selectSlide],
  )

  const importVideo = useCallback(
    async (file: File, afterId?: SlideId | null, sectionId?: SectionId) => {
      return run(async () => {
        const media = await api.uploadAsset(file)
        const poster = await createVideoPoster(file)
        const posterAsset = await api.uploadAsset(poster)
        const title = file.name.replace(/\.[^.]+$/, '') || 'Imported video'
        const slide = await api.createSlide({
          type: 'video',
          title,
          afterId,
          mediaPath: media.path,
          posterPath: posterAsset.path,
          sectionId,
        })
        await refresh()
        selectSlide(slide.id)
        await useSourceStore.getState().loadTree()
        return slide
      })
    },
    [refresh, run, selectSlide],
  )

  const duplicateSlide = useCallback(
    async (id: SlideId) => {
      const slide = await run(async () => {
        await flushNotes()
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
    async (ids: SlideId[], memberships?: SectionMembership[]) => {
      const previous = useWorkspaceStore.getState().project
      if (previous) {
        const byId = new Map(previous.slides.map((slide) => [slide.id, slide]))
        const nextSections = memberships
          ? previous.manifest.sections?.map((section) => ({
              ...section,
              slides:
                memberships.find(({ id }) => id === section.id)?.slides ?? [],
            }))
          : previous.manifest.sections
        useWorkspaceStore.setState({
          project: {
            ...previous,
            slides: ids.flatMap((id) => byId.get(id) ?? []),
            manifest: {
              ...previous.manifest,
              ...(nextSections === undefined ? {} : { sections: nextSections }),
            },
          },
        })
      }
      const ok = await run(async () => {
        await api.reorderSlides(ids, memberships)
        return true
      })
      if (!ok) useWorkspaceStore.setState({ project: previous })
    },
    [run],
  )

  const moveSlide = useCallback(
    (id: SlideId, delta: -1 | 1) => {
      const { project } = useWorkspaceStore.getState()
      const order = project && movedOrder(project, id, delta)
      return order
        ? reorderSlides(order.slides, order.sections)
        : Promise.resolve()
    },
    [reorderSlides],
  )

  const createSection = useCallback(
    async (title: string) => {
      const section = await run(async () => api.createSection(title))
      if (section) await refresh()
      return section
    },
    [refresh, run],
  )

  const updateSection = useCallback(
    async (id: SectionId, patch: { title?: string; collapsed?: boolean }) => {
      const section = await run(async () => api.updateSection(id, patch))
      if (section) await refresh()
      return section
    },
    [refresh, run],
  )

  const deleteSection = useCallback(
    async (id: SectionId) => {
      const ok = await run(async () => {
        await api.deleteSection(id)
        return true
      })
      if (ok) await refresh()
      return Boolean(ok)
    },
    [refresh, run],
  )

  const reorderSections = useCallback(
    async (ids: SectionId[]) => {
      const previous = useWorkspaceStore.getState().project
      if (previous?.manifest.sections) {
        const byId = new Map(
          previous.manifest.sections.map((section) => [section.id, section]),
        )
        const nextSections = ids.flatMap((id): DeckSection[] =>
          byId.has(id) ? [byId.get(id)!] : [],
        )
        const sectioned = new Set(
          nextSections.flatMap((section) => section.slides),
        )
        const slideById = new Map(
          previous.slides.map((slide) => [slide.id, slide]),
        )
        const slideIds = [
          ...previous.slides
            .filter((slide) => !sectioned.has(slide.id))
            .map((slide) => slide.id),
          ...nextSections.flatMap((section) => section.slides),
        ]
        useWorkspaceStore.setState({
          project: {
            ...previous,
            manifest: {
              ...previous.manifest,
              sections: nextSections,
              slides: slideIds,
            },
            slides: slideIds.flatMap((id) =>
              slideById.has(id) ? [slideById.get(id)!] : [],
            ),
          },
        })
      }
      const ok = await run(async () => {
        await api.reorderSections(ids)
        return true
      })
      if (!ok) useWorkspaceStore.setState({ project: previous })
    },
    [run],
  )

  return {
    ...source,
    slides,
    sections,
    selectedId,
    diagnostics,
    selectSlide,
    createSlide,
    importVideo,
    duplicateSlide,
    deleteSlide,
    moveSlide,
    reorderSlides,
    createSection,
    updateSection,
    deleteSection,
    reorderSections,
    jumpTo: source.openFile,
  }
}

export type SourceWorkspace = ReturnType<typeof useSourceWorkspace>
