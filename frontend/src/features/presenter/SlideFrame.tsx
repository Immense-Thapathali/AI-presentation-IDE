import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SlideNumberOverlay } from '../numbering/SlideNumberOverlay'
import { LazyPdfViewer } from '../output'
import { Button } from '../../ui'
import { InteractiveFrame } from './InteractiveFrame'
import type { InteractiveCamera } from './interactiveRuntime'
import { PLAYBACK_RATES, type Frame } from './model'

function FrameError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="presenter-frame-empty" role="alert">
      <strong>Build output could not be loaded</strong>
      <span>Check that the saved artifact is still available.</span>
      <Button size="small" onClick={onRetry}>
        Retry output
      </Button>
    </div>
  )
}

export function SlideFrame({
  frame,
  preview = false,
  onPdfLoad,
  autoplay = false,
  onVolumeChange,
  onInteractiveCameraChange,
  interactiveActive,
}: {
  frame: Frame
  preview?: boolean
  onPdfLoad?: (id: string, pages: number) => void
  autoplay?: boolean
  onVolumeChange?: (slideId: string, volume: number) => void
  onInteractiveCameraChange?: (
    slideId: string,
    camera: InteractiveCamera,
  ) => void
  interactiveActive?: boolean
}) {
  const { slide, cursor, caption } = frame
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [posterFailed, setPosterFailed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [volume, setVolume] = useState(frame.volume)
  const [rate, setRate] = useState(1)
  const video = useRef<HTMLVideoElement>(null)
  const pickedByPointer = useRef(false)
  const volumeTimer = useRef<number | null>(null)
  const playbackEpoch = useRef(0)
  const savedVolume = useRef(frame.volume)
  const latestVolume = useRef(frame.volume)
  const retry = () => {
    setAttempt((value) => value + 1)
    setFailed(false)
    setPosterFailed(false)
  }

  useEffect(() => {
    if (video.current) video.current.volume = volume
  }, [volume])

  // `attempt` remounts the element, which would otherwise reset the speed.
  useEffect(() => {
    if (video.current) video.current.playbackRate = rate
  }, [attempt, rate])

  useEffect(
    () => () => {
      if (volumeTimer.current !== null) {
        window.clearTimeout(volumeTimer.current)
      }
      if (latestVolume.current !== savedVolume.current) {
        onVolumeChange?.(slide.id, latestVolume.current)
      }
    },
    [onVolumeChange, slide.id],
  )

  const queueVolume = (next: number) => {
    latestVolume.current = next
    if (volumeTimer.current !== null) {
      window.clearTimeout(volumeTimer.current)
    }
    volumeTimer.current = window.setTimeout(() => {
      volumeTimer.current = null
      if (latestVolume.current === savedVolume.current) return
      savedVolume.current = latestVolume.current
      onVolumeChange?.(slide.id, latestVolume.current)
    }, 200)
  }

  useEffect(() => {
    const element = video.current
    if (!element || preview || slide.type !== 'video') return
    const epoch = ++playbackEpoch.current
    element.pause()
    setPlaying(false)
    setBlocked(false)
    if (autoplay) {
      // `data-started` tells the show that "next" has no video left to start.
      element.dataset.started = 'true'
      void element.play().then(
        () => {
          if (playbackEpoch.current !== epoch) {
            element.pause()
            return
          }
          setPlaying(true)
        },
        () => {
          if (playbackEpoch.current !== epoch) return
          delete element.dataset.started
          setPlaying(false)
          setBlocked(true)
        },
      )
    }
    return () => {
      playbackEpoch.current += 1
      element.pause()
    }
  }, [attempt, autoplay, preview, slide.id, slide.type])

  const play = () => {
    const element = video.current
    if (!element) return
    const epoch = playbackEpoch.current
    void element.play().then(
      () => {
        if (playbackEpoch.current !== epoch) {
          element.pause()
          return
        }
        setPlaying(true)
        setBlocked(false)
      },
      () => {
        if (playbackEpoch.current !== epoch) return
        setPlaying(false)
        setBlocked(true)
      },
    )
  }

  const replay = () => {
    const element = video.current
    if (!element) return
    element.currentTime = 0
    play()
  }

  if (failed) return <FrameError onRetry={retry} />
  const numbered = (content: ReactNode) => (
    <>
      {content}
      {slide.slideNumber && <SlideNumberOverlay label={slide.slideNumber} />}
    </>
  )
  if (slide.type === 'text') {
    return numbered(
      <LazyPdfViewer
        key={attempt}
        src={slide.url}
        page={cursor.page}
        onLoad={({ numPages }) => onPdfLoad?.(slide.id, numPages)}
        onError={() => setFailed(true)}
        fit="contain"
        controls={false}
        background="transparent"
        ariaLabel={`${slide.title}, page`}
      />,
    )
  }
  if (slide.type === 'interactive') {
    return numbered(
      <InteractiveFrame
        id={slide.id}
        title={slide.title}
        fallback={slide.fallback}
        active={interactiveActive ?? !preview}
        parameters={frame.interactiveValues}
        camera={frame.interactiveCamera}
        onCameraChange={(camera) =>
          onInteractiveCameraChange?.(slide.id, camera)
        }
      />,
    )
  }
  return numbered(
    <figure className="presenter-video">
      <strong>{slide.title}</strong>
      {preview && !posterFailed ? (
        <img
          src={slide.poster}
          alt=""
          aria-label="Video poster"
          onError={() => setPosterFailed(true)}
        />
      ) : (
        <video
          ref={video}
          key={attempt}
          aria-label={slide.title}
          controls={!preview}
          muted={preview}
          playsInline
          preload="metadata"
          poster={preview ? undefined : slide.poster}
          src={slide.url}
          onPlay={(event) => {
            event.currentTarget.dataset.started = 'true'
            setPlaying(true)
            setBlocked(false)
          }}
          onPause={() => setPlaying(false)}
          onRateChange={(event) => setRate(event.currentTarget.playbackRate)}
          onVolumeChange={(event) => {
            const next = event.currentTarget.volume
            setVolume(next)
            queueVolume(next)
          }}
          onError={() => setFailed(true)}
        />
      )}
      {caption && <figcaption>{caption}</figcaption>}
      {!preview && (
        <>
          {blocked && (
            <p className="presenter-playback-blocked" role="status">
              Automatic playback was blocked by the browser. Click Play; audio
              has not been muted.
            </p>
          )}
          <div className="presenter-video-controls" role="toolbar">
            <Button
              size="small"
              onClick={() => {
                if (playing) video.current?.pause()
                else play()
              }}
            >
              {playing ? 'Pause' : 'Play'}
            </Button>
            <Button size="small" tone="ghost" onClick={replay}>
              Replay
            </Button>
            <label>
              Speed
              <select
                aria-label="Playback speed"
                value={rate}
                onPointerDown={() => {
                  pickedByPointer.current = true
                }}
                onKeyDown={() => {
                  pickedByPointer.current = false
                }}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  setRate(next)
                  if (video.current) video.current.playbackRate = next
                  // A mouse pick must not leave clicker keys stuck in the list.
                  if (pickedByPointer.current) event.target.blur()
                }}
              >
                {[...new Set([...PLAYBACK_RATES, rate])]
                  .sort((a, b) => a - b)
                  .map((value) => (
                    <option key={value} value={value}>
                      {value}×
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Volume
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                aria-label="Video volume"
                value={volume}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  setVolume(next)
                  if (video.current) video.current.volume = next
                }}
              />
            </label>
          </div>
        </>
      )}
    </figure>,
  )
}
