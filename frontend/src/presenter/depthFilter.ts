import type { SlideDepth } from '../api/types';

export const ALL_DEPTHS: SlideDepth[] = ['core', 'deep-dive', 'appendix'];

/** Keeps only slides whose depth is present in `depths`, preserving order. */
export function filterSlidesByDepth<T extends { depth: SlideDepth }>(
  slides: T[],
  depths: ReadonlySet<SlideDepth>,
): T[] {
  return slides.filter((slide) => depths.has(slide.depth));
}
