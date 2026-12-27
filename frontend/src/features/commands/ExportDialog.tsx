import { Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogHeader } from './Dialog'
import {
  DEFAULT_EXPORT_OPTIONS,
  DEPTH_FILTER_CHOICES,
  VIDEO_SLIDE_CHOICES,
  normalizeExportOptions,
} from './exportOptions'
import type {
  ExportPdfOptions,
  ExportStatus,
  ExportSubmitResult,
} from './types'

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
    setSubmitting(true)
    setError(null)
    setJobId(null)
    try {
      const result = await onExport(options)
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
          <legend>Video slides</legend>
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
