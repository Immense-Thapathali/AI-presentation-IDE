import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { acquirePdf } from './pdfCache'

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
}

const clamp = (n: number, max: number) => Math.min(Math.max(n, 1), max)

const frame: CSSProperties = {
  position: 'relative',
  width: '100%',
  height: '100%',
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
}
const navBar: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--space-2)',
  padding: 'var(--space-2)',
  color: 'var(--text-2)',
  fontSize: 12,
}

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
}: PdfViewerProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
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
          fit === 'width'
            ? size.w / base.width
            : Math.min(size.w / base.width, size.h / base.height)
        const viewport = pdfPage.getViewport({ scale })
        const dpr = window.devicePixelRatio || 1
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`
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
  }, [doc, current, size, fit, renderKey])

  const go = (next: number) => {
    if (!numPages) return
    const p = clamp(next, numPages)
    if (page === undefined) setInner(p)
    if (p !== current) onPageChange?.(p)
  }

  return (
    <div style={frame}>
      <div
        ref={boxRef}
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: fit === 'width' ? 'flex-start' : 'center',
          justifyContent: 'center',
          overflow: fit === 'width' ? 'auto' : 'hidden',
          background:
            background === 'light' ? 'var(--bg-sunken)' : 'transparent',
        }}
      >
        {error ? (
          <div role="alert" style={{ color: 'var(--error)', padding: 16 }}>
            {error.message}
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={`${ariaLabel} ${current}${numPages ? ` of ${numPages}` : ''}`}
            style={{
              background: '#fff',
              boxShadow: '0 0 0 1px var(--border-hairline)',
              visibility: doc ? 'visible' : 'hidden',
            }}
          />
        )}
        {!doc && !error ? (
          <span
            role="status"
            style={{ position: 'absolute', color: 'var(--text-3)' }}
          >
            Loading PDF…
          </span>
        ) : null}
      </div>
      {controls && numPages > 0 ? (
        <div style={navBar}>
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={() => go(current - 1)}
            disabled={current <= 1}
            aria-label="Previous page"
          >
            ‹ Prev
          </button>
          <span aria-live="polite">
            Page {current} / {numPages}
          </span>
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={() => go(current + 1)}
            disabled={current >= numPages}
            aria-label="Next page"
          >
            Next ›
          </button>
        </div>
      ) : null}
    </div>
  )
}
