import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { EmptyState } from '../ui';
import { BuiltOutputStage } from './BuiltOutputStage';
import { PresenterChannel, type PresenterMessage, type PresenterStateMessage } from './channel';
import { formatTimer } from './fullscreen';
import { PointerOverlay } from './PointerOverlay';

/**
 * The secondary `/presenter-view` window: shows the current slide, the next
 * slide, speaker notes and the timer. It never drives navigation itself, it
 * only mirrors state broadcast by the main `/present` window.
 */
export function PresenterViewRoute({ theme }: { theme: 'dark' | 'light' }) {
  const [state, setState] = useState<PresenterStateMessage | null>(null);
  const [pointerPoint, setPointerPoint] = useState<{ x: number; y: number } | null>(null);
  const [pointerClearKey, setPointerClearKey] = useState(0);

  useEffect(() => {
    const channel = new PresenterChannel();
    const unsubscribe = channel.onMessage((message: PresenterMessage) => {
      if (message.type === 'state') setState(message);
      else if (message.type === 'pointer') {
        if (message.clear) setPointerClearKey((value) => value + 1);
        setPointerPoint(message.point);
      } else if (message.type === 'close') {
        setState(null);
      }
    });
    return () => {
      unsubscribe();
      channel.close();
    };
  }, []);

  useEffect(() => setPointerClearKey((value) => value + 1), [state?.slide?.id]);

  if (!state) {
    return (
      <main className="presenter-view-root" data-theme={theme}>
        <EmptyState title="Waiting for the presenter" description="This window follows along once presenting starts." />
      </main>
    );
  }

  return (
    <main className="presenter-view-root" data-theme={theme}>
      <header className="presenter-view-header">
        <span>{state.index + 1} / {state.total}</span>
        <span className="presenter-timer-large">{formatTimer(state.timerSeconds)}{!state.timerRunning && ' (paused)'}</span>
      </header>
      <div className="presenter-view-stages">
        <section className="presenter-view-current" aria-label="Current slide">
          <h2>Now</h2>
          <div className="presenter-view-stage-frame">
            <PointerOverlay mode="laser" clearKey={`${state.slide?.id ?? ''}-${pointerClearKey}`} remotePoint={pointerPoint} />
            <BuiltOutputStage slide={state.slide} page={state.page} blackout={state.blackout} />
          </div>
          <p className="presenter-view-title">{state.slide?.title ?? 'No slide'}</p>
        </section>
        <section className="presenter-view-next" aria-label="Next slide">
          <h2>Next</h2>
          <div className="presenter-view-stage-frame presenter-view-stage-frame-small">
            {state.nextSlide ? (
              <BuiltOutputStage slide={state.nextSlide} page={1} blackout={false} />
            ) : (
              <EmptyState title="End of deck" description="This is the final slide." />
            )}
          </div>
          <p className="presenter-view-title">{state.nextSlide?.title ?? '—'}</p>
        </section>
      </div>
      <section className="presenter-view-notes" aria-label="Speaker notes">
        <h2><BookOpen size={14} /> Notes</h2>
        <p>{state.notes || 'No notes for this slide.'}</p>
      </section>
    </main>
  );
}
