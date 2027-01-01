import type { BuildEstimate } from '../../api'
import { deckSummary, formatDuration } from './estimate'
import './estimate.css'

const confidenceText = {
  low: 'low confidence: too few similar builds measured on this computer, or unusual source',
  medium: 'medium confidence',
  high: 'based on earlier builds on this computer',
}

export function BuildEstimateSummary({
  estimate,
}: {
  estimate: BuildEstimate
}) {
  const pending = estimate.toBuild.text + estimate.toBuild.video
  const { concurrency } = estimate
  return (
    <section className="estimate-summary" aria-label="Build estimate">
      <p className="estimate-counts">{deckSummary(estimate)}</p>
      <p>
        {pending ? (
          <>
            Estimated build time on this computer:{' '}
            <strong>about {formatDuration(estimate.estimatedSeconds)}</strong> (
            {confidenceText[estimate.confidence]})
          </>
        ) : (
          'Nothing needs building.'
        )}
      </p>
      {pending > 0 && (
        <p className="estimate-muted">
          {pending} to build, {estimate.upToDate} already built.{' '}
          {estimate.scheduling === 'linear'
            ? 'Compiles one slide at a time, in slide order.'
            : `Compiles up to ${concurrency.text} slides and ${concurrency.video} videos at once.`}
        </p>
      )}
      {estimate.heavy && (
        <ul className="estimate-warnings" role="alert">
          {estimate.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
