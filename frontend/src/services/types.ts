export type SlideId = string
export type SlideType = 'text' | 'video'
export type SlideDepth = 'core' | 'deep-dive' | 'appendix'
export type SlideStatus = 'never-built' | 'stale' | 'building' | 'ready' | 'failed'

export interface ProjectManifest {
  version: 1
  title: string
  author: string
  slides: SlideId[]
  settings: {
    aspectRatio: '16:9'
    previewVideoQuality: 'low'
    finalVideoQuality: 'high'
  }
}

export interface SlideSummary {
  id: SlideId
  type: SlideType
  title: string
  depth: SlideDepth
  status: SlideStatus
  pageCount: number | null
  verified: boolean | null
}

export interface Project {
  manifest: ProjectManifest
  slides: SlideSummary[]
}

export interface Health {
  builderMode: 'real' | 'mock'
  tools: {
    latex: ToolStatus
    python: ToolStatus
    manim: ToolStatus
    ffmpeg: ToolStatus
  }
}

export interface ToolStatus {
  found: boolean
  version: string | null
  path: string | null
}

export interface ApiError {
  error: {
    code: string
    message: string
    details?: Record<string, unknown>
  }
}

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export interface Job {
  id: string
  kind: 'build-slide' | 'build-all' | 'render-video' | 'export-pdf'
  slideId: SlideId | null
  quality: 'low' | 'high' | null
  status: JobStatus
  progress: number
  startedAt: string | null
  finishedAt: string | null
}

export interface Diagnostic {
  id: string
  slideId?: SlideId | null
  severity: 'error' | 'warning' | 'info'
  source: 'latex' | 'python' | 'manim' | 'toolchain' | 'project'
  message: string
  file?: string
  line?: number
}

export type ApiEvent =
  | { name: 'job.created' | 'job.updated'; data: { job: Job } }
  | { name: 'job.log'; data: { jobId: string; stream: 'stdout' | 'stderr'; line: string } }
  | { name: 'slide.status'; data: { slideId: SlideId; status: SlideStatus } }
  | { name: 'diagnostics.updated'; data: { slideId: SlideId; diagnostics: Diagnostic[] } }
  | { name: 'file.changed'; data: { path: string; origin: 'app' | 'external' } }
  | { name: 'project.reloaded'; data: { project: Project } }
