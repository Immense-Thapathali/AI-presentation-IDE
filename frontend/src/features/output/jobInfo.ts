import { useEffect, useState } from 'react'
import type { Job } from '../../api/types'

const kindLabels: Record<Job['kind'], string> = {
  'build-slide': 'Build slide',
  'build-all': 'Build all',
  'render-video': 'Render video',
  'export-pdf': 'Export PDF',
}

const compilerLabels: Record<NonNullable<Job['compiler']>, string> = {
  pdflatex: 'pdfLaTeX',
  xelatex: 'XeLaTeX',
  lualatex: 'LuaLaTeX',
  typst: 'Typst',
  manim: 'Manim',
}

export const isActiveJob = (job: Job) =>
  job.status === 'queued' || job.status === 'running'

export const jobKind = (job: Job) => kindLabels[job.kind]

export const jobCompiler = (job: Job) =>
  job.compiler ? compilerLabels[job.compiler] : null

export const jobMode = (job: Job) =>
  job.builderMode ? (job.builderMode === 'real' ? 'Real' : 'Mock') : null

export const jobSlide = (job: Job) => job.currentSlideId ?? job.slideId

/** Elapsed time while running, total time once finished; null before start. */
export function jobDuration(job: Job, now: number) {
  if (!job.startedAt) return null
  const start = Date.parse(job.startedAt)
  const end = job.finishedAt ? Date.parse(job.finishedAt) : now
  if (Number.isNaN(start) || Number.isNaN(end)) return null
  return `${(Math.max(0, end - start) / 1000).toFixed(1)}s`
}

/** A clock that only ticks while something is running. */
export function useNow(ticking: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!ticking) return
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [ticking])
  return now
}
