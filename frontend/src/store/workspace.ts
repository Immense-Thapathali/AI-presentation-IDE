import { create } from 'zustand'
import { api, ApiClientError } from '../api'
import type {
  ApiEvent,
  Diagnostic,
  Health,
  Job,
  Project,
  SlideId,
} from '../api'

interface WorkspaceState {
  health: Health | null
  project: Project | null
  selectedId: SlideId | null
  jobs: Job[]
  diagnostics: Record<SlideId, Diagnostic[]>
  error: string | null
  loading: boolean
  loadedPath: string | null
  load: (projectPath?: string) => Promise<void>
  createProject: (path: string, title: string) => Promise<void>
  setSelectedId: (id: SlideId | null) => void
  run: <T>(action: () => Promise<T>) => Promise<T | undefined>
}

let unsubscribe: (() => void) | null = null
const setError = (caught: unknown) =>
  caught instanceof ApiClientError
    ? `${caught.code}: ${caught.message}`
    : 'Unexpected error.'

function applyEvent(
  event: ApiEvent,
  set: (fn: (state: WorkspaceState) => Partial<WorkspaceState>) => void,
) {
  if (event.name === 'project.reloaded') {
    set((state) => ({
      project: event.data.project,
      selectedId: event.data.project.slides.some(
        (slide) => slide.id === state.selectedId,
      )
        ? state.selectedId
        : (event.data.project.slides[0]?.id ?? null),
    }))
  } else if (event.name === 'slide.status') {
    set((state) => ({
      project: state.project
        ? {
            ...state.project,
            slides: state.project.slides.map((slide) =>
              slide.id === event.data.slideId
                ? { ...slide, status: event.data.status }
                : slide,
            ),
          }
        : null,
    }))
  } else if (event.name === 'job.created' || event.name === 'job.updated') {
    const job = event.data.job
    set((state) => ({
      jobs: state.jobs.some((item) => item.id === job.id)
        ? state.jobs.map((item) => (item.id === job.id ? job : item))
        : [job, ...state.jobs],
    }))
  } else if (event.name === 'diagnostics.updated') {
    set((state) => ({
      diagnostics: {
        ...state.diagnostics,
        [event.data.slideId]: event.data.diagnostics,
      },
    }))
  }
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  health: null,
  project: null,
  selectedId: null,
  jobs: [],
  diagnostics: {},
  error: null,
  loading: false,
  loadedPath: null,
  async load(projectPath) {
    set({ loading: true, error: null })
    try {
      const [health, project, jobs] = await Promise.all([
        api.health(),
        projectPath ? api.openProject({ path: projectPath }) : api.project(),
        api.jobs(),
      ])
      set({
        health,
        project,
        jobs,
        loading: false,
        loadedPath: projectPath ?? './demo-lecture',
        selectedId: project.slides[0]?.id ?? null,
      })
      unsubscribe?.()
      unsubscribe = api.subscribe((event) => applyEvent(event, set))
    } catch (caught) {
      set({ loading: false, error: setError(caught) })
    }
  },
  async createProject(path, title) {
    set({ loading: true, error: null })
    try {
      const [health, project] = await Promise.all([
        api.health(),
        api.createProject({ path, title }),
      ])
      set({
        health,
        project,
        jobs: [],
        loading: false,
        loadedPath: path,
        selectedId: project.slides[0]?.id ?? null,
      })
      unsubscribe?.()
      unsubscribe = api.subscribe((event) => applyEvent(event, set))
    } catch (caught) {
      set({ loading: false, error: setError(caught) })
    }
  },
  setSelectedId(selectedId) {
    set({ selectedId })
  },
  async run(action) {
    try {
      set({ error: null })
      return await action()
    } catch (caught) {
      set({ error: setError(caught) })
      return undefined
    }
  },
}))
