import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { acquirePdf } from './pdfCache'
import { clampZoom, ZOOM_STEP } from './zoom'
import './output.css'

export interface PdfViewerProps {
  src: string
  /** 1-based, controlled. */
  page?: number
  defaultPage?: number
  onPageChange?: (page: number) => void
  onLoad?: (info: { numPages: number }) => void
  onError?: (error: Error) => void
  fit?: 'contain' | 'width'
  background?: 'light' | 'transparent'
  controls?: boolean
  ariaLabel?: string
  /** Drawn over the page, filling it. */
  overlay?: ReactNode
  /** Reports a click on the page in PDF points from its top-left corner. */
  onPageClick?: (point: { page: number; x: number; y: number }) => void
  clickHint?: string
  /** Relative to the fitted size; 1 fits the page in the frame. */
  zoom?: number
  /** Enables Ctrl/⌘ + wheel zoom over the page. */
  onZoomChange?: (zoom: number) => void
}

/** Keeps a zoomed page on a dense screen inside browser canvas limits. */
const MAX_CANVAS_PIXELS = 32_000_000

const clamp = (n: number, max: number) => Math.min(Math.max(n, 1), max)

export default function PdfViewer({
  src,
  page,
  defaultPage = 1,
  onPageChange,
  onLoad,
  onError,
  fit = 'contain',
  background = 'light',
  controls = true,
  ariaLabel = 'Slide PDF page',
  overlay,
  onPageClick,
  clickHint,
  zoom = 1,
  onZoomChange,
}: PdfViewerProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  /** The page currently drawn and its size in PDF points. */
  const drawn = useRef({ page: 1, width: 0, height: 0 })
  const [loaded, setLoaded] = useState<{
    src: string
    doc?: PDFDocumentProxy
    error?: Error
  } | null>(null)
  const [renderError, setRenderError] = useState<{
    key: string
    error: Error
  } | null>(null)
  const [inner, setInner] = useState(defaultPage)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const cb = useRef({ onLoad, onError })
  useEffect(() => {
    cb.current = { onLoad, onError }
  })

  const doc = loaded?.src === src ? (loaded.doc ?? null) : null
  const requested = page ?? inner
  const numPages = doc?.numPages ?? 0
  const current = numPages ? clamp(requested, numPages) : requested
  const renderKey = `${src}#${current}`
  const error =
    (loaded?.src === src ? loaded.error : undefined) ??
    (renderError?.key === renderKey ? renderError.error : undefined) ??
    null

  useEffect(() => {
    let live = true
    const lease = acquirePdf(src)
    lease.promise.then(
      (d) => {
        if (!live) return
        setLoaded({ src, doc: d })
        cb.current.onLoad?.({ numPages: d.numPages })
      },
      (e: unknown) => {
        if (!live) return
        const err = e instanceof Error ? e : new Error(String(e))
        setLoaded({ src, error: err })
        cb.current.onError?.(err)
      },
    )
    return () => {
      live = false
      lease.release()
    }
  }, [src])

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect
      setSize({ w: Math.floor(r.width), h: Math.floor(r.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const el = boxRef.current
    if (!el || !onZoomChange) return
    const onWheel = (event: WheelEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || !event.deltaY) return
      event.preventDefault()
      onZoomChange(
        clampZoom(zoom + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)),
      )
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [onZoomChange, zoom])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!doc || !canvas || size.w < 8 || size.h < 8) return
    let live = true
    let task: RenderTask | null = null
    doc.getPage(current).then(
      (pdfPage) => {
        if (!live) {
          pdfPage.cleanup()
          return
        }
        const base = pdfPage.getViewport({ scale: 1 })
        const scale =
          zoom *
          (fit === 'width'
            ? size.w / base.width
            : Math.min(size.w / base.width, size.h / base.height))
        const viewport = pdfPage.getViewport({ scale })
        drawn.current = {
          page: current,
          width: base.width,
          height: base.height,
        }
        const dpr = Math.min(
          window.devicePixelRatio || 1,
          Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)),
        )
        const box = boxRef.current
        const centre = box && {
          x: (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth,
          y: (box.scrollTop + box.clientHeight / 2) / box.scrollHeight,
        }
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`
        if (box && centre) {
          box.scrollLeft = centre.x * box.scrollWidth - box.clientWidth / 2
          box.scrollTop = centre.y * box.scrollHeight - box.clientHeight / 2
        }
        task = pdfPage.render({
          canvas,
          viewport,
          transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
        })
        task.promise.then(
          () => pdfPage.cleanup(),
          (e: unknown) => {
            pdfPage.cleanup()
            const name = (e as { name?: string } | null)?.name
            if (!live || name === 'RenderingCancelledException') return
            const err = new Error(`Failed to render page ${current}`, {
              cause: e,
            })
            setRenderError({ key: renderKey, error: err })
            cb.current.onError?.(err)
          },
        )
      },
      (e: unknown) => {
        if (!live) return
        const err = new Error(`Could not read page ${current}`, { cause: e })
        setRenderError({ key: renderKey, error: err })
        cb.current.onError?.(err)
      },
    )
    return () => {
      live = false
      task?.cancel()
    }
  }, [doc, current, size, fit, zoom, renderKey])

  const go = (next: number) => {
    if (!numPages) return
    const p = clamp(next, numPages)
    if (page === undefined) setInner(p)
    if (p !== current) onPageChange?.(p)
  }

  return (
    <div className="pdf-frame">
      <div
        ref={boxRef}
        className="pdf-box"
        data-fit={fit}
        data-background={background}
        {...(zoom > 1 && {
          'data-zoomed': true,
          role: 'region',
          'aria-label': 'Zoomed slide',
          tabIndex: 0,
        })}
      >
        {error ? (
          <div role="alert" className="pdf-error">
            {error.message}
          </div>
        ) : (
          <div className="pdf-sheet">
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={`${ariaLabel} ${current}${numPages ? ` of ${numPages}` : ''}`}
              className="pdf-page"
              style={{
                visibility: doc ? 'visible' : 'hidden',
                cursor: onPageClick ? 'pointer' : undefined,
              }}
              title={clickHint}
              onClick={
                onPageClick &&
                ((event) => {
                  const { page, width, height } = drawn.current
                  const box = event.currentTarget.getBoundingClientRect()
                  if (!doc || !box.width || !box.height || !width) return
                  onPageClick({
                    page,
                    x: ((event.clientX - box.left) / box.width) * width,
                    y: ((event.clientY - box.top) / box.height) * height,
                  })
                })
              }
            />
            {doc && overlay}
          </div>
        )}
        {!doc && !error ? (
          <span role="status" className="pdf-loading output-skeleton">
            Loading PDF…
          </span>
        ) : null}
      </div>
      {controls && numPages > 1 ? (
        <div className="pdf-nav">
          <button
            type="button"
            onClick={() => go(current - 1)}
            disabled={current <= 1}
            aria-label="Previous page"
            title="Previous page"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <span aria-live="polite">
            Page {current} / {numPages}
          </span>
          <button
            type="button"
            onClick={() => go(current + 1)}
            disabled={current >= numPages}
            aria-label="Next page"
            title="Next page"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  )
}
