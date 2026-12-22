import { useEffect, useRef } from 'react';
import type { PointerMode } from './channel';

export type PointerPoint = { x: number; y: number };

/**
 * Canvas overlay for the pen (persistent strokes) and laser (fading dot)
 * pointer tools. Strokes are stored only in this component's own canvas
 * buffer (never the React/zustand state) and are cleared whenever the slide
 * changes or the mode switches away. `onPoint` reports normalized (0..1)
 * coordinates so the audience window can redraw the same pointer position
 * regardless of its own viewport size.
 */
export function PointerOverlay({
  mode,
  clearKey,
  onPoint,
  remotePoint,
}: {
  mode: PointerMode;
  clearKey: string;
  onPoint?: (point: PointerPoint | null) => void;
  remotePoint?: PointerPoint | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const lastPoint = useRef<PointerPoint | null>(null);

  const context = () => canvasRef.current?.getContext('2d') ?? null;

  const resize = () => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    canvas.width = parent.clientWidth;
    canvas.height = parent.clientHeight;
  };

  useEffect(() => {
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    const ctx = context();
    const canvas = canvasRef.current;
    if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
    lastPoint.current = null;
  }, [clearKey, mode]);

  useEffect(() => {
    if (mode !== 'laser') return;
    const ctx = context();
    const canvas = canvasRef.current;
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!remotePoint) return;
    ctx.beginPath();
    ctx.fillStyle = '#ef4444';
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 16;
    ctx.arc(remotePoint.x * canvas.width, remotePoint.y * canvas.height, 7, 0, Math.PI * 2);
    ctx.fill();
  }, [mode, remotePoint]);

  if (mode === 'none') return null;

  const toNormalized = (event: React.PointerEvent<HTMLCanvasElement>): PointerPoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const point = toNormalized(event);
    if (!point) return;
    if (mode === 'pen') {
      drawing.current = true;
      lastPoint.current = point;
    }
    onPoint?.(point);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const point = toNormalized(event);
    if (!point) return;
    if (mode === 'pen' && drawing.current) {
      const ctx = context();
      const canvas = canvasRef.current;
      if (ctx && canvas && lastPoint.current) {
        ctx.strokeStyle = '#bbef68';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(lastPoint.current.x * canvas.width, lastPoint.current.y * canvas.height);
        ctx.lineTo(point.x * canvas.width, point.y * canvas.height);
        ctx.stroke();
      }
      lastPoint.current = point;
    }
    onPoint?.(point);
  };

  const handlePointerUp = () => {
    drawing.current = false;
    lastPoint.current = null;
    onPoint?.(null);
  };

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-overlay pointer-overlay-${mode}`}
      aria-hidden="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    />
  );
}
