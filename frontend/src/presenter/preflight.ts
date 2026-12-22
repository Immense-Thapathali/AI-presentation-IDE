import type { SlideStatus, SlideSummary } from '../api/types';

export type PreflightReason = Extract<SlideStatus, 'never-built' | 'stale' | 'failed'>;

export type PreflightIssue = {
  slideId: string;
  title: string;
  status: PreflightReason;
};

const FLAGGED_STATUSES: ReadonlySet<SlideStatus> = new Set(['never-built', 'stale', 'failed']);

/** Slides that are not ready to present: never built, stale, or failed. */
export function computePreflightIssues(slides: SlideSummary[]): PreflightIssue[] {
  return slides
    .filter((slide): slide is SlideSummary & { status: PreflightReason } => FLAGGED_STATUSES.has(slide.status))
    .map((slide) => ({ slideId: slide.id, title: slide.title, status: slide.status }));
}
