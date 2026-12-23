import { useEffect, useState } from 'react'
import { formatElapsed } from './model'

export function ElapsedTimer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <span className="presenter-readout" role="timer" aria-label="Elapsed time">
      {formatElapsed(startedAt, now)}
    </span>
  )
}
