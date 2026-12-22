import { describe, expect, it } from 'vitest';
import { formatTimer } from './fullscreen';

describe('formatTimer', () => {
  it('formats seconds as mm:ss', () => {
    expect(formatTimer(0)).toBe('00:00');
    expect(formatTimer(65)).toBe('01:05');
    expect(formatTimer(599)).toBe('09:59');
  });

  it('includes hours once the timer passes an hour', () => {
    expect(formatTimer(3661)).toBe('1:01:01');
  });

  it('clamps negative values to zero', () => {
    expect(formatTimer(-5)).toBe('00:00');
  });
});
