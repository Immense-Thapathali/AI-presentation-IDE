import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BetweenHorizontalStart,
  CircleStop,
  Code,
  Columns2,
  Command,
  Copy,
  Download,
  Eye,
  FilePlus,
  Film,
  FolderOpen,
  Hammer,
  ImagePlus,
  Keyboard,
  Layers,
  LayoutTemplate,
  ListChecks,
  Maximize,
  Moon,
  MousePointerClick,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Play,
  Presentation,
  Redo2,
  Rows3,
  Save,
  SaveAll,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  SquarePlus,
  StickyNote,
  Sun,
  TextSearch,
  Trash2,
  TriangleAlert,
  Undo2,
  Wrench,
  ZoomIn,
  ZoomOut,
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
import { Backstage, type BackstageAction } from './Backstage'
import {
  Ribbon,
  RibbonButton,
  RibbonGroup,
  RibbonStack,
  type RibbonTab,
} from './Ribbon'
import { StatusBar } from './StatusBar'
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
} from '../ui'
import {
  SourceExplorer,
  isDirty,
  movedTogether,
  primaryFile,
  useSourceWorkspace,
} from '../features/source'
import { useSourceSession } from '../features/source/useSourceWorkspace'
import type {
  EditHistory,
  SourceEditorHandle,
} from '../features/source/SourceEditor'
import {
  clearSelection,
  selectedSlides,
  useSelection,
} from '../features/source/selection'
import { SlideInspector } from '../features/source/SlideInspector'
import { SlideTextPanel } from '../features/source/SlideTextPanel'
import { flushTextEdits, hasTextDraft } from '../features/source/textEdits'
import { useSlideHistory } from '../features/source/slideHistory'
import { shortcutFor } from '../features/keyboard/bindings'
import { useCommands } from '../features/keyboard/manager'
import { imageSource } from '../features/source/assetSource'
import { SlideLayoutGallery } from '../features/source/SlideLayoutGallery'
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
  recentProjects,
  saveDocument,
  useDocumentStore,
} from '../features/documents/session'
import { BuildConsole, PreviewPane, type ConsoleTab } from '../features/output'
import { AiPanel } from '../features/ai/AiPanel'
import { fixPrompt, useAiStore } from '../features/ai/store'
import {
  clampZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_STEP,
} from '../features/output/zoom'
import { buildBlocker } from '../features/output/buildable'
import { NotesPane } from '../features/notes/NotesPane'
import { flushNotes, useNotesStore } from '../features/notes/notesStore'
import { useWorkspaceStore } from '../store/workspace'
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
import {
  slideNumberLabels,
  toggleSlideNumbers,
} from '../features/numbering/slideNumberLabels'
import { SlideNumbersButton } from '../features/numbering/SlideNumbersButton'
import { BuildEstimateDialog } from '../features/estimate/BuildEstimateDialog'
import { BuildStatus } from '../features/estimate/BuildStatus'
import { confirmHeavyBuild } from '../features/estimate/estimate'
import './workspace.css'

const SourceEditor = lazy(async () => ({
  default: (await import('../features/source/SourceEditor')).SourceEditor,
}))

const modKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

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
  const videoId = slide?.type === 'video' ? slide.id : null
  useEffect(() => {
    if (!videoId) return
    let current = true
    void api.readFile(`slides/${videoId}/slide.json`).then(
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
  }, [videoId])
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
                  .then(() => setSaveError(''))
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

const countProblems = (items: readonly Diagnostic[] = []) =>
  items.filter((item) => item.severity !== 'info').length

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
  const { consoleOpen, notesOpen, ribbonCollapsed } = settings
  const { navigatorOpen, inspectorOpen } = settings
  const consoleLayout = useDefaultLayout({
    id: 'slideforge.layout.console',
    panelIds: consoleOpen ? ['main', 'console'] : ['main'],
    storage: localStorage,
  })
  const notesLayout = useDefaultLayout({
    id: 'slideforge.layout.notes',
    panelIds: notesOpen ? ['slide', 'notes'] : ['slide'],
    storage: localStorage,
  })
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('log')
  const aiOpen = useAiStore((s) => s.open)
  const toggleAi = () =>
    aiOpen ? useAiStore.getState().close() : useAiStore.getState().show()
  // The assistant takes the place of the inspector, not more of the slide.
  const inspectorShown = view === 'preview' && inspectorOpen && !aiOpen
  const [dialog, setDialog] = useState<CommandDialog>(null)
  const [snippetOpen, setSnippetOpen] = useState(false)
  const [preflight, setPreflight] = useState<{ startId: string | null } | null>(
    null,
  )
  const [backstage, setBackstage] = useState(false)
  const [ribbonTab, setRibbonTab] = useState('home')
  const [creatingSection, setCreatingSection] = useState(false)
  const [changingLayout, setChangingLayout] = useState(false)
  const undoLabel = useSlideHistory((state) => state.past.at(-1)?.label)
  const redoLabel = useSlideHistory((state) => state.future.at(-1)?.label)
  const selectionIds = useSelection((state) => state.ids)
  const [zoom, setZoom] = useState(1)
  const [edits, setEdits] = useState<EditHistory>({ undo: false, redo: false })
  const trackEdits = useCallback(
    (next: EditHistory) =>
      setEdits((last) =>
        last.undo === next.undo && last.redo === next.redo ? last : next,
      ),
    [],
  )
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
  const notesPending = useNotesStore(
    (state) => Object.keys(state.drafts).length > 0,
  )
  const unsaved = dirty || notesPending
  const modalOpen =
    preflight !== null ||
    backstage ||
    snippetOpen ||
    creatingSection ||
    changingLayout ||
    creating !== null ||
    deleting !== null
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
    selected && view !== 'code' && selected.type !== 'interactive'
      ? [selected]
      : [],
    jobs,
  )
  const textPath =
    inspectorShown && selected?.type === 'text' ? primaryFile(selected) : null
  const textBuffer = textPath ? source.buffers[textPath] : undefined
  const { openFile } = source
  useEffect(() => {
    if (textPath && !loading && !textBuffer)
      void openFile({ path: textPath }, { transient: true })
  }, [loading, openFile, textBuffer, textPath])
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
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  const hideConsole = useCallback(
    () => settingsStore.update({ consoleOpen: false }),
    [],
  )
  const showFailure = useCallback(() => {
    const failed = useWorkspaceStore.getState().diagnostics
    setConsoleTab(Object.values(failed).flat().length ? 'problems' : 'log')
    settingsStore.update({ consoleOpen: true })
  }, [])

  const build = useCallback(
    (id: string | null, confirmed = false) => {
      if (busy || buildUnavailable || actionPending.current || !project) return
      const blocker = buildBlocker(
        project.slides.find((slide) => slide.id === id),
      )
      if (blocker) {
        setNotice(blocker)
        return
      }
      if (dirty) {
        setNotice('Save your changes before building.')
        return
      }
      actionPending.current = true
      void flushTextEdits()
        .then(() =>
          run(async () => {
            await flushNotes()
            if (id) return api.buildSlide(id)
            if (confirmed || (await confirmHeavyBuild())) return api.buildAll()
          }),
        )
        .finally(() => {
          actionPending.current = false
        })
    },
    [buildUnavailable, busy, dirty, project, run],
  )
  useCommands({
    'build.slide': {
      run: (event) => {
        // In the AI panel the shortcut sends the request; it must not build.
        if (
          (event.target instanceof Element &&
            event.target.closest('.ai-panel')) ||
          !selectedId ||
          dialog ||
          modalOpen
        )
          return false
        build(selectedId)
      },
    },
    'build.all': {
      run: () => {
        if (!project) return false
        build(null)
      },
    },
    'view.ribbon': {
      run: () =>
        settingsStore.update({
          ribbonCollapsed: !settingsStore.get().ribbonCollapsed,
        }),
    },
    // Also swallowed while a dialog is open: a second F5 must not reload.
    'present.start': {
      enabled: !!project,
      run: () => {
        if (!dialog && !modalOpen) setPreflight({ startId: null })
      },
    },
    'present.current': {
      enabled: !!project,
      run: () => {
        if (!dialog && !modalOpen) setPreflight({ startId: selectedId })
      },
    },
  })

  function openSource(path: string, line?: number) {
    if (view === 'preview') setView('split')
    void source.jumpTo({ path, line })
  }

  function jump(problem: Diagnostic) {
    if (!problem.file) return
    // Keep the preview on the slide whose source is being shown.
    if (project?.slides.some((slide) => slide.id === problem.slideId))
      source.selectSlide(problem.slideId!)
    openSource(problem.file, problem.line ?? undefined)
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
    await flushTextEdits()
    if (hasTextDraft())
      throw new Error(
        'Some slide text could not be saved. Fix or discard it, then export.',
      )
    const job = await api.exportPdf(options)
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

  function toggleNotes() {
    settingsStore.update({ notesOpen: !notesOpen })
  }

  function toggleNavigator() {
    settingsStore.update({ navigatorOpen: !navigatorOpen })
  }

  function toggleInspector() {
    if (inspectorShown) settingsStore.update({ inspectorOpen: false })
    else {
      // The inspector belongs to the slide view.
      useAiStore.getState().close()
      settingsStore.update({ view: 'preview', inspectorOpen: true })
    }
  }

  function setVideoAutoplay(videoAutoplay: boolean) {
    void run(async () => {
      const updated = await api.updateProjectSettings({ videoAutoplay })
      useWorkspaceStore.setState({ project: updated })
    })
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
        onHistoryChange={trackEdits}
      />
    </Suspense>
  )
  const slideStage = (
    <div className="studio-stage">
      <PreviewPane
        slide={selected}
        slideNumber={
          selectedId ? slideNumberLabels(project).get(selectedId) : undefined
        }
        output={output}
        checkingOutput={checking}
        page={pdfPage}
        onPageChange={setPdfPage}
        busy={busy || buildUnavailable}
        diagnosticCount={
          selectedId ? countProblems(diagnostics[selectedId]) : 0
        }
        resolveFallback={(id) => api.interactiveFallbackUrl(id)}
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
        zoom={zoom}
        onZoomChange={setZoom}
      />
      {selected?.videoSource === 'imported' ||
      (output && output !== 'unavailable' && output.type === 'video') ? (
        <VideoCaption key={selectedId} slide={selected} />
      ) : null}
    </div>
  )
  const preview = (
    <Group
      className="studio-preview"
      orientation="vertical"
      defaultLayout={notesLayout.defaultLayout}
      onLayoutChanged={notesLayout.onLayoutChanged}
    >
      <Panel id="slide" minSize={160}>
        {slideStage}
      </Panel>
      {notesOpen && selected && (
        <>
          <Separator
            className="resize-separator resize-separator-row"
            aria-label="Resize notes"
          />
          <Panel id="notes" defaultSize={84} minSize={48} maxSize="50%">
            <NotesPane
              key={`${projectEpoch}:${selected.id}`}
              slideId={selected.id}
              onError={setNotice}
            />
          </Panel>
        </>
      )}
    </Group>
  )
  const presentFromStart = () => setPreflight({ startId: null })
  const presentFromCurrent = () => setPreflight({ startId: selectedId })
  const dark = resolveTheme(settings.theme) === 'graphite'
  const selectedIndex =
    project?.slides.findIndex((slide) => slide.id === selectedId) ?? -1
  const slideCount = project?.slides.length ?? 0
  const canMove = (delta: -1 | 1) =>
    !!project &&
    !!selected &&
    movedTogether(project, selectedSlides(selectionIds, selectedId), delta) !==
      null
  const slideVisible = view !== 'code'
  const explorer = (
    <SourceExplorer
      creating={creating}
      onCreateChange={setCreating}
      deleting={deleting}
      onDeleteChange={setDeleting}
      creatingSection={creatingSection}
      onCreateSectionChange={setCreatingSection}
      onBuildSlide={busy || buildUnavailable ? undefined : build}
    />
  )
  const canZoom = slideVisible && !!pdfOutput
  const blocker = buildBlocker(selected)
  const canBuildSlide = !!selectedId && !blocker && !busy && !buildUnavailable
  const canBuildAll = slideCount > 0 && !busy && !buildUnavailable
  const runningJob = jobs.find(
    (job) => job.status === 'queued' || job.status === 'running',
  )
  const problemList = Object.values(diagnostics).flat()
  const problemCount = countProblems(problemList)
  const saveTitle =
    apiMode === 'live'
      ? document?.path
        ? 'Save'
        : 'Save .pos'
      : 'Save all sources'
  const canSave =
    apiMode === 'live' ? !!project && !loading && !documentBusy : unsaved
  const save = () =>
    apiMode === 'live'
      ? saveDocument()
      : void flushTextEdits().then(() =>
          Promise.all([source.saveAll(), flushNotes()]),
        )
  const saveState = document?.dirty || unsaved ? 'Unsaved changes' : 'Saved'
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
      disabled: !source.activePath,
      run: () => {
        void source.save()
      },
    },
    {
      id: 'move-up',
      title: 'Move slide up',
      group: 'Source',
      disabled: !canMove(-1),
      run: () => {
        if (selectedId) void source.moveSlides(selectedSlides(), -1)
      },
    },
    {
      id: 'move-down',
      title: 'Move slide down',
      group: 'Source',
      disabled: !canMove(1),
      run: () => {
        if (selectedId) void source.moveSlides(selectedSlides(), 1)
      },
    },
    {
      id: 'new-section',
      title: 'New section',
      group: 'Slides',
      disabled: !project,
      run: () => setCreatingSection(true),
    },
    {
      id: 'change-layout',
      title: 'Change layout…',
      group: 'Slides',
      disabled: selected?.type !== 'text',
      disabledReason: 'Select a text slide first',
      run: () => setChangingLayout(true),
    },
    {
      id: 'switch-slide',
      title: 'Go to slide by title…',
      group: 'Slides',
      disabled: !slideCount,
      run: () => setDialog('switcher'),
    },
    {
      id: 'undo',
      title: undoLabel ? `Undo: ${undoLabel}` : 'Undo slide change',
      group: 'Slides',
      disabled: !undoLabel,
      run: () => void source.stepSlides('undo'),
    },
    {
      id: 'redo',
      title: redoLabel ? `Redo: ${redoLabel}` : 'Redo slide change',
      group: 'Slides',
      disabled: !redoLabel,
      run: () => void source.stepSlides('redo'),
    },
    {
      id: 'toggle-notes',
      title: notesOpen ? 'Hide speaker notes' : 'Show speaker notes',
      group: 'View',
      run: toggleNotes,
    },
    {
      id: 'toggle-navigator',
      title: navigatorOpen ? 'Hide slide panel' : 'Show slide panel',
      keywords: ['thumbnails', 'navigator'],
      group: 'View',
      run: toggleNavigator,
    },
    {
      id: 'toggle-inspector',
      title: inspectorShown ? 'Hide slide properties' : 'Show slide properties',
      keywords: ['inspector'],
      group: 'View',
      run: toggleInspector,
    },
    {
      id: 'toggle-slide-numbers',
      title: project?.manifest.settings.slideNumbers?.enabled
        ? 'Hide slide numbers'
        : 'Show slide numbers',
      keywords: ['toggle', 'page numbers'],
      group: 'Slides',
      disabled: !project || loading,
      run: () => project && toggleSlideNumbers(project),
    },
    {
      id: 'fit-slide',
      title: 'Fit slide to window',
      group: 'View',
      disabled: !canZoom || zoom === 1,
      run: () => setZoom(1),
    },
    {
      id: 'toggle-ribbon',
      title: ribbonCollapsed ? 'Expand the ribbon' : 'Collapse the ribbon',
      group: 'View',
      run: () => settingsStore.update({ ribbonCollapsed: !ribbonCollapsed }),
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
      keywords: ['diagnostics'],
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

  const compiler = deckCompiler(project?.manifest)
  const facts = project
    ? [
        { label: 'Status', value: saveState },
        { label: 'Engine', value: ENGINES[engine].label },
        ...(compiler
          ? [{ label: 'Compiler', value: LATEX_COMPILERS[compiler].label }]
          : []),
        { label: 'Slides', value: slideCount },
        { label: 'Sections', value: project.manifest.sections?.length ?? 0 },
      ]
    : []
  const fileActions: BackstageAction[] = [
    {
      id: 'welcome',
      label: 'New or open project',
      detail: 'Go to the start page',
      icon: FilePlus,
      disabled: !!documentBusy,
      run: openWelcome,
    },
    ...(apiMode === 'live' && window.paperOSDocuments
      ? [
          {
            id: 'open',
            label: 'Open .pos',
            detail: 'Choose a presentation file',
            icon: FolderOpen,
            disabled: loading || !!documentBusy,
            run: () => void openDocument(),
          },
        ]
      : []),
    {
      id: 'save',
      label: saveTitle,
      detail:
        apiMode === 'mock'
          ? 'Write every edited source file'
          : document?.path
            ? 'Update the presentation file'
            : 'Pack this project into one file',
      icon: Save,
      disabled: !canSave,
      run: save,
    },
    ...(document?.path
      ? [
          {
            id: 'save-as',
            label: 'Save As',
            detail: 'Save a separate copy',
            icon: SaveAll,
            disabled: loading || !!documentBusy,
            run: () => saveDocument(true),
          },
        ]
      : []),
    {
      id: 'export',
      label: 'Export PDF',
      detail: 'Make a handout from built slides',
      icon: Download,
      disabled: !project || buildUnavailable,
      run: () => setDialog('export'),
    },
    {
      id: 'settings',
      label: 'Settings',
      detail: 'Theme, editor and connection',
      icon: Settings,
      run: () => setDialog('settings'),
    },
  ]

  /** Keeps the keyboard in the slide list when its row moves. */
  function focusCurrentRow(event?: KeyboardEvent) {
    const row =
      event?.target instanceof Element &&
      event.target.closest('[data-key-context="navigator"]')
    if (!row) return
    const id = row.getAttribute('data-slide-id')
    requestAnimationFrame(() =>
      window.document
        .querySelector<HTMLElement>(
          id && !selectedSlides().includes(id)
            ? `.source-slide[data-slide-id="${CSS.escape(id)}"]`
            : '.source-slide[aria-current]',
        )
        ?.focus(),
    )
  }
  const focusedSlide = (event: KeyboardEvent) =>
    (event.target as Element)
      .closest?.('[data-slide-id]')
      ?.getAttribute('data-slide-id')
  // A key pressed on a navigator row outside the selection acts on that row.
  const targets = (event: KeyboardEvent) => {
    const id = focusedSlide(event)
    const ids = selectedSlides()
    if (!id || ids.includes(id)) return ids
    clearSelection()
    source.selectSlide(id)
    return [id]
  }
  const moveSelected = (delta: -1 | 1) => ({
    enabled: !!selected,
    run: (event: KeyboardEvent) => {
      // Moving a row leaves the selection and open source as they were.
      const id = focusedSlide(event)
      const ids = selectedSlides()
      void source
        .moveSlides(id && !ids.includes(id) ? [id] : ids, delta)
        .then(() => focusCurrentRow(event))
    },
  })
  const goTo = (index: (current: number) => number) => ({
    enabled: slideCount > 0,
    run: (event: KeyboardEvent) => {
      const at = Math.min(Math.max(index(selectedIndex), 0), slideCount - 1)
      const slide = project?.slides[at]
      if (!slide) return
      clearSelection()
      source.selectSlide(slide.id)
      focusCurrentRow(event)
    },
  })
  const clip = (cut: boolean, event: KeyboardEvent) => {
    const ids = targets(event)
    if (!ids.length) return false
    useSelection.setState({ clipboard: { ids, cut } })
    setNotice(
      `${cut ? 'Cut' : 'Copied'} ${ids.length === 1 ? 'slide' : `${ids.length} slides`}.`,
    )
  }
  // Highlighted text is copied by the browser, not the slide selection.
  const textSelected = () => !!window.getSelection()?.toString()
  const zoomBy = (next: number) => ({
    enabled: canZoom,
    run: () => setZoom(clampZoom(next)),
  })
  const newProject = () => {
    if (documentBusy) return
    navigate('/')
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        window.document.getElementById('title')?.focus(),
      ),
    )
  }
  useCommands({
    'file.new': { run: newProject },
    'file.open': {
      run: () => {
        if (documentBusy) return
        if (apiMode === 'live' && window.paperOSDocuments) void openDocument()
        else openWelcome()
      },
    },
    'slide.new': {
      enabled: !!project && !loading,
      run: () => setCreating('text'),
    },
    'slide.duplicate': {
      enabled: !!selected,
      run: (event) => {
        const ids = targets(event)
        if (ids.length > 1) void source.duplicateSlides(ids)
        else void source.duplicateSlide(ids[0])
      },
    },
    'slide.delete': {
      enabled: !!selected,
      run: (event) => {
        targets(event)
        const id = useWorkspaceStore.getState().selectedId
        setDeleting(project?.slides.find((slide) => slide.id === id) ?? null)
      },
    },
    'slide.moveUp': moveSelected(-1),
    'slide.moveDown': moveSelected(1),
    'slide.previous': goTo((at) => at - 1),
    'slide.next': goTo((at) => at + 1),
    'slide.first': goTo(() => 0),
    'slide.last': goTo(() => slideCount - 1),
    'edit.copy': {
      run: (event) => (textSelected() ? false : clip(false, event)),
    },
    'edit.cut': {
      run: (event) => (textSelected() ? false : clip(true, event)),
    },
    'edit.paste': {
      run: (event) => {
        if (!useSelection.getState().clipboard) return false
        targets(event)
        void source.pasteSlides()
      },
    },
    'edit.undo': {
      enabled: !!undoLabel,
      run: () => void source.stepSlides('undo'),
    },
    'edit.redo': {
      enabled: !!redoLabel,
      run: () => void source.stepSlides('redo'),
    },
    'selection.clear': {
      run: () => {
        if (selectedSlides().length < 2) return false
        clearSelection()
      },
    },
    'view.zoomIn': zoomBy(zoom + ZOOM_STEP),
    'view.zoomOut': zoomBy(zoom - ZOOM_STEP),
    'view.zoomFit': zoomBy(1),
    'view.ai': { enabled: !!project, run: toggleAi },
    'view.console': { run: toggleConsole },
    'view.toolchain': { run: () => showConsole('toolchain') },
    'view.diagnostics': { run: () => showConsole('problems') },
  })

  const cannotEdit = !project || loading
  const newTile = (
    <RibbonButton
      size="large"
      icon={SquarePlus}
      label="New slide"
      tip="New text slide"
      disabled={cannotEdit}
      onClick={() => setCreating('text')}
    />
  )
  const newOther = (size: 'large' | 'small') => (
    <>
      <RibbonButton
        size={size}
        icon={Film}
        label="Video"
        tip="New video slide"
        disabled={cannotEdit}
        onClick={() => setCreating('video')}
      />
      {size === 'large' && (
        <RibbonButton
          size={size}
          icon={MousePointerClick}
          label="Interactive"
          tip="New interactive slide"
          disabled={cannotEdit}
          onClick={() => setCreating('interactive')}
        />
      )}
      <RibbonButton
        size={size}
        icon={Rows3}
        label="Section"
        tip="New section"
        disabled={cannotEdit}
        onClick={() => setCreatingSection(true)}
      />
    </>
  )
  const insertSource = (size: 'large' | 'small') => (
    <>
      <RibbonButton
        size={size}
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
        size={size}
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
    </>
  )
  const buildTiles = (
    <>
      <RibbonButton
        size="large"
        icon={Hammer}
        label="Build slide"
        tip={blocker ?? `Build the selected slide (${modKey}+Enter)`}
        disabled={!canBuildSlide}
        onClick={() => build(selectedId)}
      />
      <RibbonButton
        size="large"
        icon={Layers}
        label="Build all"
        tip="Build every slide in the deck"
        disabled={!canBuildAll}
        onClick={() => build(null)}
      />
    </>
  )
  const consoleButton = (size: 'large' | 'small') => (
    <RibbonButton
      size={size}
      icon={PanelBottom}
      label="Console"
      tip={consoleOpen ? 'Hide the build console' : 'Show the build console'}
      aria-pressed={consoleOpen}
      onClick={toggleConsole}
    />
  )
  const problemsButton = (size: 'large' | 'small') => (
    <RibbonButton
      size={size}
      icon={TriangleAlert}
      label={problemCount ? `Problems (${problemCount})` : 'Problems'}
      tip="Show build problems"
      onClick={() => showConsole('problems')}
    />
  )
  const autoplay = project?.manifest.settings?.videoAutoplay ?? false

  const ribbonTabs: RibbonTab[] = [
    {
      id: 'home',
      label: 'Home',
      panel: () => (
        <>
          <RibbonGroup label="Slides">
            {newTile}
            <RibbonStack>{newOther('small')}</RibbonStack>
            <RibbonButton
              size="large"
              icon={LayoutTemplate}
              label="Layout"
              name="Change layout"
              tip="Choose a layout for the selected slide"
              disabled={selected?.type !== 'text'}
              onClick={() => setChangingLayout(true)}
            />
            <RibbonStack compact>
              <RibbonButton
                icon={Copy}
                label="Duplicate"
                name="Duplicate slide"
                tip="Duplicate the selected slide"
                disabled={!selected}
                onClick={() =>
                  selected && void source.duplicateSlides(selectedSlides())
                }
              />
              <RibbonButton
                icon={Trash2}
                label="Delete"
                name="Delete slide"
                tip="Delete the selected slide"
                disabled={!selected}
                onClick={() => setDeleting(selected)}
              />
            </RibbonStack>
            <RibbonStack compact>
              <RibbonButton
                icon={ArrowUp}
                label="Move up"
                name="Move slide up"
                tip="Move the selected slide up (Alt+↑)"
                disabled={!canMove(-1)}
                onClick={() =>
                  selected && void source.moveSlides(selectedSlides(), -1)
                }
              />
              <RibbonButton
                icon={ArrowDown}
                label="Move down"
                name="Move slide down"
                tip="Move the selected slide down (Alt+↓)"
                disabled={!canMove(1)}
                onClick={() =>
                  selected && void source.moveSlides(selectedSlides(), 1)
                }
              />
            </RibbonStack>
          </RibbonGroup>
          <RibbonGroup label="Source">
            <RibbonStack>
              {view === 'preview' ? (
                <RibbonButton
                  icon={Code}
                  label="Edit source"
                  tip="Show the slide source beside the preview"
                  disabled={!selected}
                  onClick={() => setView('split')}
                />
              ) : (
                insertSource('small')
              )}
              {view !== 'preview' && (
                <RibbonButton
                  icon={TextSearch}
                  label="Search files"
                  tip={`Search every project file (${modKey}+Shift+F)`}
                  disabled={cannotEdit}
                  onClick={() => setDialog('project-search')}
                />
              )}
            </RibbonStack>
          </RibbonGroup>
          {view !== 'preview' && (
            <RibbonGroup label="Build">
              {buildTiles}
              <RibbonStack>
                {consoleButton('small')}
                {problemsButton('small')}
              </RibbonStack>
            </RibbonGroup>
          )}
          <RibbonGroup label="Assistant">
            <RibbonButton
              size="large"
              icon={Sparkles}
              label="Ask AI"
              name="AI assistant"
              tip={aiOpen ? 'Close the AI assistant' : 'Open the AI assistant'}
              aria-pressed={aiOpen}
              disabled={!project}
              onClick={toggleAi}
            />
          </RibbonGroup>
        </>
      ),
    },
    {
      id: 'insert',
      label: 'Insert',
      panel: () => (
        <>
          <RibbonGroup label="Slides">
            {newTile}
            {newOther('large')}
          </RibbonGroup>
          <RibbonGroup label="At the cursor">
            {insertSource('large')}
          </RibbonGroup>
        </>
      ),
    },
    {
      id: 'build',
      label: 'Build',
      panel: () => (
        <>
          <RibbonGroup label="Build">
            {buildTiles}
            {runningJob && (
              <RibbonButton
                size="large"
                icon={CircleStop}
                label="Cancel"
                name="Cancel running job"
                tip="Stop the current job"
                onClick={() => cancelJob(runningJob.id)}
              />
            )}
          </RibbonGroup>
          <RibbonGroup label="Results">
            <RibbonButton
              size="large"
              icon={ScrollText}
              label="Log"
              name="Show build log"
              tip="Show the compiler output"
              onClick={() => showConsole('log')}
            />
            {problemsButton('large')}
            <RibbonButton
              size="large"
              icon={ListChecks}
              label="Jobs"
              name="Show jobs"
              tip="Show running and finished jobs"
              onClick={() => showConsole('jobs')}
            />
            <RibbonButton
              size="large"
              icon={Wrench}
              label="Toolchain"
              name="Show toolchain"
              tip="Show the tools builds use"
              onClick={() => showConsole('toolchain')}
            />
          </RibbonGroup>
        </>
      ),
    },
    {
      id: 'slide-show',
      label: 'Slide Show',
      panel: () => (
        <>
          <RibbonGroup label="Start">
            <RibbonButton
              size="large"
              icon={Presentation}
              label="From beginning"
              tip="Start the slide show at the first slide (F5)"
              disabled={!project}
              onClick={presentFromStart}
            />
            <RibbonButton
              size="large"
              icon={Play}
              label="From current slide"
              tip="Start the slide show at the selected slide (Shift+F5)"
              disabled={!selected}
              onClick={presentFromCurrent}
            />
          </RibbonGroup>
          <RibbonGroup label="Playback">
            <RibbonButton
              size="large"
              icon={Film}
              label="Autoplay"
              name="Autoplay videos"
              tip={
                autoplay
                  ? 'Videos start on their own. Select to turn off.'
                  : 'Videos wait for Play. Select to start them on their own.'
              }
              aria-pressed={autoplay}
              disabled={cannotEdit}
              onClick={() => setVideoAutoplay(!autoplay)}
            />
          </RibbonGroup>
          <RibbonGroup label="Slides">
            <SlideNumbersButton disabled={cannotEdit} />
          </RibbonGroup>
          <RibbonGroup label="Hand out">
            <RibbonButton
              size="large"
              icon={Download}
              label="PDF"
              name="Export PDF handout"
              tip="Export PDF handout"
              disabled={!project || buildUnavailable}
              onClick={() => setDialog('export')}
            />
          </RibbonGroup>
        </>
      ),
    },
    {
      id: 'view',
      label: 'View',
      panel: () => (
        <>
          <RibbonGroup label="Layout">
            <RibbonButton
              size="large"
              icon={Columns2}
              label="Split"
              tip="Slide and source side by side"
              aria-pressed={view === 'split'}
              onClick={() => setView('split')}
            />
            <RibbonButton
              size="large"
              icon={Code}
              label="Source"
              tip="Source only"
              aria-pressed={view === 'code'}
              onClick={() => setView('code')}
            />
            <RibbonButton
              size="large"
              icon={Eye}
              label="Slide"
              tip="Slide only"
              aria-pressed={view === 'preview'}
              onClick={() => setView('preview')}
            />
          </RibbonGroup>
          <RibbonGroup label="Show">
            <RibbonButton
              size="large"
              icon={PanelLeft}
              label="Slides"
              name="Slide panel"
              tip={navigatorOpen ? 'Hide slide panel' : 'Show slide panel'}
              aria-pressed={navigatorOpen}
              onClick={toggleNavigator}
            />
            <RibbonButton
              size="large"
              icon={PanelRight}
              label="Properties"
              name="Slide properties"
              tip="Show or hide slide properties"
              aria-pressed={inspectorShown}
              onClick={toggleInspector}
            />
            <RibbonButton
              size="large"
              icon={StickyNote}
              label="Notes"
              name="Speaker notes"
              tip={notesOpen ? 'Hide speaker notes' : 'Show speaker notes'}
              aria-pressed={notesOpen}
              onClick={toggleNotes}
            />
            {consoleButton('large')}
          </RibbonGroup>
          <RibbonGroup label="Zoom">
            <RibbonButton
              size="large"
              icon={Maximize}
              label="Fit"
              name="Fit slide"
              tip="Fit the slide to the window"
              disabled={!canZoom}
              onClick={() => setZoom(1)}
            />
            <RibbonStack>
              <RibbonButton
                icon={ZoomIn}
                label="Zoom in"
                name="Zoom in on slide"
                tip={`Zoom in (${modKey}+wheel over the slide)`}
                disabled={!canZoom || zoom >= MAX_ZOOM}
                onClick={() => setZoom(clampZoom(zoom + ZOOM_STEP))}
              />
              <RibbonButton
                icon={ZoomOut}
                label="Zoom out"
                name="Zoom out of slide"
                tip={`Zoom out (${modKey}+wheel over the slide)`}
                disabled={!canZoom || zoom <= MIN_ZOOM}
                onClick={() => setZoom(clampZoom(zoom - ZOOM_STEP))}
              />
            </RibbonStack>
          </RibbonGroup>
        </>
      ),
    },
    {
      id: 'help',
      label: 'Help',
      panel: () => (
        <RibbonGroup label="Help">
          <RibbonButton
            size="large"
            icon={Keyboard}
            label="Shortcuts"
            name="Keyboard shortcuts"
            tip="Keyboard shortcuts (?)"
            onClick={() => setDialog('help')}
          />
          <RibbonButton
            size="large"
            icon={Command}
            label="Commands"
            name="All commands"
            tip="Search every command"
            onClick={() => setDialog('palette')}
          />
          <RibbonButton
            size="large"
            icon={Wrench}
            label="Toolchain"
            name="Show toolchain"
            tip="Check which build tools were found"
            onClick={() => showConsole('toolchain')}
          />
        </RibbonGroup>
      ),
    },
  ]

  return (
    <div className="app-shell slideforge-studio">
      <header className="topbar studio-bar">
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
          <strong title={document?.path ?? loadedPath ?? undefined}>
            {project?.manifest.title ?? 'Slide'}
          </strong>
          <small>
            {document?.path
              ? `.pos · ${saveState}`
              : project
                ? saveState
                : 'Kernova Slides'}
          </small>
          {mock && (
            <span
              className="api-mode"
              role="status"
              title="Slides and exports are placeholders. No real document is built."
            >
              <Badge tone="warning">
                {apiMode === 'mock' ? 'Mock mode' : 'Mock builds'}
              </Badge>
            </span>
          )}
        </div>
        <nav aria-label="Workspace controls" className="studio-actions">
          <div className="quick-access" role="group" aria-label="Quick access">
            <IconButton
              label={saveTitle}
              title={saveTitle}
              disabled={!canSave}
              onClick={save}
            >
              <Save size={16} aria-hidden="true" />
            </IconButton>
            <IconButton
              label={
                !edits.undo && undoLabel
                  ? `Undo: ${undoLabel}`
                  : 'Undo source edit'
              }
              title={
                !edits.undo && undoLabel
                  ? `Undo: ${undoLabel} (${shortcutFor('edit.undo')})`
                  : `Undo source edit (${modKey}+Z)`
              }
              disabled={!edits.undo && !undoLabel}
              onClick={() =>
                edits.undo
                  ? sourceEditor.current?.undo()
                  : void source.stepSlides('undo')
              }
            >
              <Undo2 size={16} aria-hidden="true" />
            </IconButton>
            <IconButton
              label={
                !edits.redo && redoLabel
                  ? `Redo: ${redoLabel}`
                  : 'Redo source edit'
              }
              title={
                !edits.redo && redoLabel
                  ? `Redo: ${redoLabel} (${shortcutFor('edit.redo')})`
                  : `Redo source edit (${modKey}+Y)`
              }
              disabled={!edits.redo && !redoLabel}
              onClick={() =>
                edits.redo
                  ? sourceEditor.current?.redo()
                  : void source.stepSlides('redo')
              }
            >
              <Redo2 size={16} aria-hidden="true" />
            </IconButton>
          </div>
          <button
            type="button"
            className="palette-launcher"
            aria-label="Command palette"
            title={`Command palette (${modKey}+K)`}
            onClick={() => setDialog('palette')}
          >
            <Search size={15} aria-hidden="true" />
            <span className="palette-launcher-label" aria-hidden="true">
              Search commands
            </span>
            <Kbd>{modKey === '⌘' ? '⌘K' : 'Ctrl K'}</Kbd>
          </button>
          <div className="topbar-utilities">
            <IconButton
              label="Theme"
              title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={toggleTheme}
            >
              {dark ? (
                <Sun size={16} aria-hidden="true" />
              ) : (
                <Moon size={16} aria-hidden="true" />
              )}
            </IconButton>
            <IconButton
              label="Settings"
              title="Settings"
              onClick={() => setDialog('settings')}
            >
              <Settings size={16} aria-hidden="true" />
            </IconButton>
          </div>
          <Ribbon
            tabs={ribbonTabs}
            active={ribbonTab}
            onActiveChange={setRibbonTab}
            collapsed={ribbonCollapsed}
            onCollapsedChange={(ribbonCollapsed) =>
              settingsStore.update({ ribbonCollapsed })
            }
            onFile={() => setBackstage(true)}
            actions={
              <>
                <Button
                  size="small"
                  title="Export PDF handout"
                  disabled={!project || buildUnavailable}
                  onClick={() => setDialog('export')}
                >
                  <Download size={14} aria-hidden="true" />
                  Export
                </Button>
                <Button
                  tone="primary"
                  size="small"
                  title="Present from beginning (F5)"
                  disabled={!project}
                  onClick={presentFromStart}
                >
                  <Play size={13} fill="currentColor" aria-hidden="true" />
                  Present
                </Button>
              </>
            }
          />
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
                  storageId={
                    view === 'preview'
                      ? 'slideforge.layout.simple'
                      : 'slideforge.layout.panes'
                  }
                  inspector={view === 'preview'}
                  left={navigatorOpen ? explorer : undefined}
                  middle={slideVisible ? preview : editor}
                  right={
                    view === 'split' ? (
                      editor
                    ) : inspectorShown ? (
                      <SlideInspector
                        slide={selected}
                        selectedCount={
                          selectedSlides(selectionIds, selectedId).length
                        }
                        onUpdate={(patch) => {
                          if (selectedId)
                            void source.updateSlide(selectedId, patch)
                        }}
                        onChangeLayout={() => setChangingLayout(true)}
                        onEditSource={() => setView('split')}
                      >
                        {selected && textBuffer?.error ? (
                          <p role="alert">{textBuffer.error}</p>
                        ) : (
                          selected && (
                            <SlideTextPanel
                              key={selected.id}
                              engine={engine}
                              source={
                                textBuffer?.loading
                                  ? undefined
                                  : textBuffer?.content
                              }
                              title={selected.title}
                              onRewrite={(rewrite) =>
                                source.editSlideText(selected.id, rewrite)
                              }
                              onEditSource={() => setView('split')}
                              onError={setNotice}
                            />
                          )
                        )}
                      </SlideInspector>
                    ) : undefined
                  }
                />
              )}
              {!navigatorOpen && !loading && (
                // Stays mounted so its slide dialogs still open.
                <div className="navigator-offstage">{explorer}</div>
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
                  logs={logs}
                  diagnostics={problemList}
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
      <BuildStatus
        epoch={projectEpoch}
        jobs={jobs}
        onSucceeded={hideConsole}
        onFailed={showFailure}
        onCancel={cancelJob}
        onShowLog={() => showConsole('log')}
      />
      <BuildEstimateDialog
        epoch={projectEpoch}
        loaded={!!project && !loading}
        busy={busy || buildUnavailable}
        onBuild={() => build(null, true)}
      />
      <StatusBar
        slideNumber={selectedIndex + 1}
        slideCount={slideCount}
        building={busy}
        slide={selected}
        problems={problemCount}
        onShowProblems={() => showConsole('problems')}
        job={runningJob ?? jobs[0] ?? null}
        onShowJobs={() => showConsole('jobs')}
        simple={view === 'preview'}
        path={loadedPath ?? (project ? 'Open project' : 'No project')}
        engine={
          project && (
            <DeckEngineBadge manifest={project.manifest} health={health} />
          )
        }
        notesOpen={notesOpen}
        notesDisabled={!slideVisible || !selected}
        onToggleNotes={toggleNotes}
        view={view}
        onViewChange={setView}
        canPresent={!!selected}
        onPresent={presentFromCurrent}
        zoom={zoom}
        zoomDisabled={!canZoom}
        onZoomChange={setZoom}
        onShowShortcuts={() => setDialog('help')}
      />
      {notice && <Toast message={notice} />}
      <CommandSurface
        slides={project?.slides}
        onSelectSlide={(id) => {
          clearSelection()
          source.selectSlide(id)
        }}
        actions={{
          buildSlide: canBuildSlide ? () => build(selectedId) : undefined,
          buildSlideBlocker: blocker ?? undefined,
          buildAll:
            project?.slides.length && !busy && !buildUnavailable
              ? () => build(null)
              : undefined,
          duplicateSlide: selectedId
            ? () => {
                void source.duplicateSlides(selectedSlides())
              }
            : undefined,
          newSlide: project ? () => setCreating('text') : undefined,
          deleteSlide: selected ? () => setDeleting(selected) : undefined,
          setView,
          present: project ? presentFromStart : undefined,
          presentFromCurrent: selected ? presentFromCurrent : undefined,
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
          <SlideLayoutGallery
            legend="Snippet"
            initial="title-content"
            omit={['blank']}
            autoFocus
          />
          <Button tone="primary" type="submit" disabled={!canInsertSnippet}>
            Insert
          </Button>
        </form>
      </Dialog>
      <Dialog
        open={changingLayout}
        title="Change layout"
        onClose={() => setChangingLayout(false)}
      >
        <form
          className="source-form"
          onSubmit={(event) => {
            event.preventDefault()
            const layout = new FormData(event.currentTarget).get('layout')
            setChangingLayout(false)
            if (isSlideLayout(layout))
              void source.changeLayout(selectedSlides(), layout)
          }}
        >
          <SlideLayoutGallery autoFocus />
          <p>
            Replaces the source of each selected text slide with the layout
            template. Undo restores it while the project stays open.
          </p>
          <Button tone="primary" type="submit">
            Apply layout
          </Button>
        </form>
      </Dialog>
      <Backstage
        open={backstage}
        onClose={() => setBackstage(false)}
        title={project?.manifest.title ?? 'No project'}
        path={document?.path ?? loadedPath}
        facts={facts}
        actions={fileActions}
        recent={
          backstage && apiMode === 'live'
            ? recentProjects().filter(
                (path) => path !== document?.path && path !== loadedPath,
              )
            : []
        }
        onOpenRecent={(path) => void openDocument(path)}
      />
      {preflight && (
        <PresentPreflight
          open
          project={loading ? null : project}
          jobs={jobs}
          startId={preflight.startId}
          onClose={() => setPreflight(null)}
          onStart={() => {
            // The show reads notes from disk.
            void Promise.all([flushNotes(), flushTextEdits()]).finally(() =>
              navigate('/present'),
            )
          }}
        />
      )}
    </div>
  )
}
