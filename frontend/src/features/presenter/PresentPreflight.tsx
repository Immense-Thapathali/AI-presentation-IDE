import { useId, useState } from 'react'
import { api, apiMode } from '../../api'
import type { Project } from '../../api'
import { Badge, Button } from '../../ui'
import {
  buildDeck,
  canPresent,
  DEPTH_OPTIONS,
  filterSlides,
  type DepthFilter,
} from './model'
import { PresenterDialog } from './PresenterDialog'
import { beginPresentation } from './session'
import './presenter.css'

export function PresentPreflight({
  open,
  project,
  onClose,
  onStart,
  builderMode,
}: {
  open: boolean
  project: Project | null
  onClose: () => void
  onStart: () => void
  builderMode?: 'real' | 'mock'
}) {
  const [filter, setFilter] = useState<DepthFilter>('full')
  const [fullscreen, setFullscreen] = useState(true)
  const depthId = useId()
  const mock = apiMode === 'mock' || builderMode === 'mock'
  const included = filterSlides(project?.slides ?? [], filter)
  const warnings = included.filter((slide) => slide.status !== 'ready')
  const available = included.filter((slide) => canPresent(slide, mock)).length

  const start = () => {
    if (!project || !available) return
    const slides = buildDeck(included, mock, (id, file) =>
      api.artifactUrl(id, file),
    )
    beginPresentation({
      title: project.manifest.title,
      mock,
      slides,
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
      </div>
      <section
        className="presenter-preflight-report"
        aria-label="Build readiness"
      >
        <div className="presenter-section-label">Build readiness</div>
        {mock && (
          <p className="presenter-muted">Mock output · No real render</p>
        )}
        {warnings.length ? (
          <ul>
            {warnings.map((slide) => (
              <li key={slide.id}>
                <span>{slide.title}</span>
                <Badge tone={slide.status === 'failed' ? 'failed' : 'stale'}>
                  {slide.status.replace('-', ' ')}
                </Badge>
                <small>
                  {canPresent(slide, mock) ? 'Last output' : 'Skipped'}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="presenter-muted">
            {available
              ? 'No build warnings.'
              : 'No built slides match this selection.'}
          </p>
        )}
      </section>
      <footer className="presenter-dialog-actions">
        <span className="presenter-muted" aria-live="polite">
          {available} of {included.length} slides available
        </span>
        <Button tone="primary" disabled={!available} onClick={start}>
          Start presentation
        </Button>
      </footer>
    </PresenterDialog>
  )
}
