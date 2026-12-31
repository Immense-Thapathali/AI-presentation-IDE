import { create } from 'zustand'
import { api, apiMode, ApiClientError } from '../api'
import type {
  ApiEvent,
  DeckEngine,
  Diagnostic,
  Health,
  Job,
  JobLog,
  LatexCompiler,
  Project,
  SlideId,
} from '../api'

interface WorkspaceState {
  health: Health | null
  project: Project | null
  selectedId: SlideId | null
  jobs: Job[]
  logs: (JobLog & { id: string })[]
  diagnostics: Record<SlideId, Diagnostic[]>
  error: string | null
  eventError: string | null
  buildUnavailable: boolean
  loading: boolean
  loadedPath: string | null
  projectEpoch: number
  load: (projectPath?: string) => Promise<void>
  clearError: () => void
  createProject: (
    path: string,
    title: string,
    engine: DeckEngine,
    latexCompiler?: LatexCompiler,
  ) => Promise<void>
  setSelectedId: (id: SlideId | null) => void
  reportInteractiveDiagnostic: (id: SlideId, message: string) => void
  clearInteractiveDiagnostic: (id: SlideId) => void
  run: <T>(action: () => Promise<T>) => Promise<T | undefined>
}

// Old lines are dropped, so an index cannot identify a line.
let logCount = 0
let unsubscribe: (() => void) | null = null
const setError = (caught: unknown) =>
  caught instanceof ApiClientError
    ? `${caught.code}: ${caught.message}`
    : caught instanceof Error
      ? caught.message
      : 'Unexpected error.'

const loadJobs = () =>
  api.jobs().catch((caught: unknown) => {
    if (
      caught instanceof ApiClientError &&
      caught.code === 'FEATURE_NOT_IMPLEMENTED'
    )
      return null
    throw caught
  })

function groupDiagnostics(problems: Diagnostic[]) {
  const diagnostics: WorkspaceState['diagnostics'] = {}
  for (const problem of problems) {
    ;(diagnostics[problem.slideId] ??= []).push(problem)
  }
  return diagnostics
}

type SetWorkspace = (
  fn: (state: WorkspaceState) => Partial<WorkspaceState>,
) => void

function applyEvent(event: ApiEvent, set: SetWorkspace) {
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
  } else if (event.name === 'job.log') {
    const line = { ...event.data, id: `log-${++logCount}` }
    set((state) => ({ logs: [...state.logs.slice(-499), line] }))
  }
}

function subscribeWorkspace(set: SetWorkspace) {
  unsubscribe?.()
  let active = true
  let pending: ApiEvent[] | null = null
  let connection = 0
  const close = api.subscribe(
    (event) => {
      if (pending) pending.push(event)
      applyEvent(event, set)
    },
    (connected) => {
      const current = ++connection
      if (!connected) {
        pending = null
        set(() => ({ eventError: 'Live updates disconnected. Reconnecting…' }))
        return
      }
      if (apiMode === 'mock') return
      const events: ApiEvent[] = []
      pending = events
      void Promise.all([api.project(), loadJobs(), api.diagnostics()])
        .then(([project, jobs, problems]) => {
          if (!active || current !== connection) return
          set(() => ({
            jobs: jobs ?? [],
            buildUnavailable: jobs === null,
            diagnostics: groupDiagnostics(problems),
            eventError: null,
          }))
          applyEvent({ name: 'project.reloaded', data: { project } }, set)
          for (const event of events) {
            if (event.name !== 'job.log') applyEvent(event, set)
          }
        })
        .catch((error: unknown) => {
          if (active && current === connection) {
            set(() => ({
              eventError: `Could not refresh live updates: ${setError(error)}`,
            }))
          }
        })
        .finally(() => {
          if (current === connection) pending = null
        })
    },
  )
  unsubscribe = () => {
    active = false
    close()
  }
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  health: null,
  project: null,
  selectedId: null,
  jobs: [],
  logs: [],
  diagnostics: {},
  error: null,
  eventError: null,
  buildUnavailable: false,
  loading: false,
  loadedPath: null,
  projectEpoch: 0,
  async load(projectPath) {
    if (get().loading) return
    const retainInteractiveDiagnostics =
      projectPath === undefined || projectPath === get().loadedPath
    const previousInteractiveDiagnostics = retainInteractiveDiagnostics
      ? Object.values(get().diagnostics)
          .flat()
          .filter((diagnostic) => diagnostic.source === 'interactive')
      : []
    set({ loading: true, error: null })
    try {
      const health = await api.health()
      const project = await (projectPath
        ? api.openProject({ path: projectPath })
        : api.project())
      const [jobs, problems] = await Promise.allSettled([
        loadJobs(),
        api.diagnostics(),
      ])
      const refreshError = [jobs, problems].find(
        (result) => result.status === 'rejected',
      )
      const refreshedDiagnostics =
        problems.status === 'fulfilled' ? groupDiagnostics(problems.value) : {}
      for (const diagnostic of previousInteractiveDiagnostics) {
        if (!diagnostic.slideId) continue
        const current = (refreshedDiagnostics[diagnostic.slideId] ??= [])
        if (!current.some((item) => item.id === diagnostic.id))
          current.push(diagnostic)
      }
      set({
        health,
        project,
        jobs: jobs.status === 'fulfilled' ? (jobs.value ?? []) : [],
        buildUnavailable: jobs.status === 'fulfilled' && jobs.value === null,
        logs: [],
        diagnostics: refreshedDiagnostics,
        eventError:
          refreshError?.status === 'rejected'
            ? `Could not refresh workspace details: ${setError(refreshError.reason)}`
            : null,
        loading: false,
        projectEpoch: get().projectEpoch + 1,
        loadedPath:
          projectPath ?? (apiMode === 'mock' ? './demo-lecture' : null),
        selectedId: project.slides[0]?.id ?? null,
      })
      subscribeWorkspace(set)
    } catch (caught) {
      set({ loading: false, error: setError(caught) })
    }
  },
  async createProject(path, title, engine, latexCompiler) {
    if (get().loading) return
    set({ loading: true, error: null })
    try {
      const health = await api.health()
      const project = await api.createProject({
        path,
        title,
        engine,
        ...(engine === 'beamer' && latexCompiler && { latexCompiler }),
      })
      const [jobs] = await Promise.allSettled([loadJobs()])
      set({
        health,
        project,
        jobs: jobs.status === 'fulfilled' ? (jobs.value ?? []) : [],
        buildUnavailable: jobs.status === 'fulfilled' && jobs.value === null,
        logs: [],
        diagnostics: {},
        eventError:
          jobs.status === 'rejected'
            ? `Could not refresh workspace jobs: ${setError(jobs.reason)}`
            : null,
        loading: false,
        projectEpoch: get().projectEpoch + 1,
        loadedPath: path,
        selectedId: project.slides[0]?.id ?? null,
      })
      subscribeWorkspace(set)
    } catch (caught) {
      set({ loading: false, error: setError(caught) })
    }
  },
  setSelectedId(selectedId) {
    set({ selectedId })
  },
  reportInteractiveDiagnostic(id, message) {
    set((state) => {
      const current = state.diagnostics[id] ?? []
      return {
        diagnostics: {
          ...state.diagnostics,
          [id]: [
            ...current.filter(
              (diagnostic) => diagnostic.id !== `${id}-interactive`,
            ),
            {
              id: `${id}-interactive`,
              slideId: id,
              severity: 'error',
              source: 'interactive',
              message,
              file: `slides/${id}/slide.js`,
            },
          ],
        },
      }
    })
  },
  clearInteractiveDiagnostic(id) {
    set((state) => {
      const current = state.diagnostics[id]
      if (!current?.some((diagnostic) => diagnostic.id === `${id}-interactive`))
        return {}
      const diagnostics = { ...state.diagnostics }
      const remaining = current.filter(
        (diagnostic) => diagnostic.id !== `${id}-interactive`,
      )
      if (remaining.length) diagnostics[id] = remaining
      else delete diagnostics[id]
      return { diagnostics }
    })
  },
  clearError() {
    set({ error: null })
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
