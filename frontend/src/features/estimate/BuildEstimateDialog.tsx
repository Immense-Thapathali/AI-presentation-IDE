import { useState } from 'react'
import { Button } from '../../ui'
import { PresenterDialog } from '../presenter/PresenterDialog'
import { BuildEstimateSummary } from './BuildEstimateSummary'
import { useBuildEstimate } from './estimate'

// Survives the workspace unmounting, so returning from a show does not ask again.
let dismissedEpoch = -1

/** Shown once when a received (.pos) or unusually heavy deck is opened. */
export function BuildEstimateDialog({
  epoch,
  loaded,
  busy,
  onBuild,
}: {
  epoch: number
  loaded: boolean
  busy: boolean
  onBuild: () => void
}) {
  const [, setDismissed] = useState(dismissedEpoch)
  const estimate = useBuildEstimate(loaded && epoch !== dismissedEpoch, epoch)
  if (
    !estimate ||
    !(
      estimate.fromPackage ||
      (estimate.heavy && estimate.scheduling === 'linear')
    )
  )
    return null

  const close = () => {
    dismissedEpoch = epoch
    setDismissed(epoch)
  }
  const pending = estimate.toBuild.text + estimate.toBuild.video

  return (
    <PresenterDialog open title="Before you build" onClose={close}>
      <BuildEstimateSummary estimate={estimate} />
      {!estimate.trusted && pending > 0 && (
        <p className="estimate-muted">
          Building is blocked until you approve this file: run{' '}
          <code>kernova-slides trust &lt;file&gt;</code> if you trust its
          source.
        </p>
      )}
      <footer className="presenter-dialog-actions">
        <Button onClick={close}>{pending ? 'Not now' : 'OK'}</Button>
        {pending > 0 && (
          <Button
            tone="primary"
            disabled={busy || !estimate.trusted}
            onClick={() => {
              close()
              onBuild()
            }}
          >
            Build all
          </Button>
        )}
      </footer>
    </PresenterDialog>
  )
}
