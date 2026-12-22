import type { SlideSummary } from '../../api'

export const PRESENT_ROUTE = '/present'
export const PRESENTER_VIEW_ROUTE = '/presenter-view'

export type DepthFilter = 'full' | 'core' | 'skip-appendix'

export const DEPTH_OPTIONS: { value: DepthFilter; label: string }[] = [
  { value: 'full', label: 'Full' },
  { value: 'core', label: 'Core only' },
  { value: 'skip-appendix', label: 'Skip appendix' },
]

type Slide = Pick<SlideSummary, 'id' | 'title'>

export type BuiltSlide =
  | (Slide & { type: 'text'; url: string; pageCount: number })
  | (Slide & { type: 'video'; urls: string[]; poster: string })

export type Cursor = { index: number; page: number }
export type PageCounts = Record<string, number>
export type SlideDetails = { notes: string; caption: string }
export type Deck = {
  id: string
  title: string
  mock: boolean
  slides: BuiltSlide[]
  startedAt: number
}

export type Frame = {
  slide: BuiltSlide
  cursor: Cursor
  caption: string
  pages: number
}

export type ViewState = {
  title: string
  mock: boolean
  startedAt: number
  count: number
  current: Frame
  next: Frame | null
  notes: string
  blackout: boolean
}

export function filterSlides(
  slides: readonly SlideSummary[],
  filter: DepthFilter,
) {
  return slides.filter(
    (slide) =>
      filter === 'full' ||
      (filter === 'core' ? slide.depth === 'core' : slide.depth !== 'appendix'),
  )
}

export function canPresent(slide: SlideSummary, mock: boolean) {
  if (slide.status === 'never-built') return false
  if (slide.status === 'ready') return true
  return slide.type === 'text'
    ? (slide.pageCount ?? 0) > 0
    : Boolean(slide.verified || (!mock && slide.status === 'stale'))
}

type ArtifactFile =
  'slide.pdf' | 'scene.low.mp4' | 'scene.high.mp4' | 'poster.png'

export function buildDeck(
  slides: readonly SlideSummary[],
  mock: boolean,
  artifactUrl: (id: string, file: ArtifactFile) => string,
): BuiltSlide[] {
  return slides
    .filter((slide) => canPresent(slide, mock))
    .map((slide) => {
      const { id, title } = slide
      if (slide.type === 'text') {
        return {
          id,
          title,
          type: 'text',
          url: artifactUrl(id, 'slide.pdf'),
          pageCount: Math.max(1, slide.pageCount ?? 1),
        }
      }
      const low = artifactUrl(id, 'scene.low.mp4')
      return {
        id,
        title,
        type: 'video',
        urls: slide.verified
          ? [...new Set([artifactUrl(id, 'scene.high.mp4'), low])]
          : [low],
        poster: artifactUrl(id, 'poster.png'),
      }
    })
}

export function getPageCount(slide: BuiltSlide, counts: PageCounts) {
  return slide.type === 'text' ? (counts[slide.id] ?? slide.pageCount) : 1
}

export function step(
  slides: readonly BuiltSlide[],
  cursor: Cursor,
  counts: PageCounts,
  direction: -1 | 1,
): Cursor | null {
  const slide = slides[cursor.index]
  if (direction === 1 && cursor.page < getPageCount(slide, counts)) {
    return { ...cursor, page: cursor.page + 1 }
  }
  if (direction === -1 && cursor.page > 1) {
    return { ...cursor, page: cursor.page - 1 }
  }
  const index = cursor.index + direction
  if (index < 0 || index >= slides.length) return null
  return {
    index,
    page: direction === -1 ? getPageCount(slides[index], counts) : 1,
  }
}

export function formatElapsed(startedAt: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000))
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

export function parseSlideDetails(content: string): SlideDetails {
  try {
    const data: unknown = JSON.parse(content)
    if (typeof data === 'object' && data !== null) {
      const { notes, caption } = data as Record<string, unknown>
      return {
        notes: typeof notes === 'string' ? notes : '',
        caption: typeof caption === 'string' ? caption : '',
      }
    }
  } catch {
    // Missing or malformed metadata does not block built output.
  }
  return { notes: '', caption: '' }
}
