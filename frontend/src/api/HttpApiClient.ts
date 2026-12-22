import { ApiClientError, type ApiClient } from './client'
import type {
  ApiEvent,
  CreateSlideRequest,
  Diagnostic,
  FileContent,
  FileNode,
  Health,
  Job,
  Project,
  ProjectCreateRequest,
  ProjectOpenRequest,
  SlideId,
  SlideSummary,
} from './types'

export class HttpApiClient implements ApiClient {
  constructor(private readonly baseUrl = '') {}

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/$/, '')}${path}`
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(this.url(path), {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    })
    if (response.status === 204) return undefined as T
    const body: unknown = await response.json()
    if (!response.ok) {
      const error = (
        body as {
          error?: {
            code?: unknown
            message?: unknown
            details?: Record<string, unknown>
          }
        }
      ).error
      throw new ApiClientError(
        typeof error?.code === 'string' ? error.code : 'HTTP_ERROR',
        typeof error?.message === 'string'
          ? error.message
          : `Request failed with HTTP ${response.status}.`,
        error?.details,
      )
    }
    return body as T
  }

  health(): Promise<Health> {
    return this.request('/api/health')
  }
  project(): Promise<Project> {
    return this.request('/api/project')
  }
  openProject(request: ProjectOpenRequest): Promise<Project> {
    return this.request('/api/project/open', {
      method: 'POST',
      body: JSON.stringify(request),
    })
  }
  createProject(request: ProjectCreateRequest): Promise<Project> {
    return this.request('/api/project/create', {
      method: 'POST',
      body: JSON.stringify(request),
    })
  }
  async fileTree(): Promise<FileNode> {
    return (await this.request<{ tree: FileNode }>('/api/files/tree')).tree
  }
  readFile(path: string): Promise<FileContent> {
    return this.request(`/api/files?path=${encodeURIComponent(path)}`)
  }
  async writeFile(file: FileContent): Promise<void> {
    await this.request('/api/files', {
      method: 'PUT',
      body: JSON.stringify(file),
    })
  }
  createSlide(request: CreateSlideRequest): Promise<SlideSummary> {
    return this.request('/api/slides', {
      method: 'POST',
      body: JSON.stringify(request),
    })
  }
  duplicateSlide(id: SlideId): Promise<SlideSummary> {
    return this.request(`/api/slides/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    })
  }
  async deleteSlide(id: SlideId): Promise<void> {
    await this.request(`/api/slides/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  }
  async reorderSlides(ids: SlideId[]): Promise<void> {
    await this.request('/api/slides/order', {
      method: 'PUT',
      body: JSON.stringify({ ids }),
    })
  }
  buildSlide(id: SlideId): Promise<Job> {
    return this.request('/api/builds', {
      method: 'POST',
      body: JSON.stringify({ scope: 'slide', slideId: id, force: false }),
    })
  }
  buildAll(): Promise<Job> {
    return this.request('/api/builds', {
      method: 'POST',
      body: JSON.stringify({ scope: 'all', slideId: null, force: false }),
    })
  }
  async jobs(): Promise<Job[]> {
    return (await this.request<{ jobs: Job[] }>('/api/jobs')).jobs
  }
  async cancelJob(id: string): Promise<void> {
    await this.request(`/api/jobs/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    })
  }
  async diagnostics(id?: SlideId): Promise<Diagnostic[]> {
    const query = id ? `?slideId=${encodeURIComponent(id)}` : ''
    return (
      await this.request<{ diagnostics: Diagnostic[] }>(
        `/api/diagnostics${query}`,
      )
    ).diagnostics
  }
  subscribe(listener: (event: ApiEvent) => void): () => void {
    const source = new EventSource(this.url('/api/events'))
    const names: ApiEvent['name'][] = [
      'job.created',
      'job.updated',
      'job.log',
      'slide.status',
      'diagnostics.updated',
      'file.changed',
      'project.reloaded',
    ]
    const handlers = names.map((name) => {
      const handler = (event: MessageEvent<string>) =>
        listener({ name, data: JSON.parse(event.data) } as ApiEvent)
      source.addEventListener(name, handler as EventListener)
      return [name, handler] as const
    })
    return () => {
      handlers.forEach(([name, handler]) =>
        source.removeEventListener(name, handler as EventListener),
      )
      source.close()
    }
  }
}
