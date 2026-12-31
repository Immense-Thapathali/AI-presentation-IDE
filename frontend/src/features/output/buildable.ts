import type { SlideSummary } from '../../api'

/** Why a slide has nothing to build, or null when it can be built. */
export function buildBlocker(
  slide: Pick<SlideSummary, 'type' | 'videoSource'> | null | undefined,
): string | null {
  if (slide?.type === 'interactive')
    return 'Interactive slides run live and need no build.'
  if (slide?.videoSource === 'imported')
    return 'Imported videos are ready to play and need no build.'
  return null
}

const statusLabels: Record<SlideSummary['status'], string> = {
  'never-built': 'Never built',
  stale: 'Stale',
  building: 'Building',
  ready: 'Ready',
  failed: 'Failed',
}

/** Interactive slides have no build, so their build status means nothing. */
export const slideStatusLabel = (
  slide: Pick<SlideSummary, 'type' | 'status'>,
) => (slide.type === 'interactive' ? 'Live' : statusLabels[slide.status])
