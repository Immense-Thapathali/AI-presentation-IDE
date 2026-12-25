import { useEffect, useRef, useState } from 'react';
import type { PDFPageProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

function isRenderingCancelled(error: unknown): boolean {
  return error instanceof Error && error.name === 'RenderingCancelledException';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The built slide could not be rendered.';
}

export function PdfSlide({
  src,
  pageNumber,
  title,
  className,
}: {
  src: string;
  pageNumber: number;
  title: string;
  className: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let renderRevision = 0;
    let page: PDFPageProxy | null = null;
    let renderTask: RenderTask | null = null;
    let destroyLoadingTask: (() => Promise<void>) | null = null;

    const reportError = (reason: unknown) => {
      if (disposed || isRenderingCancelled(reason)) return;
      setLoading(false);
      setError(errorMessage(reason));
    };

    const renderPage = async () => {
      if (disposed) return;
      const container = containerRef.current;
      const canvas = canvasRef.current;
      const bounds = container?.getBoundingClientRect();
      if (!page || !canvas || !bounds || bounds.width <= 0 || bounds.height <= 0) return;

      const revision = ++renderRevision;
      renderTask?.cancel();
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(bounds.width / baseViewport.width, bounds.height / baseViewport.height);
        const viewport = page.getViewport({ scale });
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('This browser cannot render the built slide.');

        canvas.width = Math.ceil(viewport.width * pixelRatio);
        canvas.height = Math.ceil(viewport.height * pixelRatio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        renderTask = page.render({
          canvas,
          canvasContext: context,
          viewport,
          ...(pixelRatio > 1 ? { transform: [pixelRatio, 0, 0, pixelRatio, 0, 0] } : {}),
        });
        await renderTask.promise;
        if (!disposed && revision === renderRevision) {
          setLoading(false);
          setError(null);
        }
      } catch (reason) {
        if (!disposed && revision === renderRevision) reportError(reason);
      }
    };

    const onResize = () => {
      void renderPage();
    };
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(onResize);
    if (resizeObserver && containerRef.current) resizeObserver.observe(containerRef.current);
    else window.addEventListener('resize', onResize);

    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        if (disposed) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        const loadingTask = pdfjs.getDocument({ url: src });
        destroyLoadingTask = () => loadingTask.destroy();
        const loadedDocument = await loadingTask.promise;
        if (disposed) return;
        if (pageNumber > loadedDocument.numPages) {
          throw new Error(`The built slide has only ${loadedDocument.numPages} page(s).`);
        }
        page = await loadedDocument.getPage(pageNumber);
        await renderPage();
      } catch (reason) {
        reportError(reason);
      }
    })();

    return () => {
      disposed = true;
      renderRevision += 1;
      resizeObserver?.disconnect();
      if (!resizeObserver) window.removeEventListener('resize', onResize);
      renderTask?.cancel();
      void destroyLoadingTask?.().catch((reason: unknown) => {
        if (!isRenderingCancelled(reason)) console.error('Could not release the PDF rendering task.', reason);
      });
    };
  }, [pageNumber, src]);

  return (
    <div
      ref={containerRef}
      className={`pdf-slide-viewer ${className}`}
      aria-label={title}
      aria-busy={loading && error === null}
    >
      <canvas ref={canvasRef} className="pdf-slide-canvas" role="img" aria-label={title} />
      {loading && !error && <span className="pdf-slide-message" role="status">Rendering slide…</span>}
      {error && <span className="pdf-slide-message" role="alert">Slide rendering failed: {error}</span>}
    </div>
  );
}
