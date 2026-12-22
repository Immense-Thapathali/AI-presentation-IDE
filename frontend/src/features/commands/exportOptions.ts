import type { DepthFilter, ExportPdfOptions, VideoSlideMode } from './types'

export interface ChoiceSpec<T extends string> {
  value: T
  label: string
  description: string
}

export const DEPTH_FILTER_CHOICES: ChoiceSpec<DepthFilter>[] = [
  { value: 'full', label: 'Full', description: 'Every slide.' },
  { value: 'core', label: 'Core', description: 'Core slides, no deep dives.' },
  {
    value: 'skip-appendix',
    label: 'Skip appendix',
    description: 'Everything except appendix slides.',
  },
]

export const VIDEO_SLIDE_CHOICES: ChoiceSpec<VideoSlideMode>[] = [
  { value: 'skip', label: 'Skip', description: 'Leave video slides out.' },
  {
    value: 'placeholder',
    label: 'Placeholder page',
    description: 'Page with title and caption.',
  },
]

export const DEFAULT_EXPORT_OPTIONS: ExportPdfOptions = {
  depthFilter: 'full',
  videoSlides: 'placeholder',
}

export const EXPORT_FORM_SPEC = {
  format: 'pdf',
  fields: [
    { name: 'depthFilter', label: 'Depth', choices: DEPTH_FILTER_CHOICES },
    {
      name: 'videoSlides',
      label: 'Video slides',
      choices: VIDEO_SLIDE_CHOICES,
    },
  ],
} as const

export function normalizeExportOptions(input: unknown): ExportPdfOptions {
  const o = (input ?? {}) as Partial<Record<keyof ExportPdfOptions, unknown>>
  return {
    depthFilter: DEPTH_FILTER_CHOICES.some((c) => c.value === o.depthFilter)
      ? (o.depthFilter as DepthFilter)
      : DEFAULT_EXPORT_OPTIONS.depthFilter,
    videoSlides: VIDEO_SLIDE_CHOICES.some((c) => c.value === o.videoSlides)
      ? (o.videoSlides as VideoSlideMode)
      : DEFAULT_EXPORT_OPTIONS.videoSlides,
  }
}
