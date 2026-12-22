import { describe, expect, it } from 'vitest';
import { demoProject } from '../api/mock-data';
import { computePreflightIssues } from './preflight';

describe('preflight checks', () => {
  it('flags never-built, stale and failed slides', () => {
    const issues = computePreflightIssues(demoProject.slides);
    expect(issues.map((issue) => issue.slideId)).toEqual([
      '003-faradays-law', '004-coil-demo', '005-lenzs-law', '006-summary',
    ]);
    expect(issues.find((issue) => issue.slideId === '004-coil-demo')?.status).toBe('stale');
    expect(issues.find((issue) => issue.slideId === '003-faradays-law')?.status).toBe('never-built');
  });

  it('reports no issues when every slide is ready', () => {
    const readySlides = demoProject.slides.map((slide) => ({ ...slide, status: 'ready' as const }));
    expect(computePreflightIssues(readySlides)).toHaveLength(0);
  });

  it('flags failed builds', () => {
    const slides = [{ ...demoProject.slides[0], status: 'failed' as const }];
    const issues = computePreflightIssues(slides);
    expect(issues).toEqual([{ slideId: slides[0].id, title: slides[0].title, status: 'failed' }]);
  });
});
