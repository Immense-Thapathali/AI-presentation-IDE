import { Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { parseSlideRange } from '../../../../backend/src/core/slide-numbers'
import { selectedSlides, useSelection } from '../source/selection'
import { useWorkspaceStore } from '../../store/workspace'
import { Dialog, DialogHeader } from './Dialog'
import {
  DEFAULT_EXPORT_OPTIONS,
  DEPTH_FILTER_CHOICES,
  PAPER_CHOICES,
  VIDEO_SLIDE_CHOICES,
  normalizeExportOptions,
} from './exportOptions'
import type {
  ExportPdfOptions,
  ExportStatus,
  ExportSubmitResult,
  PaperSize,
} from './types'

type PageRange = 'all' | 'selected' | 'custom'

export interface ExportDialogProps {
  onClose: () => void
  /** Resolve only once the host's request was accepted; reject on failure. */
  onExport: (options: ExportPdfOptions) => Promise<ExportSubmitResult>
  /** Host-owned job state; success is only shown when state is "succeeded". */
  status?: ExportStatus
  initialOptions?: Partial<ExportPdfOptions>
  /** Shows a disclosure that output is a placeholder, not a real render. */
  mock?: boolean
  /** Link to the latest completed export, if the host knows one exists. */
  latestExportUrl?: string
}

export function ExportDialog({
  onClose,
  onExport,
  status,
  initialOptions,
  mock,
  latestExportUrl,
}: ExportDialogProps) {
  const [options, setOptions] = useState<ExportPdfOptions>(() =>
    normalizeExportOptions({ ...DEFAULT_EXPORT_OPTIONS, ...initialOptions }),
  )
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const project = useWorkspaceStore((state) => state.project)
  const selectedId = useWorkspaceStore((state) => state.selectedId)
  const [range, setRange] = useState<PageRange>('all')
  const [custom, setCustom] = useState('')
  const [numbers, setNumbers] = useState(true)
  const [paper, setPaper] = useState<PaperSize>('slide')
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>(
    'landscape',
  )
  const slides = project?.slides ?? []
  const selectionIds = useSelection((state) => state.ids)
  const selectedIds = selectedSlides(selectionIds, selectedId)
  const selected = slides.filter(({ id }) => selectedIds.includes(id))
  const deckNumbers = !!project?.manifest.settings.slideNumbers?.enabled
  const [jobId, setJobId] = useState<string | null>(null)
  const [downloadUrl, setDownloadUrl] = useState<string | undefined>()
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const running = submitting || status?.state === 'running'

  const submit = async () => {
    if (running) return
    const request: ExportPdfOptions = { ...options }
    if (range === 'selected' && selected.length) {
      request.slideIds = selected.map(({ id }) => id)
    } else if (range === 'custom') {
      const positions = parseSlideRange(custom, slides.length)
      if (!positions) {
        setError(
          `Enter slide positions from 1 to ${slides.length}, like 1-3, 5.`,
        )
        return
      }
      request.slideIds = positions.map((position) => slides[position - 1].id)
    }
    if (deckNumbers && !numbers) request.slideNumbers = false
    if (paper !== 'slide') {
      request.paper = paper
      request.orientation = orientation
    }
    setSubmitting(true)
    setError(null)
    setJobId(null)
    try {
      const result = await onExport(request)
      if (!alive.current) return
      if (!result || typeof result.jobId !== 'string' || !result.jobId) {
        setError('Export request was not accepted by the server.')
      } else {
        setJobId(result.jobId)
        setDownloadUrl(result.downloadUrl)
      }
    } catch (e) {
      if (alive.current)
        setError(e instanceof Error ? e.message : 'Export request failed.')
    } finally {
      if (alive.current) setSubmitting(false)
    }
  }

  const done = status?.state === 'succeeded'
  const link = status?.downloadUrl ?? (done ? downloadUrl : undefined)

  return (
    <Dialog title="Export PDF" onClose={onClose}>
      <DialogHeader title="Export PDF handout" onClose={onClose} />
      <form
        className="cmd-body"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <fieldset className="cmd-field" disabled={running}>
          <legend>Pages</legend>
          <label className="cmd-choice">
            <input
              type="radio"
              name="range"
              checked={range === 'all'}
              onChange={() => setRange('all')}
            />
            <span>All</span>
            <small>Every slide.</small>
          </label>
          <label className="cmd-choice">
            <input
              type="radio"
              name="range"
              checked={range === 'selected'}
              disabled={!selected.length}
              onChange={() => setRange('selected')}
            />
            <span>
              {selected.length > 1 ? 'Selected slides' : 'Selected slide'}
            </span>
            <small>
              {selected.length > 1
                ? `${selected.length} slides, in deck order.`
                : (selected[0]?.title ?? 'No slide selected.')}
            </small>
          </label>
          <label className="cmd-choice">
            <input
              type="radio"
              name="range"
              checked={range === 'custom'}
              disabled={!slides.length}
              onChange={() => setRange('custom')}
            />
            <span>Custom</span>
            <small>Slide positions; numbers stay as presented.</small>
          </label>
          {range === 'custom' && (
            <input
              type="text"
              aria-label="Slide range"
              placeholder="1-3, 5"
              value={custom}
              onChange={(event) => setCustom(event.target.value)}
            />
          )}
        </fieldset>
        <fieldset className="cmd-field" disabled={running}>
          <legend>Depth</legend>
          {DEPTH_FILTER_CHOICES.map((c) => (
            <label key={c.value} className="cmd-choice">
              <input
                type="radio"
                name="depthFilter"
                value={c.value}
                checked={options.depthFilter === c.value}
                onChange={() =>
                  setOptions((o) => ({ ...o, depthFilter: c.value }))
                }
              />
              <span>{c.label}</span>
              <small>{c.description}</small>
            </label>
          ))}
        </fieldset>
        <fieldset className="cmd-field" disabled={running}>
          <legend>Videos</legend>
          {VIDEO_SLIDE_CHOICES.map((c) => (
            <label key={c.value} className="cmd-choice">
              <input
                type="radio"
                name="videoSlides"
                value={c.value}
                checked={options.videoSlides === c.value}
                onChange={() =>
                  setOptions((o) => ({ ...o, videoSlides: c.value }))
                }
              />
              <span>{c.label}</span>
              <small>{c.description}</small>
            </label>
          ))}
          <p>
            <small>
              Videos appear as static frames; they cannot be played in the PDF.
            </small>
          </p>
        </fieldset>
        <fieldset className="cmd-field" disabled={running}>
          <legend>Page</legend>
          <label className="cmd-choice">
            <input
              type="checkbox"
              checked={deckNumbers && numbers}
              disabled={!deckNumbers}
              onChange={(event) => setNumbers(event.target.checked)}
            />
            <span>Include slide numbers</span>
            <small>
              {deckNumbers
                ? 'As set for this deck.'
                : 'Turn on in Slide Show first.'}
            </small>
          </label>
          <label>
            Page size{' '}
            <select
              value={paper}
              onChange={(event) => setPaper(event.target.value as PaperSize)}
            >
              {PAPER_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>{' '}
          <label>
            Orientation{' '}
            <select
              value={orientation}
              disabled={paper === 'slide'}
              onChange={(event) =>
                setOrientation(event.target.value as 'landscape' | 'portrait')
              }
            >
              <option value="landscape">Landscape</option>
              <option value="portrait">Portrait</option>
            </select>
          </label>
        </fieldset>
        {mock && (
          <p className="cmd-warn" role="note">
            Mock mode: the exported PDF is a placeholder, not a real render.
          </p>
        )}
        {latestExportUrl && (
          <p>
            <a
              className="button button-secondary button-small"
              href={latestExportUrl}
              download="kernova-slides-handout.pdf"
            >
              <Download size={14} aria-hidden="true" />
              Latest completed export
            </a>
          </p>
        )}
        <div className="cmd-status" role="status" aria-live="polite">
          {error && <p className="cmd-error">{error}</p>}
          {!error && status?.state === 'failed' && (
            <p className="cmd-error">{status.message ?? 'Export failed.'}</p>
          )}
          {!error && status?.state === 'cancelled' && (
            <p className="cmd-warn">{status.message ?? 'Export cancelled.'}</p>
          )}
          {!error && running && <p>Exporting…</p>}
          {!error &&
            !running &&
            jobId &&
            !done &&
            status?.state !== 'failed' && (
              <p>Export submitted (job {jobId}). Waiting for completion.</p>
            )}
          {done && (
            <p className="cmd-ok">
              {status?.message ?? 'Export complete.'}{' '}
              {link && (
                <a
                  className="button button-secondary button-small"
                  href={link}
                  download="kernova-slides-handout.pdf"
                >
                  <Download size={14} aria-hidden="true" />
                  Download PDF
                </a>
              )}
            </p>
          )}
        </div>
        <footer className="cmd-footer">
          <button
            type="button"
            className="button button-ghost"
            onClick={onClose}
          >
            Close
          </button>
          <button
            type="submit"
            className="button button-primary"
            disabled={running}
          >
            {running ? 'Exporting…' : 'Export PDF'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
