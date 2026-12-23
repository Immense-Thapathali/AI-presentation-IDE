import { useId, useMemo, useState, type CSSProperties } from 'react'
import type { Diagnostic, Health, Job } from '../../api/types'
import { Badge, Button, EmptyState, Tabs } from '../../ui'
import { logLevel, type ConsoleLogLine, type LogLevel } from './logLevel'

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
}

const mono: CSSProperties = { fontFamily: 'var(--font-mono)', fontSize: 12 }
const row: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-2)',
  padding: 'var(--space-1) var(--space-3)',
  borderBottom: '1px solid var(--border-hairline)',
}
const levelColor: Record<LogLevel, string> = {
  info: 'var(--text-2)',
  warn: 'var(--warn)',
  error: 'var(--error)',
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
const active = (j: Job) => j.status === 'queued' || j.status === 'running'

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

  const visibleLogs = useMemo(
    () =>
      logs.filter(
        (l) =>
          (filter === 'all' || logLevel(l) === filter) &&
          (!jobFilter || l.jobId === jobFilter),
      ),
    [logs, filter, jobFilter],
  )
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
    <section
      aria-label="Build console"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        background: 'var(--bg-panel)',
      }}
    >
      <Tabs
        items={items}
        value={current}
        onChange={select}
        label="Console"
        focusPanel={current !== 'log'}
        panelStyle={{ flex: 1, minHeight: 0, overflow: 'auto' }}
      >
        {current === 'log' ? (
          <>
            <div style={row}>
              <div className="tabs" role="radiogroup" aria-label="Log level">
                {logFilters.map(({ value, label }) => (
                  <label key={value} className="log-level-filter">
                    <input
                      className="sr-only"
                      type="radio"
                      name={logFilterName}
                      checked={filter === value}
                      onChange={() => setFilter(value)}
                    />
                    <span>{label}</span>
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
              <EmptyState
                title="No log output"
                detail={
                  logs.length
                    ? 'No lines match the current filters.'
                    : 'Build output will appear here.'
                }
              />
            ) : (
              <ol style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                {visibleLogs.map((l) => {
                  const lv = logLevel(l)
                  return (
                    <li
                      key={l.id}
                      style={{ ...mono, ...row, color: levelColor[lv] }}
                    >
                      <span style={{ width: 44 }}>{lv.toUpperCase()}</span>
                      <span style={{ whiteSpace: 'pre-wrap' }}>{l.line}</span>
                    </li>
                  )
                })}
              </ol>
            )}
          </>
        ) : null}

        {current === 'problems' ? (
          diagnostics.length === 0 ? (
            <EmptyState title="No problems" detail="Diagnostics are clear." />
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {diagnostics.map((d) => {
                const jumpable = Boolean(d.file) && Boolean(onJumpToProblem)
                return (
                  <li key={d.id}>
                    <button
                      type="button"
                      disabled={!jumpable}
                      onClick={() => onJumpToProblem?.(d)}
                      style={{
                        ...row,
                        width: '100%',
                        textAlign: 'left',
                        background: 'none',
                        border: 0,
                        color: 'var(--text-1)',
                        cursor: jumpable ? 'pointer' : 'default',
                      }}
                    >
                      <span
                        style={{
                          color:
                            d.severity === 'error'
                              ? 'var(--error)'
                              : d.severity === 'warning'
                                ? 'var(--warn)'
                                : 'var(--text-3)',
                          width: 56,
                        }}
                      >
                        {d.severity}
                      </span>
                      <span style={{ flex: 1 }}>{d.message}</span>
                      <span style={{ ...mono, color: 'var(--text-3)' }}>
                        {d.source}
                        {d.file
                          ? ` · ${d.file}${d.line ? `:${d.line}${d.column ? `:${d.column}` : ''}` : ''}`
                          : ''}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )
        ) : null}

        {current === 'jobs' ? (
          jobs.length === 0 ? (
            <EmptyState
              title="No jobs"
              detail="Builds and renders show here."
            />
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {jobs.map((j) => (
                <li key={j.id} style={row}>
                  <span style={{ flex: 1 }}>
                    {j.kind}
                    {j.slideId ? ` · ${j.slideId}` : ''}
                    {j.quality ? ` · ${j.quality}` : ''}
                  </span>
                  <progress
                    value={j.progress}
                    max={1}
                    aria-label={`Progress for ${j.id}`}
                  />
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
                  {active(j) ? (
                    <Button
                      size="small"
                      tone="danger"
                      disabled={!onCancelJob}
                      onClick={() => onCancelJob?.(j.id)}
                    >
                      Cancel
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        ) : null}

        {current === 'toolchain' ? (
          toolchainError ? (
            <div role="alert" style={{ ...row, color: 'var(--error)' }}>
              Toolchain status unavailable: {toolchainError}
            </div>
          ) : !toolchain ? (
            <div role="status" style={{ ...row, color: 'var(--text-3)' }}>
              Checking toolchain…
            </div>
          ) : (
            <>
              {toolchain.builderMode === 'mock' ? (
                <div
                  role="note"
                  style={{
                    ...row,
                    background: 'var(--warn-tint)',
                    color: 'var(--warn)',
                  }}
                >
                  Mock builder: output is simulated, not compiled by the real
                  toolchain.
                </div>
              ) : null}
              <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                {Object.entries(toolchain.tools).map(([name, t]) => (
                  <li key={name} style={row}>
                    <strong style={{ width: 72 }}>{name}</strong>
                    <Badge tone={t.found ? 'complete' : 'failed'}>
                      {t.found ? 'Found' : 'Missing'}
                    </Badge>
                    <span style={{ ...mono, color: 'var(--text-2)' }}>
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
