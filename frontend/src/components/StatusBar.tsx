import type { ReactNode } from 'react'
import {
  LoaderCircle,
  Minus,
  Play,
  Plus,
  StickyNote,
  TriangleAlert,
} from 'lucide-react'
import type { Job, SlideSummary } from '../api'
import { Kbd } from '../ui'
import type { ViewPreset } from '../features/commands/types'
import {
  isActiveJob,
  jobCompiler,
  jobDuration,
  jobKind,
  jobMode,
  jobSlide,
  useNow,
} from '../features/output/jobInfo'
import {
  clampZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_STEP,
} from '../features/output/zoom'
import { slideStatusLabel } from '../features/output/buildable'
import { ViewSwitch } from './Ribbon'

export function StatusBar({
  slideNumber,
  slideCount,
  building,
  slide,
  problems,
  onShowProblems,
  job,
  onShowJobs,
  simple,
  path,
  engine,
  notesOpen,
  notesDisabled,
  onToggleNotes,
  view,
  onViewChange,
  canPresent,
  onPresent,
  zoom,
  zoomDisabled,
  onZoomChange,
  onShowShortcuts,
}: {
  /** 1-based; 0 when nothing is selected. */
  slideNumber: number
  slideCount: number
  building: boolean
  slide: SlideSummary | null
  problems: number
  onShowProblems: () => void
  /** The running job, else the most recent one. */
  job: Job | null
  onShowJobs: () => void
  /** Leaves out the path, the engine and finished jobs. */
  simple: boolean
  path: string
  engine: ReactNode
  notesOpen: boolean
  notesDisabled: boolean
  onToggleNotes: () => void
  view: ViewPreset
  onViewChange: (view: ViewPreset) => void
  canPresent: boolean
  onPresent: () => void
  zoom: number
  zoomDisabled: boolean
  onZoomChange: (zoom: number) => void
  onShowShortcuts: () => void
}) {
  const percent = Math.round(zoom * 100)
  const slideState =
    slide?.type === 'interactive' ? 'ready' : (slide?.status ?? 'idle')
  const now = useNow(!!job && isActiveJob(job))
  const jobText =
    job &&
    [
      jobCompiler(job),
      jobKind(job),
      jobMode(job),
      isActiveJob(job)
        ? `${Math.round(job.progress * 100)}% ${jobDuration(job, now) ?? job.status}`
        : [job.status, jobDuration(job, now)].filter(Boolean).join(' in '),
      // Last, so a narrow window truncates the slide id rather than the outcome.
      jobSlide(job),
    ]
      .filter(Boolean)
      .join(' · ')
  return (
    <footer className="instrument-statusbar" aria-label="Workspace status">
      <span className="status-segment">
        {slideNumber
          ? `Slide ${slideNumber} of ${slideCount}`
          : slideCount
            ? `${slideCount} slides`
            : 'No slides'}
      </span>
      <span
        className="studio-build-status"
        role="status"
        data-state={building ? 'building' : slideState}
      >
        <span className="status-dot" aria-hidden="true" />
        {building ? 'Building' : slide ? slideStatusLabel(slide) : 'Idle'}
      </span>
      {job && (!simple || isActiveJob(job) || job.status === 'failed') && (
        <button
          type="button"
          className="status-button status-job"
          data-state={job.status}
          title={`${jobText} (show jobs)`}
          onClick={onShowJobs}
        >
          {isActiveJob(job) ? (
            <LoaderCircle size={13} className="console-spin" aria-hidden />
          ) : null}
          <span>{jobText}</span>
        </button>
      )}
      {problems > 0 && (
        <button
          type="button"
          className="status-button"
          title="Show problems"
          onClick={onShowProblems}
        >
          <TriangleAlert size={13} aria-hidden="true" />
          {problems} {problems === 1 ? 'problem' : 'problems'}
        </button>
      )}
      {!simple && (
        <span className="status-segment status-path" title={path}>
          {path}
        </span>
      )}
      <span className="status-spacer" />
      {!simple && engine}
      <button
        type="button"
        className="status-button status-shortcuts"
        onClick={onShowShortcuts}
      >
        <Kbd>?</Kbd> <span>Shortcuts</span>
      </button>
      <button
        type="button"
        className="status-button"
        aria-pressed={notesOpen}
        disabled={notesDisabled}
        title={notesOpen ? 'Hide speaker notes' : 'Show speaker notes'}
        onClick={onToggleNotes}
      >
        <StickyNote size={13} aria-hidden="true" />
        Notes
      </button>
      <div className="status-views">
        <ViewSwitch value={view} onChange={onViewChange} />
        <button
          type="button"
          className="status-button status-icon"
          aria-label="Start slide show from current slide"
          title="From current slide (Shift+F5)"
          disabled={!canPresent}
          onClick={onPresent}
        >
          <Play size={14} aria-hidden="true" />
        </button>
      </div>
      <div
        className="status-zoom"
        role="group"
        aria-label="Slide zoom"
        title={zoomDisabled ? 'Zoom works on a built text slide' : undefined}
      >
        <button
          type="button"
          className="status-button status-icon"
          aria-label="Zoom out"
          disabled={zoomDisabled || zoom <= MIN_ZOOM}
          onClick={() => onZoomChange(clampZoom(zoom - ZOOM_STEP))}
        >
          <Minus size={13} aria-hidden="true" />
        </button>
        <input
          type="range"
          aria-label="Zoom"
          aria-valuetext={`${percent}%`}
          min={MIN_ZOOM * 100}
          max={MAX_ZOOM * 100}
          step={ZOOM_STEP * 100}
          value={percent}
          disabled={zoomDisabled}
          onChange={(event) =>
            onZoomChange(clampZoom(Number(event.target.value) / 100))
          }
        />
        <button
          type="button"
          className="status-button status-icon"
          aria-label="Zoom in"
          disabled={zoomDisabled || zoom >= MAX_ZOOM}
          onClick={() => onZoomChange(clampZoom(zoom + ZOOM_STEP))}
        >
          <Plus size={13} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="status-button status-percent"
          aria-label={`Fit slide, zoom is ${percent}%`}
          title="Fit slide to the window"
          disabled={zoomDisabled}
          onClick={() => onZoomChange(1)}
        >
          {percent}%
        </button>
      </div>
    </footer>
  )
}
