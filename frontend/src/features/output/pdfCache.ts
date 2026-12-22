import type * as Pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist'

type PdfjsModule = typeof Pdfjs

let pdfjsPromise: Promise<PdfjsModule> | null = null

export function loadPdfjs(): Promise<PdfjsModule> {
  pdfjsPromise ??= import('pdfjs-dist')
    .then(async (mod) => {
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      mod.GlobalWorkerOptions.workerSrc = worker.default
      return mod
    })
    .catch((cause: unknown) => {
      pdfjsPromise = null
      throw new Error('Failed to load the PDF engine', { cause })
    })
  return pdfjsPromise
}

interface Entry {
  promise: Promise<PDFDocumentProxy>
  task: { current: PDFDocumentLoadingTask | null }
  refs: number
  lastUsed: number
}

const MAX_IDLE = 4
const entries = new Map<string, Entry>()

function evict() {
  const idle = [...entries.entries()]
    .filter(([, e]) => e.refs === 0)
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed)
  while (idle.length > MAX_IDLE) {
    const [key, entry] = idle.shift()!
    entries.delete(key)
    void entry.task.current?.destroy()
  }
}

function open(src: string): Entry {
  let entry = entries.get(src)
  if (!entry) {
    const task: Entry['task'] = { current: null }
    const promise = loadPdfjs().then(async (pdfjs) => {
      try {
        task.current = pdfjs.getDocument({ url: src })
        return await task.current.promise
      } catch (cause) {
        throw new Error(`Could not load PDF "${src}"`, { cause })
      }
    })
    entry = { promise, task, refs: 0, lastUsed: Date.now() }
    entries.set(src, entry)
    promise.catch(() => {
      if (entries.get(src)?.promise === promise) entries.delete(src)
    })
  }
  entry.lastUsed = Date.now()
  return entry
}

export interface PdfLease {
  promise: Promise<PDFDocumentProxy>
  release: () => void
}

/** Ref-counted access to a shared document. Always call release(). */
export function acquirePdf(src: string): PdfLease {
  const entry = open(src)
  entry.refs += 1
  let released = false
  return {
    promise: entry.promise,
    release() {
      if (released) return
      released = true
      entry.refs -= 1
      entry.lastUsed = Date.now()
      evict()
    },
  }
}

export async function preloadPdf(src: string): Promise<void> {
  const lease = acquirePdf(src)
  try {
    await lease.promise
  } finally {
    lease.release()
  }
}

export async function warmPdfPage(src: string, page: number): Promise<void> {
  const lease = acquirePdf(src)
  try {
    const doc = await lease.promise
    if (!Number.isInteger(page) || page < 1 || page > doc.numPages) {
      throw new RangeError(
        `Page ${page} is outside 1-${doc.numPages} for "${src}"`,
      )
    }
    const p = await doc.getPage(page)
    p.cleanup()
  } finally {
    lease.release()
  }
}

/** Warms a video's metadata; returns a cleanup that releases the element. */
export function preloadVideo(url: string): () => void {
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.src = url
  video.load()
  return () => {
    video.removeAttribute('src')
    video.load()
  }
}
