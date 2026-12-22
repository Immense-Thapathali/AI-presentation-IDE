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

export interface ApiClient {
  health(): Promise<Health>
  project(): Promise<Project>
  openProject(request: ProjectOpenRequest): Promise<Project>
  createProject(request: ProjectCreateRequest): Promise<Project>
  fileTree(): Promise<FileNode>
  readFile(path: string): Promise<FileContent>
  writeFile(file: FileContent): Promise<void>
  createSlide(request: CreateSlideRequest): Promise<SlideSummary>
  duplicateSlide(id: SlideId): Promise<SlideSummary>
  deleteSlide(id: SlideId): Promise<void>
  reorderSlides(ids: SlideId[]): Promise<void>
  buildSlide(id: SlideId): Promise<Job>
  buildAll(): Promise<Job>
  jobs(): Promise<Job[]>
  cancelJob(id: string): Promise<void>
  diagnostics(id?: SlideId): Promise<Diagnostic[]>
  subscribe(listener: (event: ApiEvent) => void): () => void
}

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message)
  }
}
