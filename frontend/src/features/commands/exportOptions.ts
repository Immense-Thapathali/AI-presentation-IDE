import type {
  DepthFilter,
  ExportPdfOptions,
  PaperSize,
  VideoSlideMode,
} from './types'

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
  {
    value: 'placeholder',
    label: 'Include videos',
    description: 'A still frame with title and caption.',
  },
  {
    value: 'text',
    label: 'No videos',
    description: 'Keep only title and caption.',
  },
  {
    value: 'skip',
    label: 'Skip video slides',
    description: 'Leave those slides out.',
  },
]

export const PAPER_CHOICES: { value: PaperSize; label: string }[] = [
  { value: 'slide', label: 'Slide size (16:9)' },
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'US Letter' },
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
