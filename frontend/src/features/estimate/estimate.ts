import { useEffect, useState } from 'react'
import { api, type BuildEstimate } from '../../api'

export function formatDuration(seconds: number) {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

export function deckSummary({ slides }: BuildEstimate) {
  return [
    plural(slides.total, 'slide'),
    plural(slides.video + slides.importedVideo, 'video'),
    ...(slides.interactive ? [`${slides.interactive} interactive`] : []),
  ].join(' · ')
}

/** Null while loading, when not wanted, or if the backend cannot estimate. */
export function useBuildEstimate(wanted: boolean, key: unknown = null) {
  const [result, setResult] = useState<{
    key: unknown
    estimate: BuildEstimate
  } | null>(null)
  useEffect(() => {
    if (!wanted) return
    let current = true
    api
      .buildEstimate()
      .then((estimate) => {
        if (current) setResult({ key, estimate })
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [wanted, key])
  return wanted && result && Object.is(result.key, key) ? result.estimate : null
}

/** Asks before starting a build that is unusually large. */
export async function confirmHeavyBuild() {
  const estimate = await api.buildEstimate().catch(() => null)
  if (!estimate?.heavy) return true
  return window.confirm(
    `${estimate.warnings.join('\n')}\n\n${deckSummary(estimate)}\nEstimated build time: about ${formatDuration(estimate.estimatedSeconds)}. Build anyway?`,
  )
}
