import { useEffect, useRef, useState } from 'react'
import type { Job } from '../../api'
import { Button } from '../../ui'
import { formatDuration } from './estimate'
import './estimate.css'

const DONE_MS = 8000

const isFinished = (job: Job) =>
  job.status === 'succeeded' ||
  job.status === 'failed' ||
  job.status === 'cancelled'

/**
 * Keeps the console out of the way: it is hidden when builds succeed and shown when one
 * fails. Also reports deck build progress and completion.
 */
export function BuildStatus({
  epoch,
  jobs,
  onSucceeded,
  onFailed,
  onCancel,
  onShowLog,
}: {
  /** Changes when another project is loaded, whose job history is not news. */
  epoch: number
  jobs: readonly Job[]
  onSucceeded: () => void
  onFailed: () => void
  onCancel: (id: string) => void
  onShowLog: () => void
}) {
  const seen = useRef<{ epoch: number; ids: Set<string> } | null>(null)
  const [done, setDone] = useState<Job | null>(null)
  const active = jobs.filter((job) => !isFinished(job))
  const deck = active.find(
    (job) => job.status === 'running' && (job.slidesTotal ?? 0) > 0,
  )

  useEffect(() => {
    const finished = jobs.filter(isFinished)
    if (seen.current?.epoch !== epoch) {
      seen.current = { epoch, ids: new Set(finished.map((job) => job.id)) }
      setDone(null)
      return
    }
    const { ids } = seen.current
    const news = finished.filter((job) => !ids.has(job.id))
    if (!news.length) return
    news.forEach((job) => ids.add(job.id))
    if (news.some((job) => job.status === 'failed')) {
      setDone(null)
      onFailed()
      return
    }
    const succeeded = news.find((job) => job.status === 'succeeded')
    if (succeeded && jobs.every(isFinished)) {
      setDone(succeeded)
      onSucceeded()
    }
  }, [epoch, jobs, onFailed, onSucceeded])

  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => setDone(null), DONE_MS)
    return () => window.clearTimeout(timer)
  }, [done])

  if (deck) {
    return (
      <div className="build-status">
        <span role="status">
          {deck.slidesDone ?? 0} of {deck.slidesTotal} slides compiled
          {deck.remainingSeconds
            ? ` · about ${formatDuration(deck.remainingSeconds)} left (estimate)`
            : ''}
        </span>
        <Button size="small" onClick={() => onCancel(deck.id)}>
          Cancel build
        </Button>
      </div>
    )
  }
  if (!done || active.length) return null
  return (
    <div className="build-status" data-tone="done">
      <span role="status">
        {done.kind === 'export-pdf' ? 'Export done' : 'Build done'}
      </span>
      <Button size="small" tone="ghost" onClick={onShowLog}>
        Show log
      </Button>
      <Button size="small" tone="ghost" onClick={() => setDone(null)}>
        Dismiss
      </Button>
    </div>
  )
}
