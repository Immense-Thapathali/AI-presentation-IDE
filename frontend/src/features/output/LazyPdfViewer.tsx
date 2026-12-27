import { lazy, Suspense } from 'react'
import type { PdfViewerProps } from './PdfViewer'

const PdfViewer = lazy(() => import('./PdfViewer'))

export function LazyPdfViewer(props: PdfViewerProps) {
  return (
    <Suspense
      fallback={
        <div role="status" className="pdf-loading output-skeleton">
          Loading viewer…
        </div>
      }
    >
      <PdfViewer {...props} />
    </Suspense>
  )
}
