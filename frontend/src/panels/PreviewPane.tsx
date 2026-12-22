import { useEffect, useRef, useState } from 'react';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge, EmptyState, IconButton, Spinner } from '../ui';
import { apiClient } from '../api/client';
import type { SlideSummary } from '../api/types';

type PreviewState = 'idle' | 'loading' | 'ready' | 'error' | 'empty';

export function PreviewPane({ slide }: { slide: SlideSummary | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<PreviewState>('idle');
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [pageNumber, setPageNumber] = useState(1);

  useEffect(() => {
    setPageNumber(1);
  }, [slide?.id]);

  useEffect(() => {
    if (!slide || slide.type !== 'text' || apiClient.mode !== 'http') {
      setState(slide ? 'empty' : 'idle');
      return;
    }
    if (slide.status === 'never-built') {
      setState('empty');
      return;
    }
    let cancelled = false;
    setState('loading');
    (async () => {
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
      const url = apiClient.artifactUrl(slide.id, 'slide.pdf');
      const doc = await pdfjsLib.getDocument({ url }).promise;
      if (cancelled) return;
      setPageCount(doc.numPages);
      const page = await doc.getPage(Math.min(pageNumber, doc.numPages));
      if (cancelled) return;
      const viewport = page.getViewport({ scale: 1.4 });
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const context = canvas.getContext('2d');
      if (!context) return;
      await page.render({ canvasContext: context, viewport, canvas }).promise;
      if (!cancelled) setState('ready');
    })().catch(() => {
      if (!cancelled) setState('error');
    });
    return () => { cancelled = true; };
  }, [slide, pageNumber]);

  if (!slide) {
    return <EmptyState title="No output yet" description="Built slides appear here without exposing source in presentation mode." />;
  }

  const stale = slide.status === 'stale';
  const failed = slide.status === 'failed';

  return (
    <div className="preview-pane">
      <div className="pane-label"><span><BookOpen size={14} /> BUILT OUTPUT</span><Badge>Read-only preview</Badge></div>
      {stale && <div className="stale-banner" role="status">Source changed since this slide was last built. Rebuild to refresh the preview.</div>}
      {failed && <div className="stale-banner stale-banner-danger" role="status">The last build failed. See Problems for details.</div>}
      <div className="preview-frame">
        {slide.type === 'video' ? (
          <video
            controls
            poster={apiClient.mode === 'http' ? apiClient.artifactUrl(slide.id, 'poster.png') : undefined}
            src={apiClient.mode === 'http' && slide.status !== 'never-built' ? apiClient.artifactUrl(slide.id, 'scene.low.mp4') : undefined}
            aria-label={`${slide.title} video preview`}
          >
            <track kind="captions" />
          </video>
        ) : state === 'loading' ? (
          <div className="preview-loading"><Spinner label="Rendering preview" /></div>
        ) : state === 'ready' ? (
          <>
            <canvas ref={canvasRef} role="img" aria-label={`${slide.title} page ${pageNumber}`} />
            {pageCount && pageCount > 1 && (
              <div className="preview-page-controls">
                <IconButton label="Previous page" disabled={pageNumber <= 1} onClick={() => setPageNumber((page) => Math.max(1, page - 1))}><ChevronLeft size={14} /></IconButton>
                <span>{pageNumber} / {pageCount}</span>
                <IconButton label="Next page" disabled={pageNumber >= pageCount} onClick={() => setPageNumber((page) => Math.min(pageCount, page + 1))}><ChevronRight size={14} /></IconButton>
              </div>
            )}
          </>
        ) : state === 'error' ? (
          <EmptyState title="Preview unavailable" description="The built output could not be loaded. Try rebuilding this slide." />
        ) : (
          <EmptyState title="No output yet" description="Build this slide to see its rendered output." />
        )}
      </div>
      {slide.type === 'video' && (
        <p className="preview-caption-label">
          {slide.verified === false ? <Badge tone="warning">Preview quality · unverified</Badge> : slide.verified ? <Badge tone="success">Verified</Badge> : null}
        </p>
      )}
    </div>
  );
}
