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
  Health,
  Job,
  PackageState,
  PagePoint,
  SourceLocation,
  FileWriteResult,
  Project,
  ProjectCreateRequest,
  ProjectOpenRequest,
  SlideId,
  SectionId,
  SectionMembership,
  DeckSection,
  SlideSummary,
  VideoQuality,
  UpdateProjectSettingsRequest,
  UpdateSlideRequest,
} from './types'

export interface ApiClient {
  health(): Promise<Health>
  project(): Promise<Project>
  openProject(request: ProjectOpenRequest): Promise<Project>
  createProject(request: ProjectCreateRequest): Promise<Project>
  updateProjectSettings(request: UpdateProjectSettingsRequest): Promise<Project>
  packageState(): Promise<PackageState>
  savePackage(path?: string): Promise<PackageState>
  fileTree(): Promise<FileNode>
  searchFiles(
    options: FileSearchOptions,
    signal?: AbortSignal,
  ): Promise<FileSearchResult>
  readFile(path: string): Promise<FileContent>
  writeFile(file: FileContent): Promise<FileWriteResult>
  uploadAsset(file: File): Promise<AssetUploadResult>
  createSlide(request: CreateSlideRequest): Promise<SlideSummary>
  updateSlide(
    id: SlideId,
    request: UpdateSlideRequest,
    /** keepalive lets the request finish after the page closes. */
    options?: { keepalive?: boolean },
  ): Promise<SlideSummary>
  duplicateSlide(id: SlideId): Promise<SlideSummary>
  deleteSlide(id: SlideId): Promise<void>
  /** Undoes a delete made since the project was opened. */
  restoreSlide(id: SlideId): Promise<SlideSummary>
  reorderSlides(ids: SlideId[], sections?: SectionMembership[]): Promise<void>
  createSection(title: string): Promise<DeckSection>
  updateSection(
    id: SectionId,
    patch: { title?: string; collapsed?: boolean },
  ): Promise<DeckSection>
  deleteSection(id: SectionId): Promise<void>
  reorderSections(ids: SectionId[]): Promise<SectionId[]>
  buildSlide(id: SlideId): Promise<Job>
  buildAll(): Promise<Job>
  /** Static inspection of what a build of every slide would take on this computer. */
  buildEstimate(): Promise<BuildEstimate>
  renderVideo(id: SlideId, quality: VideoQuality): Promise<Job>
  verifyVideo(id: SlideId, verified: boolean): Promise<SlideSummary>
  exportPdf(options: ExportOptions): Promise<Job>
  latestExportUrl(): string
  artifactUrl(id: SlideId, file: string): string
  importedVideoUrl(id: SlideId): string
  importedVideoPosterUrl(id: SlideId): string
  interactiveFallbackUrl(id: SlideId): string
  buildMetadata(id: SlideId): Promise<BuildMetadata | null>
  jobs(): Promise<Job[]>
  cancelJob(id: string): Promise<void>
  diagnostics(id?: SlideId): Promise<Diagnostic[]>
  /** Source position under a point of the current build's PDF. */
  sourceLocation(id: SlideId, point: PagePoint): Promise<SourceLocation>
  aiStatus(): Promise<AiStatus>
  /** Exactly what a proposal request for this slide would send. */
  aiContext(slideId: SlideId): Promise<AiContext>
  /** Aborting `signal` cancels generation and rejects with AI_CANCELLED. */
  aiPropose(
    request: AiProposalRequest,
    options: AiStreamOptions,
  ): Promise<AiProposal>
  aiReject(proposalId: string): Promise<void>
  aiAccept(proposalId: string): Promise<AiApplyResult>
  aiUndo(checkpointId: string): Promise<AiUndoResult>
  subscribe(
    listener: (event: ApiEvent) => void,
    onConnectionChange?: (connected: boolean) => void,
  ): () => void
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
