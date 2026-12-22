import { create } from 'zustand';
import type { SlideDepth, SlideSummary } from '../api/types';
import { ALL_DEPTHS, filterSlidesByDepth } from '../presenter/depthFilter';
import { clampIndex, endIndex, homeIndex, jumpIndex, nextIndex, prevIndex } from '../presenter/navigation';
import type { PointerMode, TimerMode } from '../presenter/channel';

const COUNTDOWN_DEFAULT_SECONDS = 20 * 60;

type PresenterState = {
  active: boolean;
  slides: SlideSummary[];
  depths: Set<SlideDepth>;
  visibleSlides: SlideSummary[];
  index: number;
  pageBySlide: Record<string, number>;
  blackout: boolean;
  notesVisible: boolean;
  timerMode: TimerMode;
  timerSeconds: number;
  timerRunning: boolean;
  pointerMode: PointerMode;
  helpVisible: boolean;

  start: (slides: SlideSummary[], depths?: Set<SlideDepth>) => void;
  setDepths: (depths: Set<SlideDepth>) => void;
  goNext: () => void;
  goPrev: () => void;
  goHome: () => void;
  goEnd: () => void;
  goTo: (slideNumber: number) => void;
  setPage: (page: number) => void;
  toggleBlackout: () => void;
  toggleNotes: () => void;
  toggleHelp: () => void;
  setHelpVisible: (visible: boolean) => void;
  toggleTimerMode: () => void;
  toggleTimerRunning: () => void;
  tickTimer: () => void;
  resetTimer: () => void;
  setPointerMode: (mode: PointerMode) => void;
  reset: () => void;
};

const initial = {
  active: false,
  slides: [] as SlideSummary[],
  depths: new Set<SlideDepth>(ALL_DEPTHS),
  visibleSlides: [] as SlideSummary[],
  index: 0,
  pageBySlide: {} as Record<string, number>,
  blackout: false,
  notesVisible: false,
  timerMode: 'elapsed' as TimerMode,
  timerSeconds: 0,
  timerRunning: true,
  pointerMode: 'none' as PointerMode,
  helpVisible: false,
};

export const usePresenterStore = create<PresenterState>()((set) => ({
  ...initial,

  start: (slides, depths = new Set(ALL_DEPTHS)) => set({
    ...initial,
    active: true,
    slides,
    depths,
    visibleSlides: filterSlidesByDepth(slides, depths),
  }),

  setDepths: (depths) => set((state) => {
    const currentSlideId = state.visibleSlides[state.index]?.id;
    const visibleSlides = filterSlidesByDepth(state.slides, depths);
    const foundIndex = currentSlideId ? visibleSlides.findIndex((slide) => slide.id === currentSlideId) : -1;
    return { depths, visibleSlides, index: clampIndex(foundIndex === -1 ? 0 : foundIndex, visibleSlides.length) };
  }),

  goNext: () => set((state) => {
    const slide = state.visibleSlides[state.index];
    const page = state.pageBySlide[slide?.id ?? ''] ?? 1;
    const pageCount = slide?.pageCount ?? 1;
    if (slide && page < pageCount) {
      return { pageBySlide: { ...state.pageBySlide, [slide.id]: page + 1 } };
    }
    return { index: nextIndex(state.index, state.visibleSlides.length) };
  }),

  goPrev: () => set((state) => {
    const slide = state.visibleSlides[state.index];
    const page = state.pageBySlide[slide?.id ?? ''] ?? 1;
    if (slide && page > 1) {
      return { pageBySlide: { ...state.pageBySlide, [slide.id]: page - 1 } };
    }
    return { index: prevIndex(state.index, state.visibleSlides.length) };
  }),

  goHome: () => set({ index: homeIndex() }),
  goEnd: () => set((state) => ({ index: endIndex(state.visibleSlides.length) })),
  goTo: (slideNumber) => set((state) => ({ index: jumpIndex(slideNumber, state.visibleSlides.length) })),

  setPage: (page) => set((state) => {
    const slide = state.visibleSlides[state.index];
    if (!slide) return {};
    const pageCount = slide.pageCount ?? 1;
    return { pageBySlide: { ...state.pageBySlide, [slide.id]: clampIndex(page - 1, pageCount) + 1 } };
  }),

  toggleBlackout: () => set((state) => ({ blackout: !state.blackout })),
  toggleNotes: () => set((state) => ({ notesVisible: !state.notesVisible })),
  toggleHelp: () => set((state) => ({ helpVisible: !state.helpVisible })),
  setHelpVisible: (helpVisible) => set({ helpVisible }),

  toggleTimerMode: () => set((state) => ({
    timerMode: state.timerMode === 'elapsed' ? 'countdown' : 'elapsed',
    timerSeconds: state.timerMode === 'elapsed' ? COUNTDOWN_DEFAULT_SECONDS : 0,
  })),
  toggleTimerRunning: () => set((state) => ({ timerRunning: !state.timerRunning })),
  tickTimer: () => set((state) => {
    if (!state.timerRunning) return {};
    if (state.timerMode === 'elapsed') return { timerSeconds: state.timerSeconds + 1 };
    return { timerSeconds: Math.max(0, state.timerSeconds - 1) };
  }),
  resetTimer: () => set((state) => ({ timerSeconds: state.timerMode === 'countdown' ? COUNTDOWN_DEFAULT_SECONDS : 0 })),

  setPointerMode: (pointerMode) => set({ pointerMode }),

  reset: () => set({ ...initial, depths: new Set(ALL_DEPTHS) }),
}));

export { COUNTDOWN_DEFAULT_SECONDS };
