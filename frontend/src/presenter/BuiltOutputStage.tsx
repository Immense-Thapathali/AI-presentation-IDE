import { useEffect, useRef, useState } from 'react';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { EmptyState, Spinner } from '../ui';
import { apiClient } from '../api/client';
import type { SlideSummary } from '../api/types';

type Stage = 'idle' | 'loading' | 'ready' | 'error' | 'empty';

const pdfDocCache = new Map<string, Promise<PDFDocumentProxy>>();

async function loadPdfDocument(slideId: string): Promise<PDFDocumentProxy | null> {
  if (apiClient.mode !== 'http') return null;
  let cached = pdfDocCache.get(slideId);
  if (!cached) {
    cached = (async () => {
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
      const url = apiClient.artifactUrl(slideId, 'slide.pdf');
      return pdfjsLib.getDocument({ url }).promise;
    })();
    pdfDocCache.set(slideId, cached);
  }
  try {
    return await cached;
  } catch (error) {
    pdfDocCache.delete(slideId);
    throw error;
  }
}

/** Warms the PDF cache for a slide (e.g. the upcoming one) without rendering it. */
export function preloadSlide(slide: SlideSummary | null | undefined): void {
  if (!slide || slide.type !== 'text' || slide.status === 'never-built') return;
  void loadPdfDocument(slide.id).catch(() => {});
}

function VideoStage({ slide }: { slide: SlideSummary }) {
  const [quality, setQuality] = useState<'high' | 'low'>('high');
  useEffect(() => setQuality('high'), [slide.id]);
  const hasBuiltOutput = apiClient.mode === 'http' && slide.status !== 'never-built';
  return (
    <video
      key={`${slide.id}-${quality}`}
      controls
      poster={apiClient.mode === 'http' ? apiClient.artifactUrl(slide.id, 'poster.png') : undefined}
      src={hasBuiltOutput ? apiClient.artifactUrl(slide.id, `scene.${quality}.mp4`) : undefined}
      aria-label={`${slide.title} video`}
      onError={() => { if (quality === 'high') setQuality('low'); }}
    >
      <track kind="captions" />
    </video>
  );
}

/**
 * Renders the built-only output for the current presenter slide: the PDF page
 * for the active overlay step for text slides, or the built video for video
 * slides. Never renders source code, matching the "built outputs only" rule.
 */
export function BuiltOutputStage({
  slide,
  page,
  blackout,
  className = '',
}: {
  slide: SlideSummary | null;
  page: number;
  blackout: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage>('idle');

  useEffect(() => {
    if (blackout || !slide || slide.type !== 'text') {
      setStage('idle');
      return undefined;
    }
    if (apiClient.mode !== 'http' || slide.status === 'never-built') {
      setStage('empty');
      return undefined;
    }
    let cancelled = false;
    setStage('loading');
    (async () => {
      const doc = await loadPdfDocument(slide.id);
      if (!doc || cancelled) return;
      const pageProxy = await doc.getPage(Math.min(Math.max(page, 1), doc.numPages));
      if (cancelled) return;
      const viewport = pageProxy.getViewport({ scale: 2 });
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const context = canvas.getContext('2d');
      if (!context) return;
      await pageProxy.render({ canvasContext: context, viewport, canvas }).promise;
      if (!cancelled) setStage('ready');
    })().catch(() => {
      if (!cancelled) setStage('error');
    });
    return () => { cancelled = true; };
  }, [slide, page, blackout]);

  if (blackout) {
    return <div className={`presenter-stage presenter-blackout ${className}`} role="img" aria-label="Blackout" />;
  }
  if (!slide) {
    return <div className={`presenter-stage ${className}`}><EmptyState title="No slide selected" description="Choose a slide to present." /></div>;
  }
  if (slide.type === 'video') {
    return <div className={`presenter-stage ${className}`}><VideoStage slide={slide} /></div>;
  }

  return (
    <div className={`presenter-stage ${className}`}>
      {stage === 'loading' ? (
        <Spinner label="Rendering slide" />
      ) : stage === 'ready' ? (
        <canvas ref={canvasRef} role="img" aria-label={`${slide.title}, page ${page}`} />
      ) : stage === 'error' ? (
        <EmptyState title="Could not load this slide" description="Rebuild it and try again." />
      ) : (
        <EmptyState title="Not built yet" description="Build this slide to present it." />
      )}
    </div>
  );
}
