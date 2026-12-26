import { useEffect, useRef, useState } from 'react'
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
  const [failed, setFailed] = useState(false)
  const hasOutput =
    slide.type === 'text'
      ? Boolean(slide.pageCount)
      : Boolean(buildId) || slide.status === 'ready'
  const file = slide.type === 'text' ? 'slide.pdf' : 'poster.png'
  const url = hasOutput
    ? withVersion(api.artifactUrl(slide.id, file), buildId)
    : null

  useEffect(() => {
    const node = el.current
    if (!node || !hasOutput) return
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasOutput])

  useEffect(() => {
    const node = canvas.current
    if (!visible || !node || !url || slide.type !== 'text') return
    const lease = acquirePdf(url)
    let active = true
    let cancel: (() => void) | undefined
    void lease.promise
      .then(async (doc) => {
        const page = await doc.getPage(1)
        if (!active) return
        const original = page.getViewport({ scale: 1 })
        const dpr = window.devicePixelRatio || 1
        const fit = Math.min(32 / original.width, 20 / original.height)
        const viewport = page.getViewport({ scale: fit * dpr })
        node.width = Math.round(viewport.width)
        node.height = Math.round(viewport.height)
        node.style.width = `${viewport.width / dpr}px`
        node.style.height = `${viewport.height / dpr}px`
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
  }, [slide.type, url, visible])

  if (!hasOutput || failed) return null

  return (
    <span ref={el} className="source-thumbnail" aria-hidden="true">
      {visible &&
        (slide.type === 'text' ? (
          <canvas ref={canvas} />
        ) : (
          <img src={url ?? undefined} alt="" onError={() => setFailed(true)} />
        ))}
    </span>
  )
}
