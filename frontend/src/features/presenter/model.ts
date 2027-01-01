import type { SlideSummary } from '../../api'
import type { SlideNumberLabel } from '../numbering/slideNumberLabels'
import {
  withVersion,
  type ArtifactResolver,
  type BuildCheck,
} from '../output/artifacts'
import {
  interactiveParameterDefaults,
  interactiveParameterDeclarations,
  type InteractiveParameterDeclarations,
  type InteractiveCamera,
  type InteractiveValues,
} from './interactiveRuntime'

export const PRESENT_ROUTE = '/present'
export const PRESENTER_VIEW_ROUTE = '/presenter-view'

export type DepthFilter = 'full' | 'core' | 'skip-appendix'

export const DEPTH_OPTIONS: { value: DepthFilter; label: string }[] = [
  { value: 'full', label: 'Full' },
  { value: 'core', label: 'Core only' },
  { value: 'skip-appendix', label: 'Skip appendix' },
]

type Slide = Pick<SlideSummary, 'id' | 'title'> & {
  url: string
  mock: boolean
  slideNumber?: SlideNumberLabel
}

export type BuiltSlide =
  | (Slide & { type: 'text'; pageCount: number })
  | (Slide & { type: 'video'; poster: string })
  | (Slide & { type: 'interactive'; fallback: string })

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]

const NEXT_KEYS = ['arrowright', 'arrowdown', 'pagedown', ' ', 'enter', 'n']
const PREVIOUS_KEYS = ['arrowleft', 'arrowup', 'pageup', 'backspace', 'p']

/** Slide show direction of a `KeyboardEvent.key`, or 0 for other keys. */
export function navigationDirection(key: string): -1 | 0 | 1 {
  const name = key.toLowerCase()
  return NEXT_KEYS.includes(name) ? 1 : PREVIOUS_KEYS.includes(name) ? -1 : 0
}

export type Cursor = { index: number; page: number }
export type PageCounts = Record<string, number>
export type SlideDetails = {
  notes: string
  caption: string
  autoplay: boolean | null
  volume: number
  interactiveParameters: InteractiveParameterDeclarations
  interactiveValues: InteractiveValues
  interactiveCamera?: InteractiveCamera
}
export type Deck = {
  id: string
  title: string
  slides: BuiltSlide[]
  startedAt: number
  videoAutoplay?: boolean
  /** Position in `slides` where the show opens; the first slide by default. */
  startIndex?: number
}

export type Frame = {
  slide: BuiltSlide
  cursor: Cursor
  caption: string
  pages: number
  autoplay: boolean | null
  volume: number
  playbackReady?: boolean
  interactiveParameters?: InteractiveParameterDeclarations
  interactiveValues?: InteractiveValues
  interactiveCamera?: InteractiveCamera
}

export type ViewState = {
  title: string
  startedAt: number
  count: number
  current: Frame
  next: Frame | null
  notes: string
  blank: 'black' | 'white' | null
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

export function buildDeck(
  slides: readonly SlideSummary[],
  outputs: ReadonlyMap<string, BuildCheck>,
  artifactUrl: ArtifactResolver,
  importedUrl?: (id: string, kind: 'media' | 'poster') => string,
  interactiveFallbackUrl?: (id: string) => string,
): BuiltSlide[] {
  return slides.flatMap<BuiltSlide>(({ id, title, type, videoSource }) => {
    if (type === 'interactive') {
      if (!interactiveFallbackUrl) return []
      const fallback = interactiveFallbackUrl(id)
      return [{ id, title, type, fallback, url: fallback, mock: false }]
    }
    if (type === 'video' && videoSource === 'imported') {
      if (!importedUrl) return []
      return [
        {
          id,
          title,
          type: 'video',
          url: importedUrl(id, 'media'),
          poster: importedUrl(id, 'poster'),
          mock: false,
        },
      ]
    }
    const output = outputs.get(id)
    if (!output || output === 'unavailable') return []
    const url = (file: string) =>
      withVersion(artifactUrl(id, file), output.version)
    const saved = { id, title, url: url(output.file), mock: output.mock }
    return output.type === 'text'
      ? [{ ...saved, type: 'text', pageCount: output.pageCount }]
      : [{ ...saved, type: 'video', poster: url('poster.png') }]
  })
}

/**
 * Where a show from `startId` opens: that slide, else the next one in the show,
 * else the closest one before it.
 */
export function startIndexFor(
  order: readonly Pick<SlideSummary, 'id'>[],
  deck: readonly Pick<BuiltSlide, 'id'>[],
  startId: string | null,
) {
  const from = order.findIndex(({ id }) => id === startId)
  if (from < 0 || !deck.length) return 0
  const position = new Map(order.map(({ id }, index) => [id, index]))
  const next = deck.findIndex(({ id }) => (position.get(id) ?? -1) >= from)
  return next < 0 ? deck.length - 1 : next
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
      const { notes, caption, autoplay, volume } = data as Record<
        string,
        unknown
      >
      const playbackAutoplay: boolean | null =
        autoplay === true ? true : autoplay === false ? false : null
      let interactiveParameters: InteractiveParameterDeclarations = {}
      let interactiveValues: InteractiveValues = {}
      try {
        interactiveParameters = interactiveParameterDeclarations(content)
        interactiveValues = interactiveParameterDefaults(interactiveParameters)
      } catch {
        // The interactive frame reports invalid parameter metadata as a diagnostic.
      }
      return {
        notes: typeof notes === 'string' ? notes : '',
        caption: typeof caption === 'string' ? caption : '',
        autoplay: playbackAutoplay,
        volume:
          typeof volume === 'number' &&
          Number.isFinite(volume) &&
          volume >= 0 &&
          volume <= 1
            ? volume
            : 1,
        interactiveParameters,
        interactiveValues,
      }
    }
  } catch {
    // Missing or malformed metadata does not block built output.
  }
  return {
    notes: '',
    caption: '',
    autoplay: null,
    volume: 1,
    interactiveParameters: {},
    interactiveValues: {},
  }
}
