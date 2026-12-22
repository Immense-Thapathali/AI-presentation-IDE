import { useCallback, useEffect, useState } from 'react'
import { api, MockApiError } from '../services/api'
import type { Diagnostic, Health, Job, Project, SlideId } from '../services/types'

export function useWorkspace() {
  const [health, setHealth] = useState<Health | null>(null)
  const [project, setProject] = useState<Project | null>(null)
  const [requestedId, setSelectedId] = useState<SlideId | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [diagnostics, setDiagnostics] = useState<Record<SlideId, Diagnostic[]>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void api.health().then(setHealth)
    void api.project().then(setProject)
    void api.jobs().then(setJobs)
    return api.subscribe((event) => {
      switch (event.name) {
        case 'project.reloaded':
          setProject(event.data.project)
          break
        case 'slide.status':
          setProject((current) =>
            current && {
              ...current,
              slides: current.slides.map((slide) =>
                slide.id === event.data.slideId ? { ...slide, status: event.data.status } : slide,
              ),
            },
          )
          break
        case 'job.created':
        case 'job.updated': {
          const { job } = event.data
          setJobs((current) =>
            current.some((item) => item.id === job.id)
              ? current.map((item) => (item.id === job.id ? job : item))
              : [job, ...current],
          )
          break
        }
        case 'diagnostics.updated':
          setDiagnostics((current) => ({ ...current, [event.data.slideId]: event.data.diagnostics }))
          break
        default:
          break
      }
    })
  }, [])

  const selectedId = project?.slides.some((slide) => slide.id === requestedId)
    ? requestedId
    : (project?.slides[0]?.id ?? null)

  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    try {
      setError(null)
      return await action()
    } catch (caught) {
      setError(caught instanceof MockApiError ? `${caught.code}: ${caught.message}` : 'Unexpected error')
      return undefined
    }
  }, [])

  return { health, project, selectedId, setSelectedId, jobs, diagnostics, error, run }
}
