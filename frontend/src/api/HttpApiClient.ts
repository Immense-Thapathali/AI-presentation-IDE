import { ApiClientError, type ApiClient } from './client'
import type {
  AiApplyResult,
  AiContext,
  AiProposal,
  AiProposalRequest,
  AiStatus,
  AiStreamOptions,
  AiUndoResult,
  ApiEvent,
  AssetUploadResult,
  BuildMetadata,
  BuildEstimate,
  CreateSlideRequest,
  Diagnostic,
  ExportOptions,
  FileContent,
  FileNode,
  FileSearchOptions,
  FileSearchResult,
  FileWriteResult,
  Health,
  Job,
  PackageState,
  Project,
  ProjectCreateRequest,
  ProjectOpenRequest,
  SlideId,
  SectionId,
  SectionMembership,
  DeckSection,
  SlideSummary,
  SourceLocation,
  PagePoint,
  VideoQuality,
  UpdateProjectSettingsRequest,
  UpdateSlideRequest,
} from './types'

export class HttpApiClient implements ApiClient {
  constructor(private readonly baseUrl = '') {}

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/$/, '')}${path}`
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response
    try {
      response = await fetch(this.url(path), {
        ...init,
        headers: init?.body
          ? { 'Content-Type': 'application/json', ...init.headers }
          : init?.headers,
      })
    } catch (error) {
      throw new ApiClientError(
        'BACKEND_UNREACHABLE',
        'Could not reach the Kernova Slides backend.',
        {
          cause: error instanceof Error ? error.message : String(error),
        },
      )
    }
    return this.parse<T>(response)
  }

  private async parse<T>(response: Response): Promise<T> {
    if (response.status === 204) return undefined as T
    if (
      !(response.headers.get('Content-Type') ?? '').includes('application/json')
    ) {
      throw new ApiClientError(
        'UNEXPECTED_RESPONSE',
        `Expected a JSON API response; received HTTP ${response.status}. Check the backend and API URL.`,
      )
    }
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
  packageState(): Promise<PackageState> {
    return this.request('/api/project/package')
  }
  savePackage(path?: string): Promise<PackageState> {
    return this.request('/api/project/package', {
      method: 'POST',
      body: JSON.stringify(path === undefined ? {} : { path }),
    })
  }
  async fileTree(): Promise<FileNode> {
    return (await this.request<{ tree: FileNode }>('/api/files/tree')).tree
  }
  searchFiles(
    { query, directory, caseSensitive, limit }: FileSearchOptions,
    signal?: AbortSignal,
  ): Promise<FileSearchResult> {
    const params = new URLSearchParams({ query })
    if (directory !== undefined) params.set('directory', directory)
    if (caseSensitive !== undefined)
      params.set('caseSensitive', String(caseSensitive))
    if (limit !== undefined) params.set('limit', String(limit))
    return this.request(`/api/files/search?${params}`, { signal })
  }
  readFile(path: string): Promise<FileContent> {
    return this.request(`/api/files?path=${encodeURIComponent(path)}`)
  }
  writeFile(file: FileContent): Promise<FileWriteResult> {
    return this.request('/api/files', {
      method: 'PUT',
      body: JSON.stringify(file),
    })
  }
  uploadAsset(file: File): Promise<AssetUploadResult> {
    const extension = file.name.split('.').at(-1)?.toLowerCase()
    const inferredMime = (
      {
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        pdf: 'application/pdf',
        mp4: 'video/mp4',
        webm: 'video/webm',
      } as Record<string, string>
    )[extension ?? '']
    return this.request(
      `/api/assets?filename=${encodeURIComponent(file.name)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          ...(file.type || inferredMime
            ? { 'X-Asset-Mime-Type': file.type || inferredMime }
            : {}),
        },
        body: file,
      },
    )
  }
  createSlide(request: CreateSlideRequest): Promise<SlideSummary> {
    return this.request('/api/slides', {
      method: 'POST',
      body: JSON.stringify(request),
    })
  }
  updateSlide(
    id: SlideId,
    request: UpdateSlideRequest,
    options?: { keepalive?: boolean },
  ): Promise<SlideSummary> {
    const body = JSON.stringify(request)
    return this.request(`/api/slides/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
      // Browsers reject keepalive bodies over 64 KiB.
      ...(options?.keepalive &&
        new Blob([body]).size < 60_000 && { keepalive: true }),
    })
  }
  updateProjectSettings(
    request: UpdateProjectSettingsRequest,
  ): Promise<Project> {
    return this.request('/api/project/settings', {
      method: 'PATCH',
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
  restoreSlide(id: SlideId): Promise<SlideSummary> {
    return this.request(`/api/slides/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    })
  }
  async reorderSlides(
    ids: SlideId[],
    sections?: SectionMembership[],
  ): Promise<void> {
    await this.request('/api/slides/order', {
      method: 'PUT',
      body: JSON.stringify({
        ids,
        ...(sections
          ? {
              sections: sections.map(({ id, slides: sectionSlides }) => ({
                id,
                slides: sectionSlides,
              })),
            }
          : {}),
      }),
    })
  }
  createSection(title: string): Promise<DeckSection> {
    return this.request('/api/sections', {
      method: 'POST',
      body: JSON.stringify({ title }),
    })
  }
  updateSection(
    id: SectionId,
    patch: { title?: string; collapsed?: boolean },
  ): Promise<DeckSection> {
    return this.request(`/api/sections/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
  }
  async deleteSection(id: SectionId): Promise<void> {
    await this.request(`/api/sections/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  }
  reorderSections(ids: SectionId[]): Promise<SectionId[]> {
    return this.request('/api/sections/order', {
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
  buildEstimate(): Promise<BuildEstimate> {
    return this.request('/api/builds/estimate')
  }
  renderVideo(id: SlideId, quality: VideoQuality): Promise<Job> {
    return this.request(`/api/videos/${encodeURIComponent(id)}/render`, {
      method: 'POST',
      body: JSON.stringify({ quality }),
    })
  }
  verifyVideo(id: SlideId, verified: boolean): Promise<SlideSummary> {
    return this.request(`/api/videos/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ verified }),
    })
  }
  exportPdf(options: ExportOptions): Promise<Job> {
    return this.request('/api/export/pdf', {
      method: 'POST',
      body: JSON.stringify(options),
    })
  }
  latestExportUrl(): string {
    return this.url('/api/export/latest.pdf')
  }
  artifactUrl(id: SlideId, file: string): string {
    return this.url(this.artifactPath(id, file))
  }
  importedVideoUrl(id: SlideId): string {
    return this.url(`/api/slides/${encodeURIComponent(id)}/media`)
  }
  importedVideoPosterUrl(id: SlideId): string {
    return this.url(`/api/slides/${encodeURIComponent(id)}/poster`)
  }
  interactiveFallbackUrl(id: SlideId): string {
    return this.url(`/api/slides/${encodeURIComponent(id)}/fallback`)
  }
  private artifactPath(id: SlideId, file: string): string {
    return `/artifacts/${encodeURIComponent(id)}/build/${file.split('/').map(encodeURIComponent).join('/')}`
  }
  async buildMetadata(id: SlideId): Promise<BuildMetadata | null> {
    try {
      return await this.request<BuildMetadata>(
        this.artifactPath(id, 'meta.json'),
        {
          cache: 'no-store',
        },
      )
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'FILE_NOT_FOUND')
        return null
      throw error
    }
  }
  sourceLocation(id: SlideId, point: PagePoint): Promise<SourceLocation> {
    const query = new URLSearchParams({
      page: String(point.page),
      x: point.x.toFixed(2),
      y: point.y.toFixed(2),
    })
    return this.request(
      `/api/slides/${encodeURIComponent(id)}/source-location?${query}`,
    )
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
  aiStatus(): Promise<AiStatus> {
    return this.request('/api/ai/status')
  }
  aiContext(slideId: SlideId): Promise<AiContext> {
    return this.request('/api/ai/context', {
      method: 'POST',
      body: JSON.stringify({ slideId }),
    })
  }
  async aiPropose(
    request: AiProposalRequest,
    { signal, onDelta }: AiStreamOptions,
  ): Promise<AiProposal> {
    try {
      const response = await fetch(this.url('/api/ai/proposals'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal,
      })
      const type = response.headers.get('Content-Type') ?? ''
      if (
        !response.ok ||
        !type.includes('text/event-stream') ||
        !response.body
      ) {
        await this.parse(response)
        throw new ApiClientError(
          'UNEXPECTED_RESPONSE',
          'The backend did not return an AI stream.',
        )
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const blocks = buffer.split('\n\n')
        buffer = blocks.pop() ?? ''
        for (const block of blocks) {
          const event = /^event: (.*)$/m.exec(block)?.[1]
          const data = /^data: (.*)$/m.exec(block)?.[1]
          if (!event || !data) continue
          const payload: unknown = JSON.parse(data)
          if (event === 'delta') onDelta((payload as { text: string }).text)
          else if (event === 'proposal') return payload as AiProposal
          else if (event === 'error') {
            const { code, message } = payload as {
              code: string
              message: string
            }
            throw new ApiClientError(code, message)
          }
        }
      }
    } catch (error) {
      if (signal.aborted)
        throw new ApiClientError('AI_CANCELLED', 'Generation cancelled.')
      if (error instanceof ApiClientError) throw error
      throw new ApiClientError(
        'AI_NETWORK',
        'The connection to the Kernova Slides backend was lost during AI generation.',
      )
    }
    throw new ApiClientError(
      'AI_PROVIDER_ERROR',
      'The connection closed before a proposal arrived.',
    )
  }
  async aiReject(proposalId: string): Promise<void> {
    await this.request(`/api/ai/proposals/${encodeURIComponent(proposalId)}`, {
      method: 'DELETE',
    })
  }
  aiAccept(proposalId: string): Promise<AiApplyResult> {
    return this.request(
      `/api/ai/proposals/${encodeURIComponent(proposalId)}/accept`,
      { method: 'POST' },
    )
  }
  aiUndo(checkpointId: string): Promise<AiUndoResult> {
    return this.request(
      `/api/ai/checkpoints/${encodeURIComponent(checkpointId)}/restore`,
      { method: 'POST' },
    )
  }
  subscribe(
    listener: (event: ApiEvent) => void,
    onConnectionChange?: (connected: boolean) => void,
  ): () => void {
    const source = new EventSource(this.url('/api/events'))
    source.onopen = () => onConnectionChange?.(true)
    source.onerror = () => onConnectionChange?.(false)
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
      const handler = (event: MessageEvent<string>) => {
        let data: unknown
        try {
          data = JSON.parse(event.data)
        } catch (error) {
          console.error(
            `[Kernova Slides] Could not parse event ${name}.`,
            error,
          )
          return
        }
        listener({ name, data } as ApiEvent)
      }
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
