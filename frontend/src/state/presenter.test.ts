import { beforeEach, describe, expect, it } from 'vitest';
import { demoProject } from '../api/mock-data';
import { usePresenterStore } from './presenter';

describe('presenter store', () => {
  beforeEach(() => {
    usePresenterStore.getState().reset();
  });

  it('starts a session with every slide visible by default', () => {
    usePresenterStore.getState().start(demoProject.slides);
    const state = usePresenterStore.getState();
    expect(state.active).toBe(true);
    expect(state.visibleSlides).toHaveLength(demoProject.slides.length);
    expect(state.index).toBe(0);
  });

  it('advances overlay steps before moving to the next slide', () => {
    const slides = demoProject.slides.map((slide, i) => (i === 0 ? { ...slide, pageCount: 3 } : slide));
    usePresenterStore.getState().start(slides);
    const { goNext } = usePresenterStore.getState();
    goNext();
    expect(usePresenterStore.getState().pageBySlide['001-title']).toBe(2);
    goNext();
    expect(usePresenterStore.getState().pageBySlide['001-title']).toBe(3);
    goNext();
    expect(usePresenterStore.getState().index).toBe(1);
  });

  it('retreats overlay steps before moving to the previous slide', () => {
    const slides = demoProject.slides.map((slide, i) => (i === 0 ? { ...slide, pageCount: 2 } : slide));
    usePresenterStore.getState().start(slides);
    usePresenterStore.getState().goNext();
    usePresenterStore.getState().goNext();
    expect(usePresenterStore.getState().index).toBe(1);
    usePresenterStore.getState().goPrev();
    expect(usePresenterStore.getState().index).toBe(0);
    expect(usePresenterStore.getState().pageBySlide['001-title']).toBe(2);
    usePresenterStore.getState().goPrev();
    expect(usePresenterStore.getState().pageBySlide['001-title']).toBe(1);
  });

  it('filters visible slides by depth and keeps the current slide in view', () => {
    usePresenterStore.getState().start(demoProject.slides);
    usePresenterStore.getState().goTo(4); // 004-coil-demo (deep-dive)
    usePresenterStore.getState().setDepths(new Set(['deep-dive']));
    const state = usePresenterStore.getState();
    expect(state.visibleSlides.every((slide) => slide.depth === 'deep-dive')).toBe(true);
    expect(state.visibleSlides[state.index]?.id).toBe('004-coil-demo');
  });

  it('toggles blackout and notes independently', () => {
    usePresenterStore.getState().start(demoProject.slides);
    usePresenterStore.getState().toggleBlackout();
    expect(usePresenterStore.getState().blackout).toBe(true);
    usePresenterStore.getState().toggleNotes();
    expect(usePresenterStore.getState().notesVisible).toBe(true);
    expect(usePresenterStore.getState().blackout).toBe(true);
  });

  it('switches timer mode between elapsed and countdown and ticks correctly', () => {
    usePresenterStore.getState().start(demoProject.slides);
    expect(usePresenterStore.getState().timerMode).toBe('elapsed');
    usePresenterStore.getState().tickTimer();
    expect(usePresenterStore.getState().timerSeconds).toBe(1);
    usePresenterStore.getState().toggleTimerMode();
    expect(usePresenterStore.getState().timerMode).toBe('countdown');
    const countdownStart = usePresenterStore.getState().timerSeconds;
    usePresenterStore.getState().tickTimer();
    expect(usePresenterStore.getState().timerSeconds).toBe(countdownStart - 1);
  });

  it('does not tick the timer while paused', () => {
    usePresenterStore.getState().start(demoProject.slides);
    usePresenterStore.getState().toggleTimerRunning();
    usePresenterStore.getState().tickTimer();
    expect(usePresenterStore.getState().timerSeconds).toBe(0);
  });

  it('jumps directly to a slide number and resets on Home/End', () => {
    usePresenterStore.getState().start(demoProject.slides);
    usePresenterStore.getState().goTo(3);
    expect(usePresenterStore.getState().index).toBe(2);
    usePresenterStore.getState().goEnd();
    expect(usePresenterStore.getState().index).toBe(demoProject.slides.length - 1);
    usePresenterStore.getState().goHome();
    expect(usePresenterStore.getState().index).toBe(0);
  });
});
