import { useCallback, useEffect, useRef, useState } from 'react'
import {
  api,
  apiMode,
  type Diagnostic,
  type ExportOptions,
  type SlideSummary,
  type SlideType,
} from '../api'
import { useWorkspace } from '../hooks/useWorkspace'
import { navigate } from '../routing'
import { Badge, Button, Skeleton, SplitPane, Toast } from '../ui'
import {
  SourceEditor,
  SourceExplorer,
  isDirty,
  useSourceWorkspace,
} from '../features/source'
import { useSourceSession } from '../features/source/useSourceWorkspace'
import { BuildConsole, PreviewPane, type ConsoleTab } from '../features/output'
import { useBuildOutputs } from '../features/output/useBuildOutputs'
import {
  CommandSurface,
  resolveTheme,
  settingsStore,
  useSettings,
  type CommandDialog,
  type ExportStatus,
  type ViewPreset,
} from '../features/commands'
import { PresentPreflight } from '../features/presenter/PresentPreflight'
import './workspace.css'

function VideoCaption({ slide }: { slide: SlideSummary | null }) {
  const [caption, setCaption] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    if (slide?.type !== 'video') return
    let current = true
    void api.readFile(`slides/${slide.id}/slide.json`).then(
      (file) => {
        if (!current) return
        try {
          const details: unknown = JSON.parse(file.content)
          setCaption(
            details &&
              typeof details === 'object' &&
              'caption' in details &&
              typeof details.caption === 'string'
              ? details.caption
              : '',
          )
          setError(false)
        } catch {
          setError(true)
        }
      },
      () => {
        if (current) setError(true)
      },
    )
    return () => {
      current = false
    }
  }, [slide])
  return error ? (
    <p role="status">Video caption unavailable.</p>
  ) : caption ? (
    <p className="studio-caption">{caption}</p>
  ) : null
}

export function Workspace() {
  const {
    health,
    project,
    selectedId,
    jobs,
    logs,
    diagnostics,
    buildUnavailable,
    error,
    eventError,
    loading,
    loadedPath,
    load,
    run,
    clearError,
  } = useWorkspace()
  const source = useSourceWorkspace()
  useSourceSession()
  const { setAutosave } = source
  const { settings } = useSettings()
  const [view, setView] = useState<ViewPreset>('split')
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('log')
  const [dialog, setDialog] = useState<CommandDialog>(null)
  const [preflight, setPreflight] = useState(false)
  const [creating, setCreating] = useState<SlideType | null>(null)
  const [deleting, setDeleting] = useState<SlideSummary | null>(null)
  const [notice, setNotice] = useState('')
  const busy = jobs.some(
    (job) => job.status === 'queued' || job.status === 'running',
  )
  const actionPending = useRef(false)
  const selected =
    project?.slides.find((slide) => slide.id === selectedId) ?? null
  const { checking, outputs } = useBuildOutputs(
    loading ? null : (project?.manifest ?? null),
    selected && view !== 'code' ? [selected] : [],
    jobs,
  )
  const output = selected ? (outputs.get(selected.id) ?? null) : null
  const latestExport = jobs.find((job) => job.kind === 'export-pdf')
  const exportStatus: ExportStatus | undefined = latestExport
    ? {
        state:
          latestExport.status === 'queued' ? 'running' : latestExport.status,
        ...(latestExport.status === 'succeeded' && {
          downloadUrl: api.latestExportUrl(),
          message:
            apiMode === 'mock'
              ? 'Mock handout ready. Contains labelled placeholders, not rendered slides.'
              : 'Handout ready.',
        }),
      }
    : undefined
  const mock = apiMode === 'mock' || health?.builderMode === 'mock'

  useEffect(() => {
    if (!project && !loading && !error) void load()
  }, [error, load, loading, project])

  useEffect(() => {
    setAutosave(settings.autosave)
  }, [settings.autosave, setAutosave])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const build = useCallback(
    (id: string | null) => {
      if (busy || buildUnavailable || actionPending.current || !project) return
      if (Object.values(source.buffers).some(isDirty)) {
        setNotice('Save your changes before building.')
        return
      }
      actionPending.current = true
      setConsoleTab('jobs')
      void run(() => (id ? api.buildSlide(id) : api.buildAll())).finally(() => {
        actionPending.current = false
      })
    },
    [buildUnavailable, busy, project, run, source.buffers],
  )
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.altKey ||
        event.key !== 'Enter' ||
        (!event.ctrlKey && !event.metaKey) ||
        !selectedId ||
        dialog ||
        preflight
      )
        return
      event.preventDefault()
      event.stopPropagation()
      build(selectedId)
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [build, dialog, preflight, selectedId])

  function jump(problem: Diagnostic) {
    if (!problem.file) return
    if (view === 'preview') setView('split')
    void source.jumpTo({ path: problem.file, line: problem.line ?? undefined })
  }

  async function exportPdf(options: ExportOptions) {
    if (busy)
      throw new Error('Wait for the current job to finish or cancel it.')
    const job = await api.exportPdf(options)
    setConsoleTab('jobs')
    return { jobId: job.id }
  }

  const editor = <SourceEditor />
  const preview = (
    <div className="studio-preview">
      <PreviewPane
        slide={selected}
        output={output}
        checkingOutput={checking}
        busy={busy || buildUnavailable}
        diagnosticCount={selectedId ? diagnostics[selectedId]?.length : 0}
        resolveArtifact={(id, file) => api.artifactUrl(id, file)}
        onShowDiagnostics={() => setConsoleTab('problems')}
        onBuild={(id) => build(id)}
        onRenderVideo={(id, quality) => {
          if (Object.values(source.buffers).some(isDirty)) {
            setNotice('Save your changes before rendering.')
            return
          }
          setConsoleTab('jobs')
          void run(() => api.renderVideo(id, quality))
        }}
        onVerifyVideo={(id, verified) =>
          void run(async () => {
            const result = await api.verifyVideo(id, verified)
            setNotice(
              result.verified
                ? 'Video marked verified.'
                : 'Video verification cleared.',
            )
          })
        }
      />
      {output && output !== 'unavailable' && output.type === 'video' && (
        <VideoCaption key={selectedId} slide={selected} />
      )}
    </div>
  )
  const openPresentation = () => setPreflight(true)
  const extras = [
    {
      id: 'new-video',
      title: 'New video slide',
      group: 'Slides',
      disabled: !project,
      run: () => setCreating('video'),
    },
    {
      id: 'save',
      title: 'Save source',
      group: 'Source',
      shortcut: 'Ctrl/⌘+S',
      disabled: !source.activePath,
      run: () => {
        void source.save()
      },
    },
    {
      id: 'move-up',
      title: 'Move slide up',
      group: 'Source',
      disabled: !selectedId,
      run: () => {
        if (selectedId) void source.moveSlide(selectedId, -1)
      },
    },
    {
      id: 'move-down',
      title: 'Move slide down',
      group: 'Source',
      disabled: !selectedId,
      run: () => {
        if (selectedId) void source.moveSlide(selectedId, 1)
      },
    },
    {
      id: 'problems',
      title: 'Show problems',
      group: 'Build',
      run: () => setConsoleTab('problems'),
    },
    {
      id: 'jobs',
      title: 'Show jobs',
      group: 'Build',
      run: () => setConsoleTab('jobs'),
    },
  ]

  return (
    <div className="app-shell slideforge-studio">
      <header className="topbar studio-bar">
        <a
          className="brand"
          href="/"
          aria-label="SlideForge home"
          onClick={(event) => {
            if (
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey ||
              event.altKey
            )
              return
            event.preventDefault()
            if (
              !Object.values(source.buffers).some(isDirty) ||
              window.confirm('Leave the workspace with unsaved edits?')
            )
              navigate('/')
          }}
        >
          <span className="brand-mark" aria-hidden="true">
            SF
          </span>
        </a>
        <div className="project-title">
          <strong>{project?.manifest.title ?? 'SlideForge workspace'}</strong>
          <small>{loadedPath}</small>
        </div>
        <span role="status">
          <Badge tone={mock ? 'warning' : 'muted'}>
            {apiMode === 'mock'
              ? 'MOCK API · NO REAL RENDER'
              : health?.builderMode === 'mock'
                ? 'LIVE API · MOCK BUILDER'
                : health
                  ? 'LIVE API'
                  : 'CHECKING API'}
          </Badge>
        </span>
        <span className="studio-build-status" role="status">
          {busy ? 'Job active' : (selected?.status.replace('-', ' ') ?? 'Idle')}
        </span>
        <nav aria-label="Workspace controls" className="studio-actions">
          <Button
            size="small"
            tone="primary"
            disabled={!selectedId || busy || buildUnavailable}
            onClick={() => build(selectedId)}
          >
            Build slide
          </Button>
          <Button
            size="small"
            disabled={
              !project || !project.slides.length || busy || buildUnavailable
            }
            onClick={() => build(null)}
          >
            Build all
          </Button>
          <select
            aria-label="View preset"
            value={view}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'split' || value === 'code' || value === 'preview')
                setView(value)
            }}
          >
            <option value="split">Split</option>
            <option value="code">Code only</option>
            <option value="preview">Preview only</option>
          </select>
          <Button
            size="small"
            onClick={() =>
              settingsStore.update({
                theme:
                  resolveTheme(settings.theme) === 'paper'
                    ? 'graphite'
                    : 'paper',
              })
            }
          >
            Theme
          </Button>
          <Button
            size="small"
            onClick={() => setDialog('export')}
            disabled={!project || buildUnavailable}
          >
            Export
          </Button>
          <Button size="small" onClick={() => setDialog('settings')}>
            Settings
          </Button>
          <Button
            size="small"
            tone="primary"
            onClick={openPresentation}
            disabled={!project}
          >
            Present
          </Button>
        </nav>
      </header>
      {error && (
        <div className="error-banner" role="alert">
          {error}
          <Button
            size="small"
            onClick={() =>
              project ? clearError() : void load(loadedPath ?? undefined)
            }
          >
            {project ? 'Dismiss' : 'Retry'}
          </Button>
        </div>
      )}
      {eventError && (
        <div className="error-banner" role="status">
          {eventError}
        </div>
      )}
      {buildUnavailable && (
        <div className="error-banner" role="status">
          This backend supports project editing, but not builds, video renders,
          or exports yet.
        </div>
      )}
      <main className="workspace studio-workspace" aria-label="Workspace">
        {loading && !project ? (
          <Skeleton />
        ) : (
          <SplitPane
            key={view}
            left={
              <SourceExplorer
                creating={creating}
                onCreateChange={setCreating}
                deleting={deleting}
                onDeleteChange={setDeleting}
              />
            }
            middle={view === 'preview' ? preview : editor}
            right={view === 'split' ? preview : undefined}
          />
        )}
      </main>
      <div className="studio-console">
        <BuildConsole
          jobs={jobs}
          logs={logs.map((log, idx) => ({ ...log, id: `${idx}:${log.jobId}` }))}
          diagnostics={Object.values(diagnostics).flat()}
          toolchain={health}
          tab={consoleTab}
          onTabChange={setConsoleTab}
          onCancelJob={(id) => void run(() => api.cancelJob(id))}
          onJumpToProblem={jump}
        />
      </div>
      <footer className="instrument-statusbar" aria-label="Workspace status">
        <span>{apiMode === 'mock' ? 'Mock API' : 'Live API'}</span>
        <span>{project?.slides.length ?? 0} slides</span>
        <span>{loadedPath ?? (project ? 'Open project' : 'No project')}</span>
        <span className="status-spacer" />
        <span>
          {selected ? `${selected.type} · ${selected.status}` : 'No selection'}
        </span>
        {mock && <span>Mock · no render</span>}
      </footer>
      {notice && <Toast message={notice} />}
      <CommandSurface
        actions={{
          buildSlide:
            selectedId && !busy && !buildUnavailable
              ? () => build(selectedId)
              : undefined,
          buildAll:
            project?.slides.length && !busy && !buildUnavailable
              ? () => build(null)
              : undefined,
          duplicateSlide: selectedId
            ? () => {
                void source.duplicateSlide(selectedId)
              }
            : undefined,
          newSlide: project ? () => setCreating('text') : undefined,
          deleteSlide: selected ? () => setDeleting(selected) : undefined,
          setView,
          present: project ? openPresentation : undefined,
        }}
        dialog={dialog}
        apiMode={apiMode}
        onDialogChange={setDialog}
        exportStatus={exportStatus}
        onExport={project && !buildUnavailable ? exportPdf : undefined}
        extraCommands={extras}
      />
      {preflight && (
        <PresentPreflight
          open
          project={loading ? null : project}
          jobs={jobs}
          onClose={() => setPreflight(false)}
          onStart={() => navigate('/present')}
        />
      )}
    </div>
  )
}
