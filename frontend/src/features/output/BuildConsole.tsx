import { useId, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CircleX,
  Info,
  LoaderCircle,
  Square,
} from 'lucide-react'
import type { Diagnostic, Health, Job } from '../../api/types'
import { Badge, Button, EmptyState, Tabs } from '../../ui'
import { logLevel, type ConsoleLogLine, type LogLevel } from './logLevel'
import './banner.css'
import './output.css'
import './console.css'

type ToolStatus = Health['tools']['latex']

// Flattens optional per-compiler statuses into rows; pdfLaTeX is already the `latex` row.
function toolEntries(tools: Health['tools']): [string, ToolStatus][] {
  const { latexCompilers, ...core } = tools
  const rows: [string, ToolStatus][] = Object.entries(core)
  if (latexCompilers) {
    rows.push(
      ['xelatex', latexCompilers.xelatex],
      ['lualatex', latexCompilers.lualatex],
    )
  }
  return rows
}

export type { ConsoleLogLine, LogLevel }
export type ConsoleTab = 'log' | 'problems' | 'jobs' | 'toolchain'

export interface BuildConsoleProps {
  jobs: readonly Job[]
  logs: readonly ConsoleLogLine[]
  diagnostics: readonly Diagnostic[]
  /** null while health has not loaded. */
  toolchain: Health | null
  toolchainError?: string | null
  tab?: ConsoleTab
  onTabChange?: (tab: ConsoleTab) => void
  onCancelJob?: (jobId: string) => void
  onJumpToProblem?: (diagnostic: Diagnostic) => void
  onFixProblem?: (diagnostic: Diagnostic) => void
  canFixProblem?: (diagnostic: Diagnostic) => boolean
}

const tabLabels: Record<ConsoleTab, string> = {
  log: 'Build log',
  problems: 'Problems',
  jobs: 'Jobs',
  toolchain: 'Toolchain',
}
const logFilters = [
  { value: 'all', label: 'All' },
  { value: 'info', label: 'Info' },
  { value: 'warn', label: 'Warn' },
  { value: 'error', label: 'Error' },
] as const
const severityIcons = { error: CircleX, warning: AlertTriangle, info: Info }
const active = (j: Job) => j.status === 'queued' || j.status === 'running'

function jobTiming({ startedAt, finishedAt }: Job) {
  if (!startedAt) return null
  const start = new Date(startedAt)
  if (Number.isNaN(start.getTime())) return null
  const time = start.toLocaleTimeString([], { hour12: false })
  if (!finishedAt) return time
  const seconds = (new Date(finishedAt).getTime() - start.getTime()) / 1000
  return `${time} · ${seconds.toFixed(1)}s`
}

export function BuildConsole({
  jobs,
  logs,
  diagnostics,
  toolchain,
  toolchainError = null,
  tab,
  onTabChange,
  onCancelJob,
  onJumpToProblem,
  onFixProblem,
  canFixProblem,
}: BuildConsoleProps) {
  const [inner, setInner] = useState<ConsoleTab>('log')
  const [filter, setFilter] = useState<'all' | LogLevel>('all')
  const [jobFilter, setJobFilter] = useState('')
  const logFilterName = useId()
  const current = tab ?? inner
  const select = (next: ConsoleTab) => {
    if (tab === undefined) setInner(next)
    onTabChange?.(next)
  }

  const jobLogs = useMemo(
    () => logs.filter((l) => !jobFilter || l.jobId === jobFilter),
    [logs, jobFilter],
  )
  const counts = useMemo(() => {
    const c = { all: jobLogs.length, info: 0, warn: 0, error: 0 }
    for (const l of jobLogs) c[logLevel(l)] += 1
    return c
  }, [jobLogs])
  const visibleLogs =
    filter === 'all' ? jobLogs : jobLogs.filter((l) => logLevel(l) === filter)
  const problemCount = diagnostics.filter((d) => d.severity !== 'info').length
  const activeJobs = jobs.filter(active).length

  const items = (Object.keys(tabLabels) as ConsoleTab[]).map((v) => ({
    value: v,
    label:
      v === 'problems' && diagnostics.length
        ? `${tabLabels[v]} (${problemCount || diagnostics.length})`
        : v === 'jobs' && activeJobs
          ? `${tabLabels[v]} (${activeJobs})`
          : tabLabels[v],
  }))

  return (
    <section aria-label="Build console" className="build-console">
      <Tabs
        variant="underline"
        items={items}
        value={current}
        onChange={select}
        label="Console"
        focusPanel={current !== 'log'}
        panelStyle={{ flex: 1, minHeight: 0, overflow: 'auto' }}
      >
        {current === 'log' ? (
          <>
            <div className="console-toolbar">
              <div
                className="console-chips"
                role="radiogroup"
                aria-label="Log level"
              >
                {logFilters.map(({ value, label }) => (
                  <label key={value} data-level={value}>
                    <input
                      className="sr-only"
                      type="radio"
                      name={logFilterName}
                      checked={filter === value}
                      onChange={() => setFilter(value)}
                    />
                    <span>
                      {label} <small>{counts[value]}</small>
                    </span>
                  </label>
                ))}
              </div>
              <select
                aria-label="Filter by job"
                className="console-job-filter"
                value={jobFilter}
                onChange={(e) => setJobFilter(e.target.value)}
              >
                <option value="">All jobs</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.kind} {j.slideId ?? ''} ({j.id})
                  </option>
                ))}
              </select>
            </div>
            {visibleLogs.length === 0 ? (
              <div className="console-empty">
                <EmptyState
                  title="No log output"
                  detail={
                    logs.length
                      ? 'No lines match the current filters.'
                      : 'Build output will appear here.'
                  }
                />
              </div>
            ) : (
              <ol className="console-log">
                {visibleLogs.map((l) => {
                  const lv = logLevel(l)
                  return (
                    <li key={l.id} data-level={lv}>
                      <span className="console-level">{lv.toUpperCase()}</span>
                      <span className="console-line">{l.line}</span>
                    </li>
                  )
                })}
              </ol>
            )}
          </>
        ) : null}

        {current === 'problems' ? (
          diagnostics.length === 0 ? (
            <div className="console-empty">
              <EmptyState title="No problems" detail="Diagnostics are clear." />
            </div>
          ) : (
            <ul className="console-list">
              {diagnostics.map((d) => {
                const jumpable = Boolean(d.file) && Boolean(onJumpToProblem)
                const Icon = severityIcons[d.severity]
                return (
                  <li key={d.id} className="console-problem-row">
                    <button
                      type="button"
                      className="console-problem"
                      data-severity={d.severity}
                      disabled={!jumpable}
                      onClick={() => onJumpToProblem?.(d)}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span className="sr-only">{d.severity}: </span>
                      <span className="console-message">{d.message}</span>
                      <span className="console-source">{d.source}</span>
                      {d.file ? (
                        <span className="console-location">
                          {d.file}
                          {d.line
                            ? `:${d.line}${d.column ? `:${d.column}` : ''}`
                            : ''}
                        </span>
                      ) : null}
                    </button>
                    {onFixProblem && canFixProblem?.(d) ? (
                      <Button size="small" onClick={() => onFixProblem(d)}>
                        Fix this error
                      </Button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )
        ) : null}

        {current === 'jobs' ? (
          jobs.length === 0 ? (
            <div className="console-empty">
              <EmptyState
                title="No jobs"
                detail="Builds and renders show here."
              />
            </div>
          ) : (
            <ul className="console-list">
              {jobs.map((j) => (
                <li key={j.id} className="console-job" data-status={j.status}>
                  <span className="console-job-name">
                    {j.status === 'running' ? (
                      <LoaderCircle
                        size={13}
                        className="console-spin"
                        aria-hidden="true"
                      />
                    ) : null}
                    <strong>{j.kind}</strong>
                    <span>
                      {[j.slideId, j.quality].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="console-timing">{jobTiming(j)}</span>
                  <progress
                    value={j.progress}
                    max={1}
                    aria-label={`Progress for ${j.id}`}
                  />
                  <span className="console-percent" aria-hidden="true">
                    {Math.round(j.progress * 100)}%
                  </span>
                  <Badge
                    tone={
                      j.status === 'succeeded'
                        ? 'complete'
                        : j.status === 'failed'
                          ? 'failed'
                          : j.status === 'running'
                            ? 'building'
                            : 'muted'
                    }
                  >
                    {j.status}
                  </Badge>
                  <span className="console-job-action">
                    {active(j) ? (
                      <Button
                        size="small"
                        tone="danger"
                        disabled={!onCancelJob}
                        onClick={() => onCancelJob?.(j.id)}
                      >
                        <Square size={10} aria-hidden="true" />
                        Cancel
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : null}

        {current === 'toolchain' ? (
          toolchainError ? (
            <div
              role="alert"
              className="surface-banner console-note"
              data-tone="error"
            >
              <CircleX size={14} aria-hidden="true" />
              Toolchain status unavailable: {toolchainError}
            </div>
          ) : !toolchain ? (
            <div role="status" className="surface-banner console-note">
              <LoaderCircle
                size={14}
                className="console-spin"
                aria-hidden="true"
              />
              Checking toolchain…
            </div>
          ) : (
            <>
              {toolchain.builderMode === 'mock' ? (
                <div
                  role="note"
                  className="surface-banner console-note"
                  data-tone="warn"
                >
                  <AlertTriangle size={14} aria-hidden="true" />
                  Mock builder: output is simulated, not compiled by the real
                  toolchain.
                </div>
              ) : null}
              <ul className="console-tools">
                {toolEntries(toolchain.tools).map(([name, t]) => (
                  <li key={name} data-found={t.found || undefined}>
                    <strong>{name}</strong>
                    <Badge tone={t.found ? 'complete' : 'failed'}>
                      {t.found ? 'Found' : 'Missing'}
                    </Badge>
                    <span
                      className="console-tool-detail"
                      title={t.found ? (t.path ?? undefined) : undefined}
                    >
                      {t.found
                        ? `${t.version ?? 'unknown version'} · ${t.path ?? ''}`
                        : 'Not installed'}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )
        ) : null}
      </Tabs>
    </section>
  )
}
