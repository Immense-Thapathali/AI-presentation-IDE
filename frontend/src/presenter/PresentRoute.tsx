import { useEffect, useMemo, useRef, useState } from 'react';
import { HelpCircle, Maximize2, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { Project, SlideDepth } from '../api/types';
import { apiClient } from '../api/client';
import { usePresenterStore } from '../state/presenter';
import { IconButton } from '../ui';
import { BuiltOutputStage, preloadSlide } from './BuiltOutputStage';
import { PresenterChannel } from './channel';
import { exitFullscreen, formatTimer, requestFullscreen } from './fullscreen';
import { fetchSlideNotes } from './notes';
import { PointerOverlay, type PointerPoint } from './PointerOverlay';
import { ShortcutHelp } from './ShortcutHelp';

const DIGIT_TIMEOUT_MS = 1500;

export function PresentRoute({
  project,
  initialDepths,
  theme,
  onExit,
}: {
  project: Project;
  initialDepths: Set<SlideDepth>;
  theme: 'dark' | 'light';
  onExit: () => void;
}) {
  const start = usePresenterStore((state) => state.start);
  const visibleSlides = usePresenterStore((state) => state.visibleSlides);
  const index = usePresenterStore((state) => state.index);
  const pageBySlide = usePresenterStore((state) => state.pageBySlide);
  const blackout = usePresenterStore((state) => state.blackout);
  const notesVisible = usePresenterStore((state) => state.notesVisible);
  const timerMode = usePresenterStore((state) => state.timerMode);
  const timerSeconds = usePresenterStore((state) => state.timerSeconds);
  const timerRunning = usePresenterStore((state) => state.timerRunning);
  const pointerMode = usePresenterStore((state) => state.pointerMode);
  const helpVisible = usePresenterStore((state) => state.helpVisible);
  const goNext = usePresenterStore((state) => state.goNext);
  const goPrev = usePresenterStore((state) => state.goPrev);
  const goHome = usePresenterStore((state) => state.goHome);
  const goEnd = usePresenterStore((state) => state.goEnd);
  const goTo = usePresenterStore((state) => state.goTo);
  const toggleBlackout = usePresenterStore((state) => state.toggleBlackout);
  const toggleNotes = usePresenterStore((state) => state.toggleNotes);
  const toggleHelp = usePresenterStore((state) => state.toggleHelp);
  const setHelpVisible = usePresenterStore((state) => state.setHelpVisible);
  const toggleTimerMode = usePresenterStore((state) => state.toggleTimerMode);
  const toggleTimerRunning = usePresenterStore((state) => state.toggleTimerRunning);
  const tickTimer = usePresenterStore((state) => state.tickTimer);
  const resetTimer = usePresenterStore((state) => state.resetTimer);
  const setPointerMode = usePresenterStore((state) => state.setPointerMode);
  const reset = usePresenterStore((state) => state.reset);

  const [notes, setNotes] = useState<Record<string, string>>({});
  const [pointerClearKey, setPointerClearKey] = useState(0);
  const digitBuffer = useRef('');
  const digitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<PresenterChannel | null>(null);
  const laserHeld = useRef(false);

  const slide = visibleSlides[index] ?? null;
  const nextSlide = visibleSlides[index + 1] ?? null;
  const page = slide ? (pageBySlide[slide.id] ?? 1) : 1;
  const pageCount = slide?.pageCount ?? 1;
  const slideNotes = slide ? (notes[slide.id] ?? '') : '';

  useEffect(() => {
    start(project.slides, initialDepths);
    return () => reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    channelRef.current = new PresenterChannel();
    const root = rootRef.current;
    if (root) void requestFullscreen(root);
    return () => {
      channelRef.current?.postMessage({ type: 'close' });
      channelRef.current?.close();
      void exitFullscreen();
    };
  }, []);

  useEffect(() => {
    if (!slide) return;
    let cancelled = false;
    void fetchSlideNotes(apiClient, slide).then((text) => {
      if (!cancelled) setNotes((current) => ({ ...current, [slide.id]: text }));
    });
    return () => { cancelled = true; };
  }, [slide]);

  useEffect(() => {
    preloadSlide(nextSlide);
  }, [nextSlide]);

  useEffect(() => {
    channelRef.current?.postMessage({
      type: 'state',
      index,
      total: visibleSlides.length,
      slide,
      nextSlide,
      page,
      notes: slideNotes,
      blackout,
      timerMode,
      timerSeconds,
      timerRunning,
    });
  }, [index, visibleSlides.length, slide, nextSlide, page, slideNotes, blackout, timerMode, timerSeconds, timerRunning]);

  useEffect(() => {
    if (!timerRunning) return undefined;
    const interval = setInterval(tickTimer, 1000);
    return () => clearInterval(interval);
  }, [timerRunning, tickTimer]);

  useEffect(() => {
    if (pointerMode === 'none') {
      channelRef.current?.postMessage({ type: 'pointer', mode: 'none', point: null, clear: true });
    }
  }, [pointerMode]);

  const clearDigitBuffer = () => {
    digitBuffer.current = '';
    if (digitTimer.current) clearTimeout(digitTimer.current);
    digitTimer.current = null;
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === '?' || (event.shiftKey && event.key === '/')) {
        event.preventDefault();
        toggleHelp();
        return;
      }
      if (helpVisible) {
        if (event.key === 'Escape') setHelpVisible(false);
        return;
      }
      if (/^[0-9]$/.test(event.key)) {
        digitBuffer.current += event.key;
        if (digitTimer.current) clearTimeout(digitTimer.current);
        digitTimer.current = setTimeout(clearDigitBuffer, DIGIT_TIMEOUT_MS);
        return;
      }
      if (event.key === 'Enter' && digitBuffer.current) {
        goTo(Number(digitBuffer.current));
        clearDigitBuffer();
        return;
      }
      switch (event.key) {
        case 'ArrowRight': case ' ': case 'PageDown':
          event.preventDefault();
          goNext();
          break;
        case 'ArrowLeft': case 'PageUp':
          event.preventDefault();
          goPrev();
          break;
        case 'Home':
          goHome();
          break;
        case 'End':
          goEnd();
          break;
        case 'b': case 'B':
          toggleBlackout();
          break;
        case 'n': case 'N':
          toggleNotes();
          break;
        case 't': case 'T':
          toggleTimerMode();
          break;
        case 'f': case 'F':
          if (rootRef.current) void requestFullscreen(rootRef.current);
          break;
        case 'p': case 'P':
          setPointerMode(pointerMode === 'pen' ? 'none' : 'pen');
          break;
        case 'l': case 'L':
          if (!laserHeld.current) {
            laserHeld.current = true;
            setPointerMode('laser');
          }
          break;
        case 'c': case 'C':
          channelRef.current?.postMessage({ type: 'pointer', mode: pointerMode, point: null, clear: true });
          setPointerClearKey((value) => value + 1);
          break;
        case 'Escape':
          onExit();
          break;
        default:
          break;
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if ((event.key === 'l' || event.key === 'L') && laserHeld.current) {
        laserHeld.current = false;
        setPointerMode('none');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    goNext, goPrev, goHome, goEnd, goTo, toggleBlackout, toggleNotes, toggleTimerMode, toggleHelp,
    setHelpVisible, helpVisible, pointerMode, setPointerMode, onExit,
  ]);

  useEffect(() => setPointerClearKey((value) => value + 1), [slide?.id]);

  const announcement = useMemo(() => {
    if (!slide) return 'No slide selected';
    const position = `Slide ${index + 1} of ${visibleSlides.length}`;
    return pageCount > 1 ? `${position}: ${slide.title}, step ${page} of ${pageCount}` : `${position}: ${slide.title}`;
  }, [slide, index, visibleSlides.length, page, pageCount]);

  return (
    <div ref={rootRef} className="presenter-root" data-theme={theme}>
      <div className="sr-only" role="status" aria-live="polite">{announcement}</div>
      <PointerOverlay
        mode={pointerMode}
        clearKey={`${slide?.id ?? ''}-${pointerClearKey}`}
        onPoint={(point: PointerPoint | null) => {
          channelRef.current?.postMessage({ type: 'pointer', mode: pointerMode, point, clear: false });
        }}
      />
      <BuiltOutputStage slide={slide} page={page} blackout={blackout} className="presenter-stage-main" />
      {notesVisible && !blackout && (
        <aside className="presenter-notes-overlay" aria-label="Speaker notes">
          <p>{slideNotes || 'No notes for this slide.'}</p>
        </aside>
      )}
      <footer className="presenter-hud">
        <span>{index + 1} / {visibleSlides.length}</span>
        <span className="presenter-hud-title">{slide?.title ?? 'No slide'}</span>
        <span className="presenter-timer">
          {formatTimer(timerSeconds)}
          <IconButton label={timerRunning ? 'Pause timer' : 'Resume timer'} onClick={toggleTimerRunning}>
            {timerRunning ? <Pause size={13} /> : <Play size={13} />}
          </IconButton>
          <IconButton label="Reset timer" onClick={resetTimer}><RotateCcw size={13} /></IconButton>
        </span>
        <IconButton label="Fullscreen" onClick={() => rootRef.current && void requestFullscreen(rootRef.current)}>
          <Maximize2 size={14} />
        </IconButton>
        <IconButton label="Keyboard shortcuts" onClick={toggleHelp}><HelpCircle size={14} /></IconButton>
        <IconButton label="Exit presenter" onClick={onExit}><X size={14} /></IconButton>
      </footer>
      <ShortcutHelp open={helpVisible} onClose={() => setHelpVisible(false)} />
    </div>
  );
}
