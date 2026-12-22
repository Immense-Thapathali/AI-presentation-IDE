import { describe, expect, it } from 'vitest';
import { clampIndex, endIndex, homeIndex, jumpIndex, nextIndex, prevIndex } from './navigation';

describe('presenter navigation', () => {
  it('clamps indices within bounds', () => {
    expect(clampIndex(-3, 5)).toBe(0);
    expect(clampIndex(10, 5)).toBe(4);
    expect(clampIndex(2, 5)).toBe(2);
    expect(clampIndex(0, 0)).toBe(0);
  });

  it('advances and retreats without overflowing', () => {
    expect(nextIndex(2, 5)).toBe(3);
    expect(nextIndex(4, 5)).toBe(4);
    expect(prevIndex(2, 5)).toBe(1);
    expect(prevIndex(0, 5)).toBe(0);
  });

  it('jumps to the first and last slide', () => {
    expect(homeIndex()).toBe(0);
    expect(endIndex(6)).toBe(5);
    expect(endIndex(0)).toBe(0);
  });

  it('jumps to a 1-based slide number typed by the presenter', () => {
    expect(jumpIndex(1, 6)).toBe(0);
    expect(jumpIndex(6, 6)).toBe(5);
    expect(jumpIndex(99, 6)).toBe(5);
    expect(jumpIndex(0, 6)).toBe(0);
  });
});
