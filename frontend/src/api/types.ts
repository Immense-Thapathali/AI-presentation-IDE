import type { components, operations } from './generated/contract'

export type Schemas = components['schemas']
export type SlideId = Schemas['SlideId']
export type SlideType = Schemas['SlideType']
export type SlideLayout = Schemas['SlideLayout']
export type DeckEngine = Schemas['DeckEngine']
export type LatexCompiler = Schemas['LatexCompiler']
export type SlideStatus = Schemas['SlideStatus']
export type SlideSummary = Schemas['SlideSummary']
export type SlideDepth = Schemas['SlideDepth']
export type DeckSection = Schemas['DeckSection']
export type SectionId = Schemas['SectionId']
export type SectionMembership = {
  id: SectionId
  slides: SlideId[]
}
export type BuildMetadata = Schemas['BuildMetadata']
export type Health = Schemas['Health']
export type Job = Schemas['Job']
export type BuildEstimate = Schemas['BuildEstimate']
export type VideoQuality = NonNullable<Job['quality']>
export type ExportOptions = {
  depthFilter: 'full' | 'core' | 'skip-appendix'
  videoSlides: 'skip' | 'placeholder'
}
export type JobLog = Schemas['JobLogEventData']
export type Diagnostic = Schemas['Diagnostic']
export type FileNode = Schemas['FileNode']
export type FileContent = Schemas['FileContent']
export type FileSearchMatch = Schemas['FileSearchMatch']
export type FileSearchResult = Schemas['FileSearchResult']
export type FileSearchOptions = operations['searchFiles']['parameters']['query']
export type FileWriteResult = Schemas['FileWriteResult']
export type AssetUploadResult = Schemas['AssetUploadResult']
export type SourceLocation = Schemas['SourceLocation']
/** 1-based page; x and y in PDF points from the top-left corner. */
export type PagePoint = { page: number; x: number; y: number }
export type ProjectManifest = Omit<Schemas['slideforge.schema'], '$defs'>
export type Project = Omit<Schemas['Project'], 'manifest'> & {
  manifest: ProjectManifest
}
export type ApiError = Schemas['Error']
export type ProjectOpenRequest = { path: string }
export type ProjectCreateRequest = {
  path: string
  title: string
  engine?: DeckEngine
  latexCompiler?: LatexCompiler
}
export type PackageState = Schemas['PackageState']
export type AiStatus = Schemas['AiStatus']
export type AiContext = Schemas['AiContext']
export type AiProposalRequest = Schemas['AiProposalRequest']
export type AiProposal = Schemas['AiProposal']
export type AiApplyResult = Schemas['AiApplyResult']
export type AiUndoResult = Schemas['AiUndoResult']
export type AiStreamOptions = {
  signal: AbortSignal
  onDelta: (text: string) => void
}
export type CreateSlideRequest =
  operations['createSlide']['requestBody']['content']['application/json']
export type CreateSectionRequest =
  operations['createSection']['requestBody']['content']['application/json']
export type UpdateSectionRequest =
  operations['updateSection']['requestBody']['content']['application/json']
export type UpdateSlideRequest =
  operations['patchSlide']['requestBody']['content']['application/json']
export type UpdateProjectSettingsRequest =
  operations['updateProjectSettings']['requestBody']['content']['application/json']

export type ApiEvent =
  | { name: 'job.created' | 'job.updated'; data: Schemas['JobEventData'] }
  | { name: 'job.log'; data: Schemas['JobLogEventData'] }
  | { name: 'slide.status'; data: Schemas['SlideStatusEventData'] }
  | {
      name: 'diagnostics.updated'
      data: Schemas['DiagnosticsUpdatedEventData']
    }
  | { name: 'file.changed'; data: Schemas['FileChangedEventData'] }
  | { name: 'project.reloaded'; data: { project: Project } }
