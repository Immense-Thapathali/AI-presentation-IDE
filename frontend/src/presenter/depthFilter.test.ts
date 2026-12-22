import { describe, expect, it } from 'vitest';
import { demoProject } from '../api/mock-data';
import { ALL_DEPTHS, filterSlidesByDepth } from './depthFilter';

describe('depth filter', () => {
  it('keeps only slides whose depth is selected', () => {
    const core = filterSlidesByDepth(demoProject.slides, new Set(['core']));
    expect(core.every((slide) => slide.depth === 'core')).toBe(true);
    expect(core.map((slide) => slide.id)).toEqual([
      '001-title', '002-magnetic-flux', '003-faradays-law', '005-lenzs-law',
    ]);
  });

  it('returns every slide when all depths are selected', () => {
    expect(filterSlidesByDepth(demoProject.slides, new Set(ALL_DEPTHS))).toHaveLength(demoProject.slides.length);
  });

  it('excludes appendix slides under core + deep-dive', () => {
    const filtered = filterSlidesByDepth(demoProject.slides, new Set(['core', 'deep-dive']));
    expect(filtered.find((slide) => slide.depth === 'appendix')).toBeUndefined();
  });

  it('returns no slides when the depth set is empty', () => {
    expect(filterSlidesByDepth(demoProject.slides, new Set())).toHaveLength(0);
  });
});
