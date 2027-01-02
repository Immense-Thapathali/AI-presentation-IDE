import { useEffect, useRef, useState } from 'react'
import { Film, Play } from 'lucide-react'
import { api, type SlideSummary } from '../../api'
import { acquirePdf } from '../output/pdfCache'
import { resolveBuildOutput, withVersion } from '../output/artifacts'

export function SlideThumbnail({
  slide,
  lastJobId,
}: {
  slide: SlideSummary
  /** Last finished job that may have built this slide. */
  lastJobId?: string
}) {
  const el = useRef<HTMLSpanElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [width, setWidth] = useState(0)
  const [drawn, setDrawn] = useState(false)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  // Only build metadata tells which output is on disk: status events carry no
  // page count, and jobs are forgotten when the backend restarts.
  const [version, setVersion] = useState<string | null>(null)
  const { id, type, status } = slide
  const isBuilt = type !== 'interactive' && slide.videoSource !== 'imported'
  const url =
    type === 'interactive'
      ? api.interactiveFallbackUrl(id)
      : !isBuilt
        ? api.importedVideoPosterUrl(id)
        : version && status !== 'never-built'
          ? withVersion(
              api.artifactUrl(id, type === 'text' ? 'slide.pdf' : 'poster.png'),
              version,
            )
          : null

  const showOutput = url !== null && failedUrl !== url
  const loading = visible && showOutput && type === 'text' && !drawn

  useEffect(() => {
    if (
      !visible ||
      !isBuilt ||
      status === 'never-built' ||
      status === 'building'
    )
      return
    let current = true
    api.buildMetadata(id).then(
      (metadata) => {
        if (current)
          setVersion(resolveBuildOutput(type, metadata)?.version ?? null)
      },
      () => {}, // Keep the last thumbnail when the check fails.
    )
    return () => {
      current = false
    }
  }, [id, isBuilt, lastJobId, status, type, visible])

  useEffect(() => {
    const node = el.current
    if (!node) return
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1]
      setVisible(entry.isIntersecting)
      if (!entry.isIntersecting) setDrawn(false)
    })
    observer.observe(node)
    // Rounded up to 16px steps so dragging the splitter doesn't re-render constantly.
    const resize = new ResizeObserver(([entry]) => {
      setWidth(Math.ceil(entry.contentRect.width / 16) * 16)
    })
    resize.observe(node)
    return () => {
      observer.disconnect()
      resize.disconnect()
    }
  }, [])

  useEffect(() => {
    const node = canvas.current
    if (!visible || !width || !node || !url || type !== 'text') return
    const lease = acquirePdf(url)
    let active = true
    let cancel: (() => void) | undefined
    void lease.promise
      .then(async (doc) => {
        const page = await doc.getPage(1)
        if (!active) return
        const original = page.getViewport({ scale: 1 })
        const dpr = window.devicePixelRatio || 1
        const fit = Math.min(
          width / original.width,
          (width * 9) / 16 / original.height,
        )
        const viewport = page.getViewport({ scale: fit * dpr })
        node.width = Math.round(viewport.width)
        node.height = Math.round(viewport.height)
        const task = page.render({ canvas: node, viewport })
        cancel = () => task.cancel()
        await task.promise
        if (active) setDrawn(true)
        page.cleanup()
      })
      .catch(() => {
        if (active) setFailedUrl(url)
      })
    return () => {
      active = false
      cancel?.()
      lease.release()
    }
  }, [type, url, visible, width])

  return (
    <span
      ref={el}
      className="source-thumbnail"
      data-empty={!showOutput}
      data-loading={loading || undefined}
      aria-hidden="true"
    >
      {(!showOutput || loading) && (
        <span className="source-thumbnail-title">
          {slide.type === 'video' && <Film size={14} strokeWidth={1.5} />}
          {slide.title}
        </span>
      )}
      {showOutput &&
        visible &&
        (slide.type === 'text' ? (
          <canvas ref={canvas} />
        ) : (
          <>
            <img
              src={url ?? undefined}
              alt=""
              onError={() => setFailedUrl(url)}
            />
            {slide.type === 'video' && (
              <span className="source-play">
                <Play size={10} fill="currentColor" />
              </span>
            )}
          </>
        ))}
    </span>
  )
}
