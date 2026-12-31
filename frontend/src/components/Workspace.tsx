import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  BetweenHorizontalStart,
  Copy,
  Download,
  Hammer,
  ImagePlus,
  Layers,
  Moon,
  FolderOpen,
  PanelBottom,
  Play,
  Save,
  Search,
  Settings,
  Sparkles,
  SquarePlus,
  Sun,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
} from 'react-resizable-panels'
import {
  api,
  apiMode,
  type Diagnostic,
  type ExportOptions,
  type Health,
  type PagePoint,
  type ProjectManifest,
  type SlideSummary,
  type SlideType,
  type VideoQuality,
} from '../api'
import { useWorkspace } from '../hooks/useWorkspace'
import { navigate } from '../routing'
import { RibbonButton, RibbonGroup, ViewSwitch } from './Ribbon'
import {
  Badge,
  BrandMark,
  Button,
  Dialog,
  IconButton,
  Kbd,
  Skeleton,
  SplitPane,
  Toast,
  Tooltip,
} from '../ui'
import { SourceExplorer, isDirty, useSourceWorkspace } from '../features/source'
import { useSourceSession } from '../features/source/useSourceWorkspace'
import type { SourceEditorHandle } from '../features/source/SourceEditor'
import { imageSource } from '../features/source/assetSource'
import { SlideLayoutSelect } from '../features/source/SlideLayoutSelect'
import {
  isSlideLayout,
  snippetSource,
} from '../../../backend/src/engines/layouts'
import {
  deckCompiler,
  deckEngine,
  ENGINES,
  LATEX_COMPILERS,
} from '../features/engines'
import {
  openDocument,
  saveDocument,
  useDocumentStore,
} from '../features/documents/session'
import { BuildConsole, PreviewPane, type ConsoleTab } from '../features/output'
import { AiPanel } from '../features/ai/AiPanel'
import { fixPrompt, useAiStore } from '../features/ai/store'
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
import './workspace.css'

const SourceEditor = lazy(async () => ({
  default: (await import('../features/source/SourceEditor')).SourceEditor,
}))

const modKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

const statusText: Record<SlideSummary['status'], string> = {
  'never-built': 'Never built',
  stale: 'Stale',
  building: 'Building',
  ready: 'Ready',
  failed: 'Failed',
}

function WorkspaceSkeleton() {
  return (
    <div className="workspace-skeleton" role="status">
      <span className="sr-only">Loading project…</span>
      <div className="workspace-skeleton-rail" aria-hidden="true">
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </div>
      <div className="workspace-skeleton-stage" aria-hidden="true">
        <Skeleton />
      </div>
    </div>
  )
}

function DeckEngineBadge({
  manifest,
  health,
}: {
  manifest: ProjectManifest
  health: Health | null
}) {
  const engine = ENGINES[deckEngine(manifest)].label
  const compiler = deckCompiler(manifest)
  const tool = compiler && health?.tools.latexCompilers?.[compiler]
  const unavailable = tool && tool.state !== 'ready' ? tool.state : null
  const label = compiler
    ? `${engine} · ${LATEX_COMPILERS[compiler].label}`
    : engine
  const title =
    compiler && unavailable
      ? `${LATEX_COMPILERS[compiler].label} is ${unavailable} on this toolchain. Builds may fail.`
      : 'Slide engine, set when the project was created'
  return (
    <span
      className="status-segment"
      data-testid="deck-engine"
      data-warning={unavailable ? true : undefined}
      title={title}
    >
      {unavailable && <TriangleAlert size={12} role="img" aria-label={title} />}
      {label}
    </span>
  )
}

function VideoCaption({ slide }: { slide: SlideSummary | null }) {
  const [caption, setCaption] = useState('')
  const [autoplay, setAutoplay] = useState<'inherit' | 'on' | 'off'>('inherit')
  const [volume, setVolume] = useState(1)
  const [error, setError] = useState(false)
  const [saveError, setSaveError] = useState('')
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
          setAutoplay(
            details &&
              typeof details === 'object' &&
              'autoplay' in details &&
              typeof details.autoplay === 'boolean'
              ? details.autoplay
                ? 'on'
                : 'off'
              : 'inherit',
          )
          setVolume(
            details &&
              typeof details === 'object' &&
              'volume' in details &&
              typeof details.volume === 'number' &&
              details.volume >= 0 &&
              details.volume <= 1
              ? details.volume
              : 1,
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
  ) : (
    <div className="studio-video-settings">
      {caption ? <p className="studio-caption">{caption}</p> : null}
      {slide?.type === 'video' ? (
        <div
          className="studio-playback-controls"
          role="group"
          aria-label="Video playback settings"
        >
          <label>
            Autoplay
            <select
              value={autoplay}
              onChange={(event) => {
                const value = event.target.value as 'inherit' | 'on' | 'off'
                setAutoplay(value)
                void api
                  .updateSlide(slide.id, {
                    autoplay: value === 'inherit' ? null : value === 'on',
                  })
                  .then(() => setSaveError(''))
                  .catch((caught: unknown) =>
                    setSaveError(
                      caught instanceof Error
                        ? caught.message
                        : 'Could not save the autoplay preference.',
                    ),
                  )
              }}
            >
              <option value="inherit">Use presentation setting</option>
              <option value="on">Always autoplay</option>
              <option value="off">Never autoplay</option>
            </select>
          </label>
          <label>
            Volume {Math.round(volume * 100)}%
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={volume}
              onChange={(event) => {
                const next = Number(event.target.value)
                setVolume(next)
              }}
              onPointerUp={() => {
                void api
                  .updateSlide(slide.id, { volume })
                  .then(() => setSaveError(''))
                  .catch((caught: unknown) =>
                    setSaveError(
                      caught instanceof Error
                        ? caught.message
                        : 'Could not save the video volume.',
                    ),
                  )
              }}
              onKeyUp={() => {
                void api
                  .updateSlide(slide.id, { volume })
                  .catch((caught: unknown) =>
                    setSaveError(
                      caught instanceof Error
                        ? caught.message
                        : 'Could not save the video volume.',
                    ),
                  )
              }}
            />
          </label>
        </div>
      ) : null}
      {saveError ? (
        <p role="alert" className="surface-banner" data-tone="error">
          {saveError}
        </p>
      ) : null}
    </div>
  )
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
    projectEpoch,
    load,
    run,
    clearError,
  } = useWorkspace()
  const source = useSourceWorkspace()
  const sourceEditor = useRef<SourceEditorHandle>(null)
  const pickImage = useCallback(() => sourceEditor.current?.pickImage(), [])
  const {
    info: document,
    busy: documentBusy,
    error: documentError,
  } = useDocumentStore()
  useSourceSession()
  const { setAutosave } = source
  const { settings } = useSettings()
  const view = settings.view
  const setView = (view: ViewPreset) => settingsStore.update({ view })
  const { consoleOpen } = settings
  const consoleLayout = useDefaultLayout({
    id: 'slideforge.layout.console',
    panelIds: consoleOpen ? ['main', 'console'] : ['main'],
    storage: localStorage,
  })
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('log')
  const aiOpen = useAiStore((s) => s.open)
  const toggleAi = () =>
    aiOpen ? useAiStore.getState().close() : useAiStore.getState().show()
  const [dialog, setDialog] = useState<CommandDialog>(null)
  const [snippetOpen, setSnippetOpen] = useState(false)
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
  const modalOpen =
    preflight || snippetOpen || creating !== null || deleting !== null
  const engine = deckEngine(project?.manifest)
  const activeBuffer = source.activePath
    ? source.buffers[source.activePath]
    : undefined
  const canInsertImage =
    !loading && view !== 'preview' && !!imageSource(source.activePath)
  const canInsertSnippet =
    !!project &&
    !loading &&
    view !== 'preview' &&
    imageSource(source.activePath) === engine &&
    !!activeBuffer &&
    !activeBuffer.loading &&
    !activeBuffer.error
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
      if (
        id &&
        project.slides.find((slide) => slide.id === id)?.videoSource ===
          'imported'
      ) {
        setNotice('Imported video slides are ready without a Manim build.')
        return
      }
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
        // In the AI panel the shortcut sends the request; it must not build.
        (event.target instanceof Element &&
          event.target.closest('.ai-panel')) ||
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

  function openSource(path: string, line?: number) {
    if (view === 'preview') setView('split')
    void source.jumpTo({ path, line })
  }

  function jump(problem: Diagnostic) {
    if (problem.file) openSource(problem.file, problem.line ?? undefined)
  }

  async function locateSource(id: string, point: PagePoint) {
    try {
      const location = await api.sourceLocation(id, point)
      if (location.found && location.path)
        openSource(location.path, location.line)
      else setNotice('No source found at that spot.')
    } catch (caught) {
      setNotice(
        caught instanceof Error ? caught.message : 'Source lookup failed.',
      )
    }
  }

  const fixableSlide = (problem: Diagnostic) =>
    problem.severity !== 'info'
      ? project?.slides.find(
          (slide) => slide.id === problem.slideId && slide.type === 'text',
        )
      : undefined

  // Opens the panel with the diagnostic as the request; the user still sends it.
  function fixProblem(problem: Diagnostic) {
    const slide = fixableSlide(problem)
    if (!slide) return
    if (view === 'preview') setView('split')
    source.selectSlide(slide.id)
    useAiStore.getState().show(fixPrompt(problem))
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

  function toggleConsole() {
    settingsStore.update({ consoleOpen: !consoleOpen })
  }

  function showConsole(tab: ConsoleTab) {
    setConsoleTab(tab)
    settingsStore.update({ consoleOpen: true })
  }

  function openWelcome() {
    if (!documentBusy) navigate('/')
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
      <SourceEditor
        key={projectEpoch}
        ref={sourceEditor}
        engine={engine}
        onAssetNotice={setNotice}
      />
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
        resolveImportedVideo={(id, kind) =>
          kind === 'media'
            ? api.importedVideoUrl(id)
            : api.importedVideoPosterUrl(id)
        }
        onShowDiagnostics={() => showConsole('problems')}
        onBuild={(id) => build(id)}
        onRenderVideo={renderVideo}
        onVerifyVideo={verifyVideo}
        engine={deckEngine(project?.manifest)}
        onLocateSource={(id, point) => void locateSource(id, point)}
        onNotice={setNotice}
      />
      {selected?.videoSource === 'imported' ||
      (output && output !== 'unavailable' && output.type === 'video') ? (
        <VideoCaption key={selectedId} slide={selected} />
      ) : null}
    </div>
  )
  const openPresentation = () => setPreflight(true)
  const dark = resolveTheme(settings.theme) === 'graphite'
  const buildState = busy ? 'building' : (selected?.status ?? 'idle')
  const selectedIndex =
    project?.slides.findIndex((slide) => slide.id === selectedId) ?? -1
  const extras: WorkspaceCommand[] = [
    {
      id: 'welcome',
      title: 'Open project from Welcome',
      group: 'File',
      run: openWelcome,
    },
    ...(apiMode === 'live'
      ? ([
          {
            id: 'save-pos',
            title: 'Save presentation',
            group: 'File',
            disabled: !project || !!documentBusy,
            run: () => saveDocument(),
          },
          {
            id: 'save-as-pos',
            title: 'Save As .pos',
            group: 'File',
            disabled: !project || !!documentBusy,
            run: () => saveDocument(true),
          },
        ] satisfies WorkspaceCommand[])
      : []),
    { id: 'theme', title: 'Toggle theme', group: 'View', run: toggleTheme },
    {
      id: 'ai-assistant',
      title: aiOpen ? 'Close AI assistant' : 'Open AI assistant',
      group: 'Source',
      disabled: !project,
      run: toggleAi,
    },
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
      id: 'new-interactive',
      title: 'New interactive slide',
      group: 'Slides',
      disabled: !project,
      run: () => setCreating('interactive'),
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
      id: 'toggle-console',
      title: consoleOpen ? 'Hide console' : 'Show console',
      group: 'View',
      run: toggleConsole,
    },
    {
      id: 'problems',
      title: 'Show problems',
      group: 'Build',
      run: () => showConsole('problems'),
    },
    {
      id: 'jobs',
      title: 'Show jobs',
      group: 'Build',
      run: () => showConsole('jobs'),
    },
    {
      id: 'build-log',
      title: 'Show build log',
      group: 'Build',
      run: () => showConsole('log'),
    },
    {
      id: 'toolchain',
      title: 'Show toolchain',
      group: 'Build',
      run: () => showConsole('toolchain'),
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
        <div className="topbar-identity">
          <a
            className="brand"
            href="/"
            aria-label="Kernova Slides home"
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
            <BrandMark />
          </a>
          <div className="project-title">
            <strong>{project?.manifest.title ?? 'Slide'}</strong>
            <small title={document?.path ?? loadedPath ?? undefined}>
              {document?.path
                ? `.pos · ${document.dirty || dirty ? 'Unsaved changes' : 'Saved'}`
                : loadedPath
                  ? `Kernova Slides · ${loadedPath}`
                  : 'Kernova Slides'}
            </small>
          </div>
          <span
            className="studio-build-status"
            role="status"
            data-state={buildState}
          >
            <span className="status-dot" aria-hidden="true" />
            {busy
              ? 'Building'
              : selected
                ? statusText[selected.status]
                : 'Idle'}
          </span>
          <span className="api-mode" role="status">
            <Badge tone={mock ? 'warning' : 'muted'}>
              {apiMode === 'mock'
                ? 'Mock API · no real render'
                : health?.builderMode === 'mock'
                  ? 'Live API · mock builder'
                  : health
                    ? 'Live API'
                    : 'Checking API'}
            </Badge>
          </span>
        </div>
        <nav aria-label="Workspace controls" className="studio-actions">
          <div className="topbar-utilities">
            {apiMode === 'live' && (
              <div className="action-group document-actions">
                {window.paperOSDocuments && (
                  <Button
                    tone="ghost"
                    aria-label="Open .pos"
                    disabled={loading || !!documentBusy}
                    onClick={() => void openDocument()}
                  >
                    <FolderOpen size={15} aria-hidden="true" />
                    Open
                  </Button>
                )}
                <Button
                  tone="ghost"
                  disabled={!project || loading || !!documentBusy}
                  onClick={() => saveDocument()}
                >
                  <Save size={15} aria-hidden="true" />
                  {document?.path ? 'Save' : 'Save .pos'}
                </Button>
                {document?.path && (
                  <Button
                    tone="ghost"
                    disabled={loading || !!documentBusy}
                    onClick={() => saveDocument(true)}
                  >
                    Save As
                  </Button>
                )}
              </div>
            )}
            <Tooltip
              label={`Command palette (${modKey}+K)`}
              side="bottom"
              align="end"
            >
              {(description) => (
                <button
                  type="button"
                  className="palette-launcher"
                  aria-label="Command palette"
                  onClick={() => setDialog('palette')}
                  {...description}
                >
                  <Search size={15} aria-hidden="true" />
                  <span className="palette-launcher-label" aria-hidden="true">
                    Command palette
                    <Kbd>{modKey === '⌘' ? '⌘K' : 'Ctrl K'}</Kbd>
                  </span>
                </button>
              )}
            </Tooltip>
            <Tooltip
              label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              side="bottom"
              align="end"
            >
              {(description) => (
                <IconButton
                  label="Theme"
                  title=""
                  onClick={toggleTheme}
                  {...description}
                >
                  {dark ? (
                    <Sun size={16} aria-hidden="true" />
                  ) : (
                    <Moon size={16} aria-hidden="true" />
                  )}
                </IconButton>
              )}
            </Tooltip>
            <Tooltip label="Settings" side="bottom" align="end">
              {(description) => (
                <IconButton
                  label="Settings"
                  title=""
                  onClick={() => setDialog('settings')}
                  {...description}
                >
                  <Settings size={16} aria-hidden="true" />
                </IconButton>
              )}
            </Tooltip>
          </div>
          <div className="ribbon">
            <RibbonGroup label="Slides">
              <RibbonButton
                icon={SquarePlus}
                label="New slide"
                tip="New text slide"
                disabled={!project || loading}
                onClick={() => setCreating('text')}
              />
              <RibbonButton
                icon={Copy}
                label="Duplicate"
                name="Duplicate slide"
                tip="Duplicate the selected slide"
                disabled={!selected}
                onClick={() =>
                  selected && void source.duplicateSlide(selected.id)
                }
              />
              <RibbonButton
                icon={Trash2}
                label="Delete"
                name="Delete slide"
                tip="Delete the selected slide"
                disabled={!selected}
                onClick={() => setDeleting(selected ?? null)}
              />
            </RibbonGroup>
            <RibbonGroup label="Insert">
              <RibbonButton
                icon={BetweenHorizontalStart}
                label="Snippet"
                name="Insert snippet"
                tip={
                  canInsertSnippet
                    ? 'Insert slide source at the cursor'
                    : 'Open a slide source file to insert a snippet'
                }
                disabled={!canInsertSnippet}
                onClick={() => setSnippetOpen(true)}
              />
              <RibbonButton
                icon={ImagePlus}
                label="Image"
                name="Insert image"
                tip={
                  canInsertImage
                    ? 'Insert an image at the cursor'
                    : 'Open a slide source file to insert an image'
                }
                disabled={!canInsertImage}
                onClick={pickImage}
              />
            </RibbonGroup>
            <RibbonGroup label="Build">
              <RibbonButton
                icon={Hammer}
                label="Build slide"
                tip={`Build the selected slide (${modKey}+Enter)`}
                disabled={
                  !selectedId ||
                  selected?.videoSource === 'imported' ||
                  busy ||
                  buildUnavailable
                }
                onClick={() => build(selectedId)}
              />
              <RibbonButton
                icon={Layers}
                label="Build all"
                tip="Build every slide in the deck"
                disabled={
                  !project || !project.slides.length || busy || buildUnavailable
                }
                onClick={() => build(null)}
              />
            </RibbonGroup>
            <ViewSwitch value={view} onChange={setView} />
            <RibbonGroup label="Panels">
              <RibbonButton
                icon={PanelBottom}
                label="Console"
                tip={consoleOpen ? 'Hide console' : 'Show console'}
                aria-pressed={consoleOpen}
                onClick={toggleConsole}
              />
              <RibbonButton
                icon={Sparkles}
                label="Assistant"
                name="AI assistant"
                tip="AI assistant"
                aria-pressed={aiOpen}
                disabled={!project}
                onClick={toggleAi}
              />
            </RibbonGroup>
            <RibbonGroup label="Present" className="ribbon-group-end">
              <RibbonButton
                icon={Download}
                label="Export"
                tip="Export PDF handout"
                disabled={!project || buildUnavailable}
                onClick={() => setDialog('export')}
              />
              <RibbonButton
                icon={Play}
                label="Present"
                tip="Check the deck and start presenting"
                primary
                className="present-button"
                disabled={!project}
                onClick={openPresentation}
              />
            </RibbonGroup>
          </div>
        </nav>
      </header>
      {documentBusy && (
        <div className="error-banner" role="status">
          {documentBusy === 'saving'
            ? 'Saving presentation…'
            : 'Opening presentation…'}
        </div>
      )}
      {documentError && (
        <div className="error-banner" role="alert">
          {documentError}
          <Button
            size="small"
            onClick={() => useDocumentStore.setState({ error: null })}
          >
            Dismiss
          </Button>
        </div>
      )}
      {!!document?.warnings?.length && (
        <details className="error-banner">
          <summary>Package asset warnings ({document.warnings.length})</summary>
          <ul>
            {document.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </details>
      )}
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
      <Group
        className="studio-group"
        orientation="vertical"
        defaultLayout={consoleLayout.defaultLayout}
        onLayoutChanged={consoleLayout.onLayoutChanged}
      >
        <Panel id="main" minSize={220} className="studio-main-panel">
          <div className="studio-main-row">
            <main className="workspace studio-workspace" aria-label="Workspace">
              {loading ? (
                <WorkspaceSkeleton />
              ) : (
                <SplitPane
                  key={view}
                  storageId="slideforge.layout.panes"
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
            {aiOpen && !loading && project && <AiPanel slide={selected} />}
          </div>
        </Panel>
        {consoleOpen && (
          <>
            <Separator
              className="resize-separator resize-separator-row"
              aria-label="Resize console"
            />
            <Panel
              id="console"
              defaultSize="25%"
              minSize={120}
              maxSize="70%"
              className="studio-console-panel"
            >
              <div className="studio-console">
                <BuildConsole
                  jobs={jobs}
                  logs={logs.map((log, idx) => ({
                    ...log,
                    id: `${idx}:${log.jobId}`,
                  }))}
                  diagnostics={Object.values(diagnostics).flat()}
                  toolchain={health}
                  tab={consoleTab}
                  onTabChange={setConsoleTab}
                  onCancelJob={cancelJob}
                  onJumpToProblem={jump}
                  onFixProblem={fixProblem}
                  canFixProblem={(problem) => !!fixableSlide(problem)}
                />
              </div>
            </Panel>
          </>
        )}
      </Group>
      <footer className="instrument-statusbar" aria-label="Workspace status">
        <span className="status-segment">
          {project?.slides.length ?? 0} slides
        </span>
        <span className="status-segment status-path">
          {loadedPath ?? (project ? 'Open project' : 'No project')}
        </span>
        <span className="status-spacer" />
        {project && (
          <DeckEngineBadge manifest={project.manifest} health={health} />
        )}
        <span className="status-segment">
          {selected
            ? `${selected.type === 'video' ? 'Video' : selected.type === 'interactive' ? 'Interactive' : 'Text'} slide`
            : 'No selection'}
        </span>
        <button
          type="button"
          className="status-segment status-shortcuts"
          onClick={() => setDialog('help')}
        >
          <Kbd>?</Kbd> Shortcuts
        </button>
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
        onOpenSearchMatch={
          project && !loading
            ? (match) => {
                if (view === 'preview') setView('split')
                void source.jumpTo(match)
              }
            : undefined
        }
        exportStatus={exportStatus}
        onExport={project && !buildUnavailable ? exportPdf : undefined}
        extraCommands={[
          ...extras,
          {
            id: 'insert-snippet',
            title: 'Insert snippet',
            group: 'Source',
            disabled: !canInsertSnippet,
            disabledReason: 'Open an editable source file for the deck engine.',
            run: () => setSnippetOpen(true),
          },
          {
            id: 'insert-image',
            title: 'Insert image',
            group: 'Source',
            disabled: !canInsertImage,
            disabledReason:
              'Open a Beamer or Typst source file to insert an image.',
            run: pickImage,
          },
        ]}
      />
      <Dialog
        open={snippetOpen}
        title="Insert snippet"
        onClose={() => setSnippetOpen(false)}
      >
        <form
          className="source-form"
          onSubmit={(event) => {
            event.preventDefault()
            const layout = new FormData(event.currentTarget).get('layout')
            setSnippetOpen(false)
            if (canInsertSnippet && isSlideLayout(layout))
              sourceEditor.current?.insertAtCursor(
                snippetSource(engine, layout),
              )
          }}
        >
          <SlideLayoutSelect />
          <Button tone="primary" type="submit" disabled={!canInsertSnippet}>
            Insert
          </Button>
        </form>
      </Dialog>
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
