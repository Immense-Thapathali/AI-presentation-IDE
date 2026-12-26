import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import {
  api,
  apiMode,
  type Diagnostic,
  type ExportOptions,
  type SlideSummary,
  type SlideType,
  type VideoQuality,
} from '../api'
import { useWorkspace } from '../hooks/useWorkspace'
import { navigate } from '../routing'
import { Badge, Button, IconButton, Skeleton, SplitPane, Toast } from '../ui'
import { SourceExplorer, isDirty, useSourceWorkspace } from '../features/source'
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
  type WorkspaceCommand,
} from '../features/commands'
import { PresentPreflight } from '../features/presenter/PresentPreflight'
import paperOsMark from '../../Assets/paperos-mark.svg'
import './workspace.css'

const SourceEditor = lazy(async () => ({
  default: (await import('../features/source/SourceEditor')).SourceEditor,
}))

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
  const view = settings.view
  const setView = (view: ViewPreset) => settingsStore.update({ view })
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('log')
  const [dialog, setDialog] = useState<CommandDialog>(null)
  const [preflight, setPreflight] = useState(false)
  const [creating, setCreating] = useState<SlideType | null>(null)
  const [deleting, setDeleting] = useState<SlideSummary | null>(null)
  const [notice, setNotice] = useState('')
  const [previewStep, setPreviewStep] = useState<{
    key: string
    page: number
  }>()
  const busy = jobs.some(
    (job) => job.status === 'queued' || job.status === 'running',
  )
  const dirty = Object.values(source.buffers).some(isDirty)
  const modalOpen = preflight || creating !== null || deleting !== null
  const actionPending = useRef(false)
  const selected =
    project?.slides.find((slide) => slide.id === selectedId) ?? null
  const { checking, outputs } = useBuildOutputs(
    loading ? null : (project?.manifest ?? null),
    selected && view !== 'code' ? [selected] : [],
    jobs,
  )
  const output = selected ? (outputs.get(selected.id) ?? null) : null
  const pdfOutput =
    output && output !== 'unavailable' && output.type === 'text' ? output : null
  const pdfKey = `${selectedId}:${pdfOutput?.version}`
  const pdfPage = previewStep?.key === pdfKey ? previewStep.page : 1
  const setPdfPage = (page: number) => setPreviewStep({ key: pdfKey, page })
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

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const build = useCallback(
    (id: string | null) => {
      if (busy || buildUnavailable || actionPending.current || !project) return
      if (dirty) {
        setNotice('Save your changes before building.')
        return
      }
      actionPending.current = true
      setConsoleTab('jobs')
      void run(() => (id ? api.buildSlide(id) : api.buildAll())).finally(() => {
        actionPending.current = false
      })
    },
    [buildUnavailable, busy, dirty, project, run],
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
        modalOpen
      )
        return
      event.preventDefault()
      event.stopPropagation()
      build(selectedId)
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [build, dialog, modalOpen, selectedId])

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

  function toggleTheme() {
    settingsStore.update({
      theme: resolveTheme(settings.theme) === 'paper' ? 'graphite' : 'paper',
    })
  }

  function openWelcome() {
    if (!dirty || window.confirm('Leave the workspace with unsaved edits?'))
      navigate('/')
  }

  function verifyVideo(id: string, verified: boolean) {
    void run(async () => {
      const result = await api.verifyVideo(id, verified)
      setNotice(
        result.verified
          ? 'Video marked verified.'
          : 'Video verification cleared.',
      )
    })
  }

  function renderVideo(id: string, quality: VideoQuality) {
    if (dirty) {
      setNotice('Save your changes before rendering.')
      return
    }
    setConsoleTab('jobs')
    void run(() => api.renderVideo(id, quality))
  }

  function cancelJob(id: string) {
    void run(() => api.cancelJob(id))
  }

  const editor = (
    <Suspense fallback={<Skeleton />}>
      <SourceEditor />
    </Suspense>
  )
  const preview = (
    <div className="studio-preview">
      <PreviewPane
        slide={selected}
        output={output}
        checkingOutput={checking}
        page={pdfPage}
        onPageChange={setPdfPage}
        busy={busy || buildUnavailable}
        diagnosticCount={selectedId ? diagnostics[selectedId]?.length : 0}
        resolveArtifact={(id, file) => api.artifactUrl(id, file)}
        onShowDiagnostics={() => setConsoleTab('problems')}
        onBuild={(id) => build(id)}
        onRenderVideo={renderVideo}
        onVerifyVideo={verifyVideo}
      />
      {output && output !== 'unavailable' && output.type === 'video' && (
        <VideoCaption key={selectedId} slide={selected} />
      )}
    </div>
  )
  const openPresentation = () => setPreflight(true)
  const selectedIndex =
    project?.slides.findIndex((slide) => slide.id === selectedId) ?? -1
  const extras: WorkspaceCommand[] = [
    {
      id: 'welcome',
      title: 'Open project from Welcome',
      group: 'File',
      run: openWelcome,
    },
    { id: 'theme', title: 'Toggle theme', group: 'View', run: toggleTheme },
    {
      id: 'autosave',
      title: settings.autosave ? 'Disable autosave' : 'Enable autosave',
      group: 'Source',
      run: () => settingsStore.update({ autosave: !settings.autosave }),
    },
    {
      id: 'new-video',
      title: 'New video slide',
      group: 'Slides',
      disabled: !project,
      run: () => setCreating('video'),
    },
    {
      id: 'save-all',
      title: 'Save all sources',
      group: 'Source',
      disabled: !dirty,
      run: () => {
        void source.saveAll()
      },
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
      disabled: selectedIndex <= 0,
      run: () => {
        if (selectedId) void source.moveSlide(selectedId, -1)
      },
    },
    {
      id: 'move-down',
      title: 'Move slide down',
      group: 'Source',
      disabled:
        selectedIndex < 0 || selectedIndex >= (project?.slides.length ?? 0) - 1,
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
    {
      id: 'build-log',
      title: 'Show build log',
      group: 'Build',
      run: () => setConsoleTab('log'),
    },
    {
      id: 'toolchain',
      title: 'Show toolchain',
      group: 'Build',
      run: () => setConsoleTab('toolchain'),
    },
    ...jobs
      .filter((job) => job.status === 'queued' || job.status === 'running')
      .map((job): WorkspaceCommand => ({
        id: `cancel-${job.id}`,
        title: `Cancel ${job.kind.replaceAll('-', ' ')}${job.slideId ? ` · ${job.slideId}` : ''}`,
        group: 'Build',
        run: () => cancelJob(job.id),
      })),
  ]
  if (pdfOutput) {
    extras.push(
      {
        id: 'previous-overlay',
        title: 'Previous PDF overlay page',
        group: 'View',
        disabled: pdfPage <= 1,
        run: () => setPdfPage(pdfPage - 1),
      },
      {
        id: 'next-overlay',
        title: 'Next PDF overlay page',
        group: 'View',
        disabled: pdfPage >= pdfOutput.pageCount,
        run: () => setPdfPage(pdfPage + 1),
      },
    )
  }
  if (
    selected?.type === 'video' &&
    output &&
    output !== 'unavailable' &&
    output.type === 'video'
  ) {
    const ready = selected.status === 'ready' && !busy && !buildUnavailable
    extras.push(
      {
        id: 'verify-video',
        title: selected.verified
          ? 'Clear video verification'
          : 'Mark video verified',
        group: 'Build',
        disabled: !ready,
        run: () => verifyVideo(selected.id, !selected.verified),
      },
      {
        id: 'render-final',
        title: 'Render final video quality',
        group: 'Build',
        disabled: !ready || !selected.verified || output.quality === 'high',
        run: () => renderVideo(selected.id, 'high'),
      },
    )
  }

  return (
    <div className="app-shell slideforge-studio">
      <header className="topbar studio-bar">
        <a
          className="brand"
          href="/"
          aria-label="Paper OS Slide home"
          onClick={(event) => {
            if (
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey ||
              event.altKey
            )
              return
            event.preventDefault()
            openWelcome()
          }}
        >
          <img className="brand-mark" src={paperOsMark} alt="" />
        </a>
        <div className="project-title">
          <strong>{project?.manifest.title ?? 'Slide'}</strong>
          <small>
            {loadedPath ? `Paper OS · ${loadedPath}` : 'Paper OS · Slide'}
          </small>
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
          <Button size="small" onClick={toggleTheme}>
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
          <IconButton
            label="Command palette"
            onClick={() => setDialog('palette')}
          >
            <Search size={14} aria-hidden="true" />
          </IconButton>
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
          onCancelJob={cancelJob}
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
        shortcutsBlocked={modalOpen}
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
