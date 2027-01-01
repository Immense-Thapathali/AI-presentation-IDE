import { useId, useState } from 'react'
import { api, type Job, type Project } from '../../api'
import { Badge, Button } from '../../ui'
import { slideNumberLabels } from '../numbering/slideNumberLabels'
import { useBuildOutputs } from '../output/useBuildOutputs'
import { BuildEstimateSummary } from '../estimate/BuildEstimateSummary'
import { useBuildEstimate } from '../estimate/estimate'
import {
  buildDeck,
  DEPTH_OPTIONS,
  filterSlides,
  startIndexFor,
  type DepthFilter,
} from './model'
import { PresenterDialog } from './PresenterDialog'
import { beginPresentation } from './session'
import './presenter.css'

export function PresentPreflight({
  open,
  project,
  jobs,
  startId = null,
  onClose,
  onStart,
}: {
  open: boolean
  project: Project | null
  jobs: readonly Job[]
  /** Slide to open the show on; null starts at the beginning. */
  startId?: string | null
  onClose: () => void
  onStart: () => void
}) {
  const [filter, setFilter] = useState<DepthFilter>('full')
  const [fullscreen, setFullscreen] = useState(true)
  const [autoplayOverride, setAutoplayOverride] = useState<boolean | null>(null)
  const [playbackError, setPlaybackError] = useState('')
  const depthId = useId()
  const videoAutoplay =
    autoplayOverride ?? project?.manifest.settings.videoAutoplay ?? false
  const included = filterSlides(project?.slides ?? [], filter)
  const waitingForBuild = jobs.some(
    (job) =>
      job.kind !== 'export-pdf' &&
      (job.status === 'queued' || job.status === 'running'),
  )
  const { checking, outputs } = useBuildOutputs(
    open && !waitingForBuild ? (project?.manifest ?? null) : null,
    included,
    jobs,
  )
  const numbers = slideNumberLabels(project)
  const slides = buildDeck(
    included,
    outputs,
    (id, file) => api.artifactUrl(id, file),
    (id, kind) =>
      kind === 'media'
        ? api.importedVideoUrl(id)
        : api.importedVideoPosterUrl(id),
    (id) => api.interactiveFallbackUrl(id),
  ).map((slide) => {
    const slideNumber = numbers.get(slide.id)
    return slideNumber ? { ...slide, slideNumber } : slide
  })
  const pending = waitingForBuild || checking
  const estimate = useBuildEstimate(open && !waitingForBuild)
  const available = new Set(slides.map(({ id }) => id))
  const warnings = included.filter(
    (slide) =>
      slide.type !== 'interactive' &&
      (slide.status !== 'ready' || !available.has(slide.id)),
  )

  const startSlide = project?.slides.find(({ id }) => id === startId)
  const startIndex = startIndexFor(project?.slides ?? [], slides, startId)
  const opening = slides[startIndex]
  const startNote =
    !startSlide || !opening
      ? ''
      : opening.id === startSlide.id
        ? `Starts at “${opening.title}”.`
        : `“${startSlide.title}” ${
            included.includes(startSlide)
              ? 'has no output to show'
              : 'is outside this slide depth'
          }. Starts at “${opening.title}” instead.`

  const start = () => {
    if (!project || pending || !slides.length) return
    beginPresentation({
      title: project.manifest.title,
      slides,
      videoAutoplay,
      startIndex,
    })
    if (fullscreen) {
      void document.documentElement.requestFullscreen?.().catch(() => {})
    }
    onStart()
  }

  return (
    <PresenterDialog
      open={open}
      title="Presentation preflight"
      onClose={onClose}
    >
      <p className="presenter-muted">
        Only saved build outputs are presented. Slides without output are
        skipped.
      </p>
      <div className="presenter-preflight-options">
        <label htmlFor={depthId}>Slide depth</label>
        <select
          id={depthId}
          value={filter}
          onChange={(event) => setFilter(event.target.value as DepthFilter)}
        >
          {DEPTH_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <label className="presenter-check">
          <input
            type="checkbox"
            checked={fullscreen}
            onChange={(event) => setFullscreen(event.target.checked)}
          />
          Start in fullscreen
        </label>
        <label className="presenter-check">
          <input
            type="checkbox"
            checked={videoAutoplay}
            onChange={(event) => {
              const enabled = event.target.checked
              setAutoplayOverride(enabled)
              void api
                .updateProjectSettings({ videoAutoplay: enabled })
                .then(() => setPlaybackError(''))
                .catch((error: unknown) => {
                  setAutoplayOverride(!enabled)
                  setPlaybackError(
                    error instanceof Error
                      ? error.message
                      : 'Could not save the autoplay preference.',
                  )
                })
            }}
          />
          Autoplay videos with their saved audio
        </label>
        <p className="presenter-muted presenter-autoplay-help">
          Browser policy may still require Play. Kernova Slides will not mute a
          video to bypass that restriction.
        </p>
        {playbackError && (
          <p className="surface-banner" data-tone="error" role="alert">
            {playbackError}
          </p>
        )}
      </div>
      {estimate && <BuildEstimateSummary estimate={estimate} />}
      <section
        className="presenter-preflight-report"
        aria-label="Build readiness"
      >
        <div className="presenter-section-label">Build readiness</div>
        {slides.some((slide) => slide.mock) && (
          <p className="presenter-muted">
            Includes mock output · No real render for mock slides
          </p>
        )}
        {pending ? (
          <p className="presenter-muted" role="status">
            {waitingForBuild
              ? 'Waiting for builds to finish…'
              : 'Checking saved build outputs…'}
          </p>
        ) : warnings.length ? (
          <ul>
            {warnings.map((slide) => (
              <li key={slide.id}>
                <span>{slide.title}</span>
                <Badge tone={slide.status === 'failed' ? 'failed' : 'stale'}>
                  {slide.status === 'ready'
                    ? 'Output unavailable'
                    : slide.status.replace('-', ' ')}
                </Badge>
                <small>
                  {available.has(slide.id)
                    ? 'Last output'
                    : outputs.get(slide.id) === 'unavailable'
                      ? 'Could not check output'
                      : 'Skipped'}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="presenter-muted">
            {available.size
              ? 'No build warnings.'
              : 'No built slides match this selection.'}
          </p>
        )}
      </section>
      <footer className="presenter-dialog-actions">
        <span className="presenter-muted" aria-live="polite">
          {pending
            ? 'Checking slides…'
            : `${available.size} of ${included.length} slides available`}
          {!pending && startNote && (
            <span className="presenter-start-note">{startNote}</span>
          )}
        </span>
        <Button
          tone="primary"
          disabled={pending || !slides.length}
          onClick={start}
        >
          Start presentation
        </Button>
      </footer>
    </PresenterDialog>
  )
}
