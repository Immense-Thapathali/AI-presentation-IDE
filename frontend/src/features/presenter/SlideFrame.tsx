import { useState } from 'react'
import { LazyPdfViewer } from '../output'
import { Button } from '../../ui'
import type { Frame } from './model'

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
}: {
  frame: Frame
  preview?: boolean
  onPdfLoad?: (id: string, pages: number) => void
}) {
  const { slide, cursor, caption } = frame
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [videoSource, setVideoSource] = useState(0)
  const [posterFailed, setPosterFailed] = useState(false)
  const retry = () => {
    setAttempt((value) => value + 1)
    setFailed(false)
    setVideoSource(0)
    setPosterFailed(false)
  }
  const fallBackVideo = () => {
    if (slide.type !== 'video') return
    if (videoSource + 1 < slide.urls.length) {
      setVideoSource(videoSource + 1)
    } else {
      setFailed(true)
    }
  }

  if (failed) return <FrameError onRetry={retry} />
  if (slide.type === 'text') {
    return (
      <LazyPdfViewer
        key={attempt}
        src={slide.url}
        page={cursor.page}
        onLoad={({ numPages }) => onPdfLoad?.(slide.id, numPages)}
        onError={() => setFailed(true)}
        fit="contain"
        controls={false}
        ariaLabel={`${slide.title}, page`}
      />
    )
  }
  return (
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
          key={`${attempt}:${videoSource}`}
          aria-label={slide.title}
          controls={!preview}
          muted={preview}
          playsInline
          preload="metadata"
          poster={preview ? undefined : slide.poster}
          src={slide.urls[videoSource]}
          onError={fallBackVideo}
        />
      )}
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  )
}
