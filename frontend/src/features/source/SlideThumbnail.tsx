import { useEffect, useRef, useState } from 'react'
import { FileText, Film, Play } from 'lucide-react'
import { api, type SlideSummary } from '../../api'
import { acquirePdf } from '../output/pdfCache'
import { withVersion } from '../output/artifacts'

export function SlideThumbnail({
  slide,
  buildId,
}: {
  slide: SlideSummary
  buildId?: string
}) {
  const el = useRef<HTMLSpanElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [width, setWidth] = useState(0)
  const [failed, setFailed] = useState(false)
  const hasOutput =
    slide.type === 'text'
      ? Boolean(slide.pageCount)
      : slide.type === 'interactive'
        ? true
        : slide.videoSource === 'imported' ||
          Boolean(buildId) ||
          slide.status === 'ready'
  const file =
    slide.type === 'text'
      ? 'slide.pdf'
      : slide.type === 'interactive'
        ? 'fallback.png'
        : 'poster.png'
  const url =
    slide.type === 'interactive'
      ? api.interactiveFallbackUrl(slide.id)
      : slide.videoSource === 'imported'
        ? api.importedVideoPosterUrl(slide.id)
        : hasOutput
          ? withVersion(api.artifactUrl(slide.id, file), buildId)
          : null

  const showOutput = hasOutput && !failed

  useEffect(() => {
    const node = el.current
    if (!node || !hasOutput) return
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting)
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
  }, [hasOutput])

  useEffect(() => {
    const node = canvas.current
    if (!visible || !width || !node || !url || slide.type !== 'text') return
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
        page.cleanup()
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      cancel?.()
      lease.release()
    }
  }, [slide.type, url, visible, width])

  const Placeholder = slide.type === 'video' ? Film : FileText

  return (
    <span
      ref={el}
      className="source-thumbnail"
      data-empty={!showOutput}
      aria-hidden="true"
    >
      {!showOutput ? (
        <Placeholder size={20} strokeWidth={1.4} />
      ) : (
        visible &&
        (slide.type === 'text' ? (
          <canvas ref={canvas} />
        ) : (
          <>
            <img
              src={url ?? undefined}
              alt=""
              onError={() => setFailed(true)}
            />
            {slide.type === 'video' && (
              <span className="source-play">
                <Play size={10} fill="currentColor" />
              </span>
            )}
          </>
        ))
      )}
    </span>
  )
}
