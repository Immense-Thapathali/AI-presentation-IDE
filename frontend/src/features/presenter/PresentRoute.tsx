import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Maximize,
  Minimize,
  PenLine,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../api'
import { useCommands } from '../keyboard/manager'
import { navigate } from '../../routing'
import { Badge, Button, IconButton, Kbd } from '../../ui'
import { preloadVideo, warmPdfPage } from '../output'
import { AnnotationStage, type Stroke } from './AnnotationStage'
import { ElapsedTimer } from './ElapsedTimer'
import {
  getPageCount,
  parseSlideDetails,
  PLAYBACK_RATES,
  PRESENT_ROUTE,
  PRESENTER_VIEW_ROUTE,
  step,
  type Cursor,
  type Deck,
  type PageCounts,
  type SlideDetails,
  type ViewState,
} from './model'
import {
  parseInteractiveCamera,
  updateInteractiveParameterValues,
  type InteractiveCamera,
} from './interactiveRuntime'
import { PresenterDialog } from './PresenterDialog'
import { getPresentation, setPresentation } from './session'
import { SlideFrame } from './SlideFrame'
import { usePresenterChannel } from './usePresenterChannel'
import '../output/banner.css'
import './presenter.css'

const first = { index: 0, page: 1 }
const emptyStrokes: Stroke[] = []
const IDLE_MS = 3000

/** True once the pointer has rested, so on-screen controls can fade away. */
function useIdle() {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    let timer = window.setTimeout(() => setIdle(true), IDLE_MS)
    const wake = (event: Event) => {
      // Slide navigation keys keep the stage clean; Tab reveals the controls.
      if (event instanceof KeyboardEvent && event.key !== 'Tab') return
      window.clearTimeout(timer)
      setIdle(false)
      timer = window.setTimeout(() => setIdle(true), IDLE_MS)
    }
    const events = ['pointermove', 'pointerdown', 'keydown'] as const
    events.forEach((name) => window.addEventListener(name, wake))
    return () => {
      window.clearTimeout(timer)
      events.forEach((name) => window.removeEventListener(name, wake))
    }
  }, [])
  return idle
}

function goToWorkspace() {
  navigate('/workspace')
}

export function PresentRoute({
  onExit = goToWorkspace,
}: {
  onExit?: () => void
}) {
  const deck = getPresentation()
  if (!deck?.slides.length) {
    return (
      <main className="presenter-shell presenter-standby" data-theme="graphite">
        <p className="presenter-section-label">Presentation</p>
        <h1>No presentation is running</h1>
        <p className="presenter-muted">
          Start a presentation from your workspace.
        </p>
        <Button onClick={onExit}>Back to workspace</Button>
      </main>
    )
  }
  return <Presentation key={deck.id} deck={deck} onExit={onExit} />
}

function Presentation({ deck, onExit }: { deck: Deck; onExit: () => void }) {
  const [cursor, setCursor] = useState<Cursor>({
    index: Math.min(deck.startIndex ?? 0, deck.slides.length - 1),
    page: 1,
  })
  const [counts, setCounts] = useState<PageCounts>({})
  const [details, setDetails] = useState<Record<string, SlideDetails>>({})
  const [interactiveValuesBySlide, setInteractiveValuesBySlide] = useState<
    Record<string, Record<string, number | boolean | string>>
  >({})
  const [interactiveCameraBySlide, setInteractiveCameraBySlide] = useState<
    Record<string, InteractiveCamera>
  >({})
  const [blank, setBlank] = useState<ViewState['blank']>(null)
  const [showNotes, setShowNotes] = useState(false)
  const [showTimer, setShowTimer] = useState(false)
  const [showJump, setShowJump] = useState(false)
  const [pen, setPen] = useState(false)
  const [laserHeld, setLaserHeld] = useState(false)
  const [laserOn, setLaserOn] = useState(false)
  const laser = laserHeld || laserOn
  const typedNumber = useRef('')
  const playStepHeld = useRef(false)
  const [ink, setInk] = useState<Record<string, Stroke[]>>({})
  const [notice, setNotice] = useState('')
  const [fullscreen, setFullscreen] = useState(() =>
    Boolean(document.fullscreenElement),
  )
  const idle = useIdle()
  const media = useRef<HTMLDivElement>(null)
  const exited = useRef(false)
  const { slides } = deck
  const slide = slides[cursor.index]
  const nextSlide = slides[cursor.index + 1]
  const inkKey = `${slide.id}:${cursor.page}`
  const strokes = ink[inkKey] ?? emptyStrokes

  useEffect(() => {
    let active = true
    for (const item of [slide, nextSlide]) {
      if (!item) continue
      const { id } = item
      void api.readFile(`slides/${id}/slide.json`).then(
        ({ content }) => {
          if (active) {
            const parsed = parseSlideDetails(content)
            setDetails((previous) => ({ ...previous, [id]: parsed }))
            if (item.type === 'interactive') {
              setInteractiveValuesBySlide((previous) =>
                id in previous
                  ? previous
                  : { ...previous, [id]: parsed.interactiveValues },
              )
            }
          }
        },
        () => {
          if (active) {
            setDetails((previous) => ({
              ...previous,
              [id]: {
                notes: '',
                caption: '',
                autoplay: null,
                volume: 1,
                interactiveParameters: {},
                interactiveValues: {},
              },
            }))
          }
        },
      )
    }
    return () => {
      active = false
    }
  }, [slide, nextSlide])

  const view = useMemo<ViewState>(() => {
    return {
      title: deck.title,
      startedAt: deck.startedAt,
      count: slides.length,
      current: {
        slide,
        cursor,
        caption: details[slide.id]?.caption ?? '',
        pages: getPageCount(slide, counts),
        autoplay: details[slide.id]?.autoplay ?? null,
        volume: details[slide.id]?.volume ?? 1,
        playbackReady: details[slide.id] !== undefined,
        interactiveParameters: details[slide.id]?.interactiveParameters ?? {},
        interactiveValues:
          interactiveValuesBySlide[slide.id] ??
          details[slide.id]?.interactiveValues ??
          {},
        interactiveCamera: interactiveCameraBySlide[slide.id],
      },
      next: nextSlide
        ? {
            slide: nextSlide,
            cursor: { index: cursor.index + 1, page: 1 },
            caption: details[nextSlide.id]?.caption ?? '',
            pages: getPageCount(nextSlide, counts),
            autoplay: details[nextSlide.id]?.autoplay ?? null,
            volume: details[nextSlide.id]?.volume ?? 1,
            playbackReady: details[nextSlide.id] !== undefined,
            interactiveParameters:
              details[nextSlide.id]?.interactiveParameters ?? {},
            interactiveValues:
              interactiveValuesBySlide[nextSlide.id] ??
              details[nextSlide.id]?.interactiveValues ??
              {},
            interactiveCamera: interactiveCameraBySlide[nextSlide.id],
          }
        : null,
      notes: details[slide.id]?.notes ?? '',
      blank,
    }
  }, [
    blank,
    counts,
    cursor,
    deck,
    details,
    interactiveCameraBySlide,
    interactiveValuesBySlide,
    nextSlide,
    slide,
    slides.length,
  ])
  const updateInteractiveParameters = useCallback(
    (slideId: string, proposed: unknown) => {
      if (slide.id !== slideId) return
      const declarations = details[slideId]?.interactiveParameters
      if (!declarations) return
      try {
        const changes = updateInteractiveParameterValues(
          declarations,
          {},
          proposed,
        )
        setInteractiveValuesBySlide((previous) => ({
          ...previous,
          [slideId]: {
            ...(previous[slideId] ?? details[slideId]?.interactiveValues ?? {}),
            ...changes,
          },
        }))
      } catch {
        setNotice('Invalid interactive parameter values were ignored.')
      }
    },
    [details, slide.id],
  )
  const updateInteractiveCamera = useCallback(
    (slideId: string, value: unknown) => {
      if (slide.type !== 'interactive' || slide.id !== slideId) return
      const camera = parseInteractiveCamera(value)
      if (!camera) {
        setNotice('Invalid interactive camera values were ignored.')
        return
      }
      setInteractiveCameraBySlide((previous) => ({
        ...previous,
        [slideId]: camera,
      }))
    },
    [slide.id, slide.type],
  )
  const playVideo = useCallback((video: HTMLVideoElement) => {
    void video.play().catch((error: unknown) => {
      // Leaving or pausing before playback begins aborts the request.
      if (error instanceof DOMException && error.name === 'AbortError') return
      setNotice('The browser blocked playback. Click Play to start the video.')
    })
  }, [])

  // Every "next" and "previous" input comes through here.
  const move = useCallback(
    (direction: -1 | 1, repeat = false) => {
      typedNumber.current = ''
      if (direction === 1) {
        // Auto-repeat of the press that started a video must not skip past it.
        if (repeat && playStepHeld.current) return
        playStepHeld.current = false
        const video = media.current?.querySelector('video')
        if (video && video.paused && !video.dataset.started) {
          if (repeat) return
          playStepHeld.current = true
          if (blank) {
            setBlank(null)
            return
          }
          // Marked before playing so that a refused video cannot trap the show.
          video.dataset.started = 'true'
          playVideo(video)
          return
        }
      }
      setCursor(
        (current) => step(slides, current, counts, direction) ?? current,
      )
    },
    [blank, counts, playVideo, slides],
  )
  const remoteMove = useCallback(
    (direction: -1 | 1, repeat: boolean) => {
      if (!showJump) move(direction, repeat)
    },
    [move, showJump],
  )
  usePresenterChannel(
    deck.id,
    view,
    updateInteractiveParameters,
    updateInteractiveCamera,
    remoteMove,
  )

  const upcomingPdf = nextSlide?.type === 'text' ? nextSlide.url : undefined
  const upcomingVideo = nextSlide?.type === 'video' ? nextSlide.url : undefined
  const pageUrl =
    slide.type === 'text' && cursor.page < view.current.pages
      ? slide.url
      : undefined
  const nextPage = cursor.page + 1
  useEffect(() => {
    if (upcomingPdf) void warmPdfPage(upcomingPdf, 1).catch(() => {})
  }, [upcomingPdf])
  useEffect(() => {
    if (pageUrl) void warmPdfPage(pageUrl, nextPage).catch(() => {})
  }, [pageUrl, nextPage])
  useEffect(() => {
    if (upcomingVideo) return preloadVideo(upcomingVideo)
  }, [upcomingVideo])

  const saveVideoVolume = useCallback((id: string, volume: number) => {
    void api
      .updateSlide(id, { volume })
      .catch((error: unknown) =>
        setNotice(
          error instanceof Error
            ? error.message
            : 'Could not save the video volume.',
        ),
      )
  }, [])
  const onPdfLoad = useCallback(
    (id: string, pages: number) => {
      setCounts((existing) =>
        existing[id] === pages ? existing : { ...existing, [id]: pages },
      )
      setCursor((current) =>
        slides[current.index]?.id === id && current.page > pages
          ? { ...current, page: pages }
          : current,
      )
    },
    [slides],
  )
  const exit = useCallback(() => {
    if (exited.current) return
    exited.current = true
    setPresentation(null)
    if (document.fullscreenElement)
      void document.exitFullscreen?.().catch(() => {})
    onExit()
  }, [onExit])

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await document.documentElement.requestFullscreen()
      }
      setNotice('')
    } catch {
      setNotice('Fullscreen is not available in this window.')
    }
  }, [])

  useEffect(() => {
    const change = () => setFullscreen(Boolean(document.fullscreenElement))
    const fullscreenError = () =>
      setNotice('Fullscreen is not available in this window.')
    const onHistoryChange = () => {
      if (window.location.pathname === PRESENT_ROUTE) return
      setPresentation(null)
      if (document.fullscreenElement)
        void document.exitFullscreen?.().catch(() => {})
    }
    document.addEventListener('fullscreenchange', change)
    document.addEventListener('fullscreenerror', fullscreenError)
    window.addEventListener('popstate', onHistoryChange)
    return () => {
      document.removeEventListener('fullscreenchange', change)
      document.removeEventListener('fullscreenerror', fullscreenError)
      window.removeEventListener('popstate', onHistoryChange)
    }
  }, [])

  const toggleBlank = useCallback((color: 'black' | 'white') => {
    media.current?.querySelector('video')?.pause()
    setBlank((value) => (value === color ? null : color))
  }, [])

  const toggleVideo = useCallback(() => {
    const video = media.current?.querySelector('video')
    if (!video) return
    if (video.paused) playVideo(video)
    else video.pause()
  }, [playVideo])

  const changeSpeed = useCallback((direction: -1 | 1) => {
    const video = media.current?.querySelector('video')
    if (!video) return
    const rate = video.playbackRate
    const next =
      direction > 0
        ? PLAYBACK_RATES.find((value) => value > rate)
        : PLAYBACK_RATES.findLast((value) => value < rate)
    if (next) video.playbackRate = next
  }, [])

  const clearInk = useCallback(() => {
    setInk((value) => ({ ...value, [inkKey]: [] }))
  }, [inkKey])

  /** Number typed before Enter, when this key press is that Enter. */
  const jumpTarget = (event: KeyboardEvent) =>
    event.key === 'Enter' ? Number(typedNumber.current) : 0
  const enabled = !showJump
  useCommands(
    {
      'presenter.next': {
        enabled,
        // A typed slide number outranks whichever button kept focus.
        overActivation: (event) => jumpTarget(event) > 0,
        run: (event) => {
          const number = jumpTarget(event)
          typedNumber.current = ''
          if (number > 0)
            setCursor({ index: Math.min(number, slides.length) - 1, page: 1 })
          else move(1, event.repeat)
        },
      },
      'presenter.previous': {
        enabled,
        run: (event) => move(-1, event.repeat),
      },
      'presenter.first': { enabled, run: () => setCursor(first) },
      'presenter.last': {
        enabled,
        run: () =>
          setCursor({
            index: slides.length - 1,
            page: getPageCount(slides[slides.length - 1], counts),
          }),
      },
      'presenter.digit': {
        enabled,
        run: (event) => {
          typedNumber.current += event.key
        },
      },
      'presenter.jump': {
        enabled,
        run: () => {
          setLaserHeld(false)
          setLaserOn(false)
          setShowJump(true)
        },
      },
      'presenter.black': { enabled, run: () => toggleBlank('black') },
      'presenter.white': { enabled, run: () => toggleBlank('white') },
      'presenter.video': { enabled, run: () => toggleVideo() },
      'presenter.mute': {
        enabled,
        run: () => {
          const video = media.current?.querySelector('video')
          if (video) video.muted = !video.muted
        },
      },
      'presenter.slower': { enabled, run: () => changeSpeed(-1) },
      'presenter.faster': { enabled, run: () => changeSpeed(1) },
      'presenter.fullscreen': { enabled, run: () => void toggleFullscreen() },
      'presenter.notes': {
        enabled,
        run: () => setShowNotes((value) => !value),
      },
      'presenter.timer': {
        enabled,
        run: () => setShowTimer((value) => !value),
      },
      'presenter.pen': { enabled, run: () => setPen((value) => !value) },
      'presenter.erase': { enabled, run: () => clearInk() },
      'presenter.laser': { enabled, run: () => setLaserOn((value) => !value) },
      'presenter.laserHold': {
        enabled,
        run: () => setLaserHeld(true),
        release: () => setLaserHeld(false),
      },
      'presenter.exit': { enabled, run: () => exit() },
      'presenter.exitAlt': { enabled, run: () => exit() },
    },
    // Any other command drops a half-typed slide number.
    (command) => {
      if (command !== 'presenter.next' && command !== 'presenter.digit')
        typedNumber.current = ''
    },
  )
  useEffect(() => {
    const releaseLaser = () => setLaserHeld(false)
    window.addEventListener('blur', releaseLaser)
    return () => window.removeEventListener('blur', releaseLaser)
  }, [])

  const openPresenterView = () => {
    if (typeof BroadcastChannel === 'undefined') {
      setNotice('This browser does not support presenter view synchronization.')
      return
    }
    const link = `${PRESENTER_VIEW_ROUTE}?session=${encodeURIComponent(deck.id)}`
    const popup = window.open(
      link,
      `slideforge-presenter-${deck.id}`,
      'popup,width=1250,height=800',
    )
    if (!popup) {
      setNotice('Allow pop-ups to open presenter view in a second window.')
      return
    }
    popup.opener = null
    popup.focus()
    setNotice('')
  }

  return (
    <main
      className={`presenter-shell presenter-audience${blank ? ' is-blackout' : ''}${blank === 'white' ? ' is-whiteout' : ''}${idle && !notice ? ' is-idle' : ''}`}
      data-theme="graphite"
    >
      <header className="presenter-bar presenter-header">
        <div className="presenter-identity">
          <span className="presenter-section-label">Presentation</span>
          <h1>{deck.title}</h1>
          {slide.mock && <Badge tone="warning">Mock output</Badge>}
        </div>
        <div className="presenter-controls">
          <Button size="small" tone="ghost" onClick={openPresenterView}>
            <ExternalLink size={14} aria-hidden="true" /> Presenter view
          </Button>
          <IconButton
            label={fullscreen ? 'Leave fullscreen (F)' : 'Enter fullscreen (F)'}
            onClick={() => void toggleFullscreen()}
          >
            {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </IconButton>
          <Button size="small" tone="ghost" onClick={exit}>
            Exit <Kbd>Esc</Kbd>
          </Button>
        </div>
      </header>
      {notice && (
        <p
          className="surface-banner presenter-notice"
          data-tone="warn"
          role="status"
        >
          {notice}
        </p>
      )}
      <div className="presenter-stage" ref={media} aria-label="Slide output">
        <div className="presenter-stage-content" hidden={blank !== null}>
          <AnnotationStage
            key={inkKey}
            pen={pen}
            laser={laser}
            strokes={strokes}
            onDraw={(point, start) =>
              setInk((value) => {
                const drawn = value[inkKey] ?? emptyStrokes
                if (start) return { ...value, [inkKey]: [...drawn, [point]] }
                if (drawn.length === 0) return value
                return {
                  ...value,
                  [inkKey]: [
                    ...drawn.slice(0, -1),
                    [...drawn[drawn.length - 1], point],
                  ],
                }
              })
            }
          >
            <SlideFrame
              key={view.current.slide.id}
              frame={view.current}
              autoplay={
                view.current.playbackReady !== false &&
                (view.current.autoplay ?? deck.videoAutoplay ?? false)
              }
              onVolumeChange={saveVideoVolume}
              onInteractiveCameraChange={(slideId, camera) => {
                if (slideId !== slide.id) return
                setInteractiveCameraBySlide((previous) => ({
                  ...previous,
                  [slideId]: camera,
                }))
              }}
              onPdfLoad={onPdfLoad}
            />
          </AnnotationStage>
        </div>
      </div>
      {showNotes && (
        <aside className="presenter-audience-notes" aria-label="Speaker notes">
          <span className="presenter-section-label">Speaker notes</span>
          <p>{view.notes || 'No notes for this slide.'}</p>
        </aside>
      )}
      <footer className="presenter-bar presenter-footer">
        <div className="presenter-controls">
          <IconButton
            label="Previous step"
            disabled={!step(slides, cursor, counts, -1)}
            onClick={() => move(-1)}
          >
            <ArrowLeft size={16} />
          </IconButton>
          <div className="presenter-counter" aria-live="polite">
            <span className="presenter-readout">
              Slide {cursor.index + 1} / {slides.length}
            </span>
            {view.current.pages > 1 && (
              <span>
                Page {cursor.page} / {view.current.pages}
              </span>
            )}
          </div>
          <IconButton
            label="Next step"
            disabled={
              slide.type !== 'video' && !step(slides, cursor, counts, 1)
            }
            onClick={() => move(1)}
          >
            <ArrowRight size={16} />
          </IconButton>
          <Button size="small" tone="ghost" onClick={() => setShowJump(true)}>
            Jump <Kbd>G</Kbd>
          </Button>
        </div>
        <div className="presenter-controls">
          <Button
            size="small"
            tone="ghost"
            aria-pressed={showTimer}
            onClick={() => setShowTimer(!showTimer)}
          >
            Timer <Kbd>T</Kbd>
          </Button>
          <Button
            size="small"
            tone="ghost"
            aria-pressed={showNotes}
            onClick={() => setShowNotes(!showNotes)}
          >
            Notes <Kbd>S</Kbd>
          </Button>
          <Button
            size="small"
            tone="ghost"
            aria-pressed={blank !== null}
            onClick={() => toggleBlank(blank ?? 'black')}
          >
            {blank ? 'Restore output' : 'Blackout'} <Kbd>B</Kbd>
          </Button>
          <IconButton
            label="Pen (Ctrl+P)"
            aria-pressed={pen}
            onClick={() => setPen(!pen)}
          >
            <PenLine size={16} />
          </IconButton>
          <Button
            size="small"
            tone="ghost"
            disabled={!strokes.length}
            onClick={clearInk}
          >
            Clear ink <Kbd>E</Kbd>
          </Button>
          <span className="presenter-laser-hint">
            Hold <Kbd>L</Kbd> or press <Kbd>Ctrl+L</Kbd> for laser
          </span>
        </div>
      </footer>
      {showTimer && (
        <div className="presenter-timer-pill">
          <ElapsedTimer startedAt={deck.startedAt} />
        </div>
      )}
      <div className="presenter-progress" aria-hidden="true">
        <span
          style={{ width: `${((cursor.index + 1) / slides.length) * 100}%` }}
        />
      </div>
      {blank && (
        <button
          className="presenter-blackout-screen"
          type="button"
          aria-label={`Restore output (${blank === 'black' ? 'B' : 'W'})`}
          onClick={() => toggleBlank(blank)}
        />
      )}
      <PresenterDialog
        open={showJump}
        title="Jump to slide"
        onClose={() => setShowJump(false)}
      >
        <ol className="presenter-jump-list">
          {slides.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                aria-current={cursor.index === index ? 'step' : undefined}
                onClick={() => {
                  setCursor({ index, page: 1 })
                  setShowJump(false)
                }}
              >
                <span className="presenter-readout">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span>{item.title}</span>
              </button>
            </li>
          ))}
        </ol>
      </PresenterDialog>
    </main>
  )
}
