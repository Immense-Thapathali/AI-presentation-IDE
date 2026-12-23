import { lazy, Suspense } from 'react'
import type { PdfViewerProps } from './PdfViewer'

const PdfViewer = lazy(() => import('./PdfViewer'))

export function LazyPdfViewer(props: PdfViewerProps) {
  return (
    <Suspense
      fallback={
        <div role="status" style={{ padding: 16, color: 'var(--text-3)' }}>
          Loading viewer…
        </div>
      }
    >
      <PdfViewer {...props} />
    </Suspense>
  )
}
