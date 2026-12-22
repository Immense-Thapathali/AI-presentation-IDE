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
