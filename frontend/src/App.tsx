import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookOpen, Check, ChevronDown, ChevronUp, Command, Copy, FileCode2,
  FilePlus2, Film, FolderOpen, Moon, PanelLeftClose, Play, Plus, Save, Search, Sun, Trash2,
  TerminalSquare,
} from 'lucide-react';
import paperOsAppIcon from '../Assets/paperos-app-icon-graphite.svg';
import { apiClient } from './api/client';
import type { FileNode, Job, SlideSummary } from './api/types';
import { useStudioStore, type ThemePreference } from './state/studio';
import { PdfSlide } from './ui/PdfSlide';
import {
  Badge, Button, Dialog, EmptyState, IconButton, Kbd, Menu, Skeleton, Spinner, SplitPane,
  Tabs, Toast, Tooltip,
} from './ui';

const themeCycle: ThemePreference[] = ['dark', 'light', 'system'];
function App() {
  const project = useStudioStore((state) => state.project);
  const activeSlideId = useStudioStore((state) => state.activeSlideId);
  const backendError = useStudioStore((state) => state.backendError);
  const loading = useStudioStore((state) => state.loading);
  const theme = useStudioStore((state) => state.theme);
  const recentProjects = useStudioStore((state) => state.recentProjects);
  const setProject = useStudioStore((state) => state.setProject);
  const setBackendError = useStudioStore((state) => state.setBackendError);
  const setLoading = useStudioStore((state) => state.setLoading);
  const setTheme = useStudioStore((state) => state.setTheme);
  const addRecentProject = useStudioStore((state) => state.addRecentProject);
  const selectSlide = useStudioStore((state) => state.selectSlide);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [sidebarTab, setSidebarTab] = useState('slides');
  const [consoleTab, setConsoleTab] = useState('build');
  const [consoleVisible, setConsoleVisible] = useState(true);
  const [consoleHeight, setConsoleHeight] = useState(102);
  const workAreaRef = useRef<HTMLElement>(null);
  const activeConsolePointer = useRef<number | null>(null);
  const [route, setRoute] = useState(window.location.pathname);
  const [fileTree, setFileTree] = useState<FileNode | null>(null);
  const [sourcePath, setSourcePath] = useState('');
  const [sourceContent, setSourceContent] = useState('');
  const [sourceHash, setSourceHash] = useState<string>();
  const [sourceDirty, setSourceDirty] = useState(false);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const sourceEditorRef = useRef<HTMLTextAreaElement>(null);
  const sourceGutterRef = useRef<HTMLDivElement>(null);
  const [newSlideOpen, setNewSlideOpen] = useState(false);
  const [deleteSlideOpen, setDeleteSlideOpen] = useState(false);
  const [verifyVideoOpen, setVerifyVideoOpen] = useState(false);
  const [verifyVideoRunning, setVerifyVideoRunning] = useState(false);
  const [newSlideTitle, setNewSlideTitle] = useState('New slide');
  const [newSlideType, setNewSlideType] = useState<'text' | 'video'>('text');
  const [buildSlideRunning, setBuildSlideRunning] = useState(false);
  const [buildSlideJob, setBuildSlideJob] = useState<Job | null>(null);
  const [buildAllRunning, setBuildAllRunning] = useState(false);
  const [buildAllJob, setBuildAllJob] = useState<Job | null>(null);
  const [videoRenderJobs, setVideoRenderJobs] = useState<Record<string, Job>>({});
  const videoRenderInFlight = useRef(new Set<string>());
  const [outputRevisions, setOutputRevisions] = useState<Record<string, number>>({});

  const maxConsoleHeight = Math.max(
    96,
    Math.floor((workAreaRef.current?.clientHeight || window.innerHeight) * 0.65),
  );
  const resizeConsoleTo = (clientY: number) => {
    const bounds = workAreaRef.current?.getBoundingClientRect();
    if (!bounds || bounds.height <= 0) return;
    setConsoleHeight(Math.round(Math.max(96, Math.min(bounds.height * 0.65, bounds.bottom - clientY))));
  };
  const resizeConsoleFromKeyboard = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowUp') setConsoleHeight((height) => Math.min(maxConsoleHeight, height + 16));
    else if (event.key === 'ArrowDown') setConsoleHeight((height) => Math.max(96, height - 16));
    else return;
    event.preventDefault();
  };

  const loadProject = useCallback(async (
    action: () => Promise<Awaited<ReturnType<typeof apiClient.getProject>>>,
    recentPath?: string,
  ) => {
    setLoading(true);
    try {
      setProject(await action());
      if (recentPath) addRecentProject(recentPath);
      setBackendError(null);
      if (window.location.pathname !== '/') window.history.pushState({}, '', '/');
      setRoute('/');
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Project could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [addRecentProject, setBackendError, setLoading, setProject]);

  const refreshProjectAndTree = useCallback(async () => {
    try {
      setProject(await apiClient.getProject());
      setFileTree(await apiClient.getFileTree());
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'The project could not be refreshed.');
    }
  }, [setProject]);

  const openSource = useCallback(async (path: string): Promise<boolean> => {
    setSourceLoading(true);
    try {
      const file = await apiClient.readFile(path);
      setSourcePath(file.path);
      setSourceContent(file.content);
      setSourceHash(file.expectedHash);
      setSourceDirty(false);
      return true;
    } catch (error) {
      setToast(error instanceof Error ? error.message : `Could not open ${path}.`);
      return false;
    } finally {
      setSourceLoading(false);
    }
  }, []);

  const saveSource = useCallback(async (): Promise<boolean> => {
    if (!sourcePath || !sourceDirty) return true;
    try {
      await apiClient.writeFile(sourcePath, sourceContent, sourceHash);
      setSourceDirty(false);
      setToast(`Saved ${sourcePath}`);
      await refreshProjectAndTree();
      return true;
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Source could not be saved.');
      return false;
    }
  }, [refreshProjectAndTree, sourceContent, sourceDirty, sourceHash, sourcePath]);

  const openSourceDialog = useCallback(async (path: string) => {
    if (sourceDirty && sourcePath !== path && !(await saveSource())) return;
    if (sourcePath !== path && !(await openSource(path))) return;
    setSourceDialogOpen(true);
  }, [openSource, saveSource, sourceDirty, sourcePath]);

  const goToSource = useCallback(async () => {
    const slide = project?.slides.find((item) => item.id === activeSlideId) ?? project?.slides[0];
    if (!slide) return;
    const path = slide.type === 'video'
      ? `slides/${slide.id}/scene.py`
      : `slides/${slide.id}/slide.tex`;
    await openSourceDialog(path);
  }, [activeSlideId, openSourceDialog, project]);

  const buildAll = useCallback(async () => {
    if (buildAllRunning || buildSlideRunning || !project?.slides.length) return;
    setBuildAllRunning(true);
    setBuildSlideJob(null);
    setBuildAllJob(null);
    setConsoleTab('jobs');
    try {
      if (sourceDirty && !(await saveSource())) return;
      let job = await apiClient.buildAll();
      setBuildAllJob(job);
      while (job.status === 'queued' || job.status === 'running') {
        await new Promise((resolve) => setTimeout(resolve, 500));
        job = await apiClient.getJob(job.id);
        setBuildAllJob(job);
      }
      await refreshProjectAndTree();
      setOutputRevisions((revisions) => Object.fromEntries(
        (project?.slides ?? []).map((slide) => [slide.id, (revisions[slide.id] ?? 0) + 1]),
      ));
      if (job.status === 'succeeded') setToast('Built all slides successfully.');
      else if (job.status === 'failed') setToast(`Build all failed${job.errorCode ? ` (${job.errorCode})` : ''}.`);
      else setToast('Build all was cancelled.');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Build all failed.');
    } finally {
      setBuildAllRunning(false);
    }
  }, [buildAllRunning, buildSlideRunning, project, refreshProjectAndTree, saveSource, sourceDirty]);

  const buildSlide = useCallback(async () => {
    if (buildSlideRunning || buildAllRunning || !activeSlideId) return;
    setBuildSlideRunning(true);
    setBuildSlideJob(null);
    setBuildAllJob(null);
    setConsoleTab('jobs');
    try {
      if (sourceDirty && !(await saveSource())) return;
      let job = await apiClient.buildSlide(activeSlideId);
      setBuildSlideJob(job);
      while (job.status === 'queued' || job.status === 'running') {
        await new Promise((resolve) => setTimeout(resolve, 500));
        job = await apiClient.getJob(job.id);
        setBuildSlideJob(job);
      }
      await refreshProjectAndTree();
      if (job.status === 'succeeded') {
        setOutputRevisions((revisions) => ({
          ...revisions,
          [activeSlideId]: (revisions[activeSlideId] ?? 0) + 1,
        }));
        const title = project?.slides.find((slide) => slide.id === activeSlideId)?.title;
        setToast(`Built ${title ?? 'slide'} successfully.`);
      } else if (job.status === 'failed') {
        setToast(`Build slide failed${job.errorCode ? ` (${job.errorCode})` : ''}.`);
      } else {
        setToast('Build slide was cancelled.');
      }
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Build slide failed.');
    } finally {
      setBuildSlideRunning(false);
    }
  }, [
    activeSlideId,
    buildAllRunning,
    buildSlideRunning,
    project,
    refreshProjectAndTree,
    saveSource,
    sourceDirty,
  ]);

  const verifyActiveVideo = useCallback(async () => {
    if (!activeSlideId) return;
    setVerifyVideoRunning(true);
    try {
      await apiClient.verifyVideo(activeSlideId, true);
      await refreshProjectAndTree();
      setVerifyVideoOpen(false);
      setToast('Scene source verified for 4K Presenter rendering.');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Video source could not be verified.');
    } finally {
      setVerifyVideoRunning(false);
    }
  }, [activeSlideId, refreshProjectAndTree]);

  const renderPresenterVideo = useCallback(async (slideId: string) => {
    if (videoRenderInFlight.current.has(slideId)) return;
    videoRenderInFlight.current.add(slideId);
    try {
      let job = await apiClient.renderVideo(slideId, 'high');
      setVideoRenderJobs((jobs) => ({ ...jobs, [slideId]: job }));
      while (job.status === 'queued' || job.status === 'running') {
        await new Promise((resolve) => setTimeout(resolve, 500));
        job = await apiClient.getJob(job.id);
        setVideoRenderJobs((jobs) => ({ ...jobs, [slideId]: job }));
      }
      await refreshProjectAndTree();
      if (job.status === 'succeeded') {
        setOutputRevisions((revisions) => ({
          ...revisions,
          [slideId]: (revisions[slideId] ?? 0) + 1,
        }));
        const title = project?.slides.find((slide) => slide.id === slideId)?.title ?? 'Video';
        setToast(`Rendered ${title} for Presenter at 4K.`);
      } else if (job.status === 'failed') {
        setToast(`4K Presenter render failed${job.errorCode ? ` (${job.errorCode})` : ''}.`);
      } else {
        setToast('4K Presenter render was cancelled.');
      }
    } catch (error) {
      setToast(error instanceof Error ? error.message : '4K Presenter render failed.');
    } finally {
      videoRenderInFlight.current.delete(slideId);
    }
  }, [project, refreshProjectAndTree]);

  const createSlide = useCallback(async (type: 'text' | 'video', title: string) => {
    if (!project) return;
    try {
      const activeIndex = project.slides.findIndex((slide) => slide.id === activeSlideId);
      const afterId = activeIndex >= 0 ? activeSlideId : null;
      const slide = await apiClient.createSlide(type, title, afterId ?? undefined);
      await refreshProjectAndTree();
      selectSlide(slide.id);
      setNewSlideOpen(false);
      setToast(`Created ${slide.title}`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Slide could not be created.');
    }
  }, [activeSlideId, project, refreshProjectAndTree, selectSlide]);

  const duplicateActiveSlide = useCallback(async () => {
    if (!activeSlideId) return;
    try {
      const slide = await apiClient.duplicateSlide(activeSlideId);
      await refreshProjectAndTree();
      selectSlide(slide.id);
      setToast(`Duplicated slide`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Slide could not be duplicated.');
    }
  }, [activeSlideId, refreshProjectAndTree, selectSlide]);

  const deleteActiveSlide = useCallback(async () => {
    if (!activeSlideId || !project) return;
    try {
      const index = project.slides.findIndex((slide) => slide.id === activeSlideId);
      await apiClient.deleteSlide(activeSlideId);
      await refreshProjectAndTree();
      const remaining = project.slides.filter((slide) => slide.id !== activeSlideId);
      selectSlide(remaining[Math.min(index, remaining.length - 1)]?.id ?? '');
      setDeleteSlideOpen(false);
      setToast('Deleted slide');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Slide could not be deleted.');
    }
  }, [activeSlideId, project, refreshProjectAndTree, selectSlide]);

  const moveActiveSlide = useCallback(async (direction: -1 | 1) => {
    if (!project || !activeSlideId) return;
    const index = project.slides.findIndex((slide) => slide.id === activeSlideId);
    const target = index + direction;
    if (target < 0 || target >= project.slides.length) return;
    const ids = project.slides.map((slide) => slide.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    try {
      await apiClient.reorderSlides(ids);
      await refreshProjectAndTree();
      setToast(direction < 0 ? 'Moved slide up' : 'Moved slide down');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Slide order could not be changed.');
    }
  }, [activeSlideId, project, refreshProjectAndTree]);

  useEffect(() => {
    void loadProject(() => apiClient.getProject());
  }, [loadProject]);

  useEffect(() => {
    if (!project) return;
    void apiClient.getFileTree()
      .then(setFileTree)
      .catch((error) => setToast(error instanceof Error ? error.message : 'The file tree could not be loaded.'));
  }, [project]);

  useEffect(() => {
    if (!sourceDialogOpen || sourceLoading) return;
    const frame = requestAnimationFrame(() => sourceEditorRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [sourceDialogOpen, sourceLoading, sourcePath]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        void buildSlide();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void saveSource();
      }
      if (event.key === 'Escape') setPaletteOpen(false);
    };
    const handlePopState = () => setRoute(window.location.pathname);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [buildSlide, saveSource]);

  useEffect(() => {
    const appliedTheme = theme === 'system' ? initialSystemTheme() : theme;
    document.documentElement.dataset.theme = appliedTheme;
    document.documentElement.dataset.themePreference = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      'content',
      appliedTheme === 'light' ? '#F5F5F1' : '#141614',
    );
  }, [theme]);

  const goToKitchenSink = () => {
    window.history.pushState({}, '', '/kitchen-sink');
    setRoute('/kitchen-sink');
  };
  const goToWelcome = () => {
    window.history.pushState({}, '', '/welcome');
    setRoute('/welcome');
  };
  const goToWorkspace = () => {
    window.history.pushState({}, '', '/');
    setRoute('/');
  };
  const goToPresenter = async () => {
    if (sourceDirty && !(await saveSource())) return;
    window.history.pushState({}, '', '/present');
    setRoute('/present');
  };
  const stepTheme = () => setTheme(themeCycle[(themeCycle.indexOf(theme) + 1) % themeCycle.length]);

  const welcomeScreen = (
    <WelcomeScreen
      backendError={backendError}
      recentProjects={recentProjects}
      theme={theme}
      onThemeChange={stepTheme}
      onBackToWorkspace={project ? goToWorkspace : undefined}
      onOpenDemo={() => loadProject(() => apiClient.openProject('./fixtures/demo-lecture'), './fixtures/demo-lecture')}
      onOpenPath={(path) => loadProject(() => apiClient.openProject(path), path)}
      onCreate={(path, title) => loadProject(() => apiClient.createProject(path, title), path)}
      onRetry={() => loadProject(() => apiClient.getProject())}
    />
  );

  if (route === '/kitchen-sink') return <KitchenSink onBack={() => {
    window.history.pushState({}, '', '/');
    setRoute('/');
  }} />;
  if (route === '/welcome') return <>{welcomeScreen}<Toast message={toast} onDismiss={() => setToast('')} /></>;
  if (loading && !project) return <LoadingScreen />;
  if (!project) {
    return (
      <>
        {welcomeScreen}
        <Toast message={toast} onDismiss={() => setToast('')} />
      </>
    );
  }

  const activeSlide = project.slides.find((slide) => slide.id === activeSlideId) ?? project.slides[0];
  const activeIndex = activeSlide ? project.slides.indexOf(activeSlide) : -1;
  if (route === '/present') {
    return (
      <PresenterMode
        slides={project.slides}
        activeSlideId={activeSlide?.id ?? null}
        fileTree={fileTree}
        outputRevisions={outputRevisions}
        videoRenderJobs={videoRenderJobs}
        onSelectSlide={selectSlide}
        onRenderHighQualityVideo={renderPresenterVideo}
        onExit={goToWorkspace}
        onFullscreenError={(message) => setToast(message)}
        toast={toast}
        onDismissToast={() => setToast('')}
      />
    );
  }
  const outputPath = activeSlide
    ? `slides/${activeSlide.id}/build/${activeSlide.type === 'video' ? 'scene.low.mp4' : 'slide.pdf'}`
    : null;
  const outputUrl = activeSlide
    ? `/artifacts/${activeSlide.id}/build/${activeSlide.type === 'video' ? 'scene.low.mp4' : 'slide.pdf'}`
    : '';
  const outputExists = outputPath !== null && treeContainsFile(fileTree, outputPath);
  const sourceLanguage = sourcePath.toLowerCase().endsWith('.py')
    ? 'Python'
    : sourcePath.toLowerCase().endsWith('.json')
      ? 'JSON'
      : sourcePath.toLowerCase().endsWith('.tex')
        ? 'LaTeX'
        : 'Text';
  const sourceLineCount = sourceContent.split('\n').length;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Paper OS home" onClick={(event) => {
          event.preventDefault();
          goToWorkspace();
        }}>
          <img className="brand-icon" src={paperOsAppIcon} alt="" /><span>Paper OS</span>
        </a>
        <span className="topbar-divider" />
        <div className="project-title"><strong>{project.manifest.title}</strong><Badge tone="success">Project open</Badge></div>
        <div className="topbar-actions">
          <Badge tone={apiClient.mode === 'mock' ? 'warning' : 'neutral'}>{apiClient.mode === 'mock' ? 'Mock mode' : 'Live API'}</Badge>
          <div className="topbar-group">
            <Button variant="ghost" disabled={buildAllRunning || buildSlideRunning || !project.slides.length} onClick={() => void buildAll()}>
              <Activity size={15} /> {buildAllRunning ? 'Building…' : 'Build all'}
            </Button>
            <Button variant="primary" disabled={buildAllRunning || buildSlideRunning || !activeSlide} onClick={() => void buildSlide()}>
              <Play size={14} /> {buildSlideRunning ? 'Building…' : 'Build slide'} <Kbd>⌘↵</Kbd>
            </Button>
          </div>
          <div className="topbar-group">
            <Button variant="ghost" onClick={() => setToast('Export is coming soon.')}>Export</Button>
            <Button variant="ghost" onClick={goToPresenter}>Present</Button>
          </div>
          <IconButton label={`Theme: ${theme}. Change theme`} onClick={stepTheme}>{theme === 'light' ? <Sun size={16} /> : <Moon size={16} />}</IconButton>
          <Menu label="More"><button role="menuitem" onClick={goToWelcome}>Welcome screen</button><button role="menuitem" onClick={goToKitchenSink}>Kitchen sink</button></Menu>
        </div>
      </header>
      {backendError && <div className="inline-alert" role="status">{backendError}<Button variant="ghost" onClick={() => loadProject(() => apiClient.getProject())}>Retry</Button></div>}
      <main className="workspace">
        <SplitPane
          label="Resize project sidebar"
          initial={24}
          left={
            <aside className="sidebar" aria-label="Project navigation">
              <div className="sidebar-heading"><span>PROJECT</span><IconButton label="Collapse sidebar" onClick={() => setToast('Sidebar collapse is coming soon.')}><PanelLeftClose size={15} /></IconButton></div>
              <Tabs label="Project views" value={sidebarTab} onChange={setSidebarTab} tabs={[{ value: 'slides', label: 'Slides' }, { value: 'files', label: 'Files' }]} />
              {sidebarTab === 'slides' ? (
                <section className="slide-list" aria-label="Slides">
                  <div className="list-heading">
                    <span>{project.slides.length} SLIDES</span>
                    <div className="slide-actions">
                      <IconButton label="Move slide up" disabled={activeIndex <= 0} onClick={() => moveActiveSlide(-1)}><ArrowUp size={13} /></IconButton>
                      <IconButton label="Move slide down" disabled={activeIndex < 0 || activeIndex >= project.slides.length - 1} onClick={() => moveActiveSlide(1)}><ArrowDown size={13} /></IconButton>
                      <IconButton label="Duplicate active slide" disabled={!activeSlide} onClick={() => void duplicateActiveSlide()}><Copy size={13} /></IconButton>
                      <IconButton label="Delete active slide" disabled={!activeSlide} onClick={() => setDeleteSlideOpen(true)}><Trash2 size={13} /></IconButton>
                      <IconButton label="Add slide" onClick={() => setNewSlideOpen(true)}><Plus size={15} /></IconButton>
                    </div>
                  </div>
                  {project.slides.length ? project.slides.map((slide, index) => (
                    <button className={`slide-row ${slide.id === activeSlideId ? 'selected' : ''}`} key={slide.id} onClick={() => selectSlide(slide.id)}>
                      <span className={`slide-thumb ${slide.type === 'video' ? 'video-thumb' : ''}`} aria-hidden="true">
                        {slide.type === 'video' ? <Film size={14} /> : <span>{String(index + 1).padStart(2, '0')}</span>}
                      </span>
                      <span className="slide-row-info"><strong>{slide.title}</strong><span>{slide.type} · {slide.depth}</span></span>
                      <span className="slide-status" title={slide.status}><i className={`status-dot status-${slide.status}`} /></span>
                    </button>
                  )) : <EmptyState title="No slides yet" description="Create a source-authored slide to start your project." action={<Button variant="primary" onClick={() => setNewSlideOpen(true)}><Plus size={14} /> New slide</Button>} />}
                </section>
              ) : (
                <div className="file-tree">
                  {fileTree
                    ? <FileTreeNode node={fileTree} depth={0} onOpenFile={(path) => void openSourceDialog(path)} />
                    : <p><Spinner label="Loading files" /> Loading project files…</p>}
                </div>
              )}
              <div className="sidebar-footer"><span className="connection-indicator" /> {apiClient.mode === 'mock' ? 'Mock API' : 'Backend API'}<button onClick={goToKitchenSink}>UI components</button></div>
            </aside>
          }
          right={
            <section className="work-area" aria-label="Workspace" ref={workAreaRef}>
              <div className="preview-placeholder">
                <div className="pane-label">
                  <span><BookOpen size={14} /> BUILT OUTPUT</span>
                  <div className="preview-actions">
                    {activeSlide && (
                      <>
                        <Badge tone={activeSlide.status === 'ready' ? 'success' : activeSlide.status === 'failed' ? 'danger' : activeSlide.status === 'stale' ? 'warning' : 'neutral'}>
                          {buildSlideRunning && buildSlideJob?.slideId === activeSlide.id ? 'building' : activeSlide.status}
                        </Badge>
                        <Button variant="ghost" disabled={sourceLoading} onClick={() => void goToSource()}>
                          <FileCode2 size={13} /> Go to source code
                        </Button>
                        {activeSlide.type === 'video' && activeSlide.verified === true && !sourceDirty && (
                          <Badge tone="success">Verified for 4K</Badge>
                        )}
                        {activeSlide.type === 'video' &&
                          activeSlide.status === 'ready' &&
                          activeSlide.verified !== true &&
                          outputExists &&
                          !sourceDirty && (
                            <Button variant="ghost" onClick={() => setVerifyVideoOpen(true)}>
                              Verify for 4K Presenter
                            </Button>
                          )}
                      </>
                    )}
                    {!consoleVisible && <IconButton label="Show console" onClick={() => setConsoleVisible(true)}><ChevronUp size={14} /></IconButton>}
                  </div>
                </div>
                <div className="preview-frame">
                  {activeSlide && outputExists ? activeSlide.type === 'video' ? (
                    <video
                      key={`${outputUrl}:${outputRevisions[activeSlide.id] ?? 0}`}
                      className="preview-artifact preview-video"
                      src={outputUrl}
                      poster={`/artifacts/${activeSlide.id}/build/poster.png`}
                      controls
                      preload="metadata"
                    />
                  ) : (
                    <PdfSlide
                      key={`${outputUrl}:${outputRevisions[activeSlide.id] ?? 0}`}
                      className="preview-artifact"
                      src={outputUrl}
                      pageNumber={1}
                      title="Built slide output"
                    />
                  ) : activeSlide ? (
                    <EmptyState
                      title={buildSlideRunning ? 'Building slide…' : 'No build output yet'}
                      description={buildSlideRunning ? 'The rendered output will appear here when the build finishes.' : 'Build this slide to see its rendered output.'}
                    />
                  ) : <EmptyState title="No output yet" description="Built slides appear here without exposing source in presentation mode." />}
                </div>
              </div>
              {consoleVisible && (
                <>
                  <div
                    className="console-resize-handle"
                    role="separator"
                    aria-label="Resize console panel"
                    aria-orientation="horizontal"
                    aria-valuemin={96}
                    aria-valuemax={maxConsoleHeight}
                    aria-valuenow={consoleHeight}
                    tabIndex={0}
                    onPointerDown={(event) => {
                      event.currentTarget.setPointerCapture(event.pointerId);
                      activeConsolePointer.current = event.pointerId;
                      resizeConsoleTo(event.clientY);
                    }}
                    onPointerMove={(event) => {
                      if (activeConsolePointer.current === event.pointerId) resizeConsoleTo(event.clientY);
                    }}
                    onPointerUp={(event) => {
                      if (activeConsolePointer.current === event.pointerId) activeConsolePointer.current = null;
                    }}
                    onPointerCancel={(event) => {
                      if (activeConsolePointer.current === event.pointerId) activeConsolePointer.current = null;
                    }}
                    onLostPointerCapture={() => {
                      activeConsolePointer.current = null;
                    }}
                    onKeyDown={resizeConsoleFromKeyboard}
                  />
                  <div className="console" style={{ height: consoleHeight }}>
                    <div className="console-heading">
                      <Tabs label="Workspace console" value={consoleTab} onChange={setConsoleTab} tabs={[{ value: 'build', label: 'Build log' }, { value: 'problems', label: 'Problems' }, { value: 'jobs', label: 'Jobs' }, { value: 'toolchain', label: 'Toolchain' }]} />
                      <IconButton label="Hide console" onClick={() => setConsoleVisible(false)}><ChevronDown size={14} /></IconButton>
                    </div>
                    <div className="console-content">
                      {consoleTab === 'toolchain' ? <><TerminalSquare size={15} /><span>Toolchain details load from the backend.</span><Badge tone={apiClient.mode === 'mock' ? 'warning' : 'success'}>{apiClient.mode === 'mock' ? 'Mock mode' : 'Live API'}</Badge></> :
                        consoleTab === 'problems' ? <><Check size={15} /><span>No problems reported.</span></> :
                          consoleTab === 'jobs' ? buildSlideJob ? (
                            <><Activity size={15} /><span role="status">Build slide {buildSlideJob.status} · {Math.round(buildSlideJob.progress * 100)}%</span>{buildSlideJob.errorCode && <Badge tone="danger">{buildSlideJob.errorCode}</Badge>}</>
                          ) : buildAllJob ? (
                            <><Activity size={15} /><span role="status">Build all {buildAllJob.status} · {Math.round(buildAllJob.progress * 100)}%</span>{buildAllJob.errorCode && <Badge tone="danger">{buildAllJob.errorCode}</Badge>}</>
                          ) : <><Activity size={15} /><span>{buildSlideRunning ? 'Starting build slide…' : buildAllRunning ? 'Starting build all…' : 'No active jobs.'}</span></> :
                            <><span className="console-time">Ready</span><span>Workspace loaded · {project.slides.length} slides</span></>}
                    </div>
                  </div>
                </>
              )}
            </section>
          }
        />
      </main>
      <footer className="statusbar"><span><span className="connection-indicator" /> {apiClient.mode === 'mock' ? 'Mock API connected' : 'Backend connected'}</span><span>{project.manifest.settings.aspectRatio} <span className="status-separator">·</span> Text/LaTeX output</span><button onClick={() => setPaletteOpen(true)}><Search size={13} /> Find command <Kbd>⌘K</Kbd></button></footer>
      <Dialog
        open={sourceDialogOpen}
        title={sourcePath || 'Source editor'}
        onClose={() => setSourceDialogOpen(false)}
        className="source-dialog"
      >
        <div className="source-dialog-toolbar">
          <span className="source-dialog-path"><FileCode2 size={14} /> {sourcePath}</span>
          <span className="source-dialog-language">UTF-8 · {sourceLanguage}</span>
          {sourceDirty && <Badge tone="warning">Unsaved</Badge>}
          <Button variant="ghost" disabled={!sourceDirty || sourceLoading} onClick={() => void saveSource()}>
            <Save size={13} /> Save <Kbd>⌘S</Kbd>
          </Button>
        </div>
        {activeSlide && (
          <div className="source-dialog-tabs" role="tablist" aria-label="Slide source files">
            <button
              role="tab"
              aria-selected={sourcePath.endsWith(activeSlide.type === 'video' ? 'scene.py' : 'slide.tex')}
              className={`editor-tab ${sourcePath.endsWith(activeSlide.type === 'video' ? 'scene.py' : 'slide.tex') ? 'active' : ''}`}
              disabled={sourceLoading}
              onClick={() => void openSourceDialog(activeSlide.type === 'video' ? `slides/${activeSlide.id}/scene.py` : `slides/${activeSlide.id}/slide.tex`)}
            >
              <FileCode2 size={14} /> {activeSlide.type === 'video' ? 'scene.py' : 'slide.tex'}
              <span className={sourceDirty ? 'tab-dirty' : 'tab-clean'} aria-label={sourceDirty ? 'Unsaved changes' : 'Saved'} />
            </button>
            <button
              role="tab"
              aria-selected={sourcePath.endsWith('slide.json')}
              className={`editor-tab ${sourcePath.endsWith('slide.json') ? 'active' : ''}`}
              disabled={sourceLoading}
              onClick={() => void openSourceDialog(`slides/${activeSlide.id}/slide.json`)}
            >
              <FileCode2 size={14} /> slide.json
              <span className={sourceDirty ? 'tab-dirty' : 'tab-clean'} aria-label={sourceDirty ? 'Unsaved changes' : 'Saved'} />
            </button>
          </div>
        )}
        {sourceLoading ? (
          <div className="source-dialog-loading"><Spinner label="Loading source" /> Loading {sourcePath || 'source'}…</div>
        ) : (
          <div className="source-code-editor">
            <div className="source-line-numbers" ref={sourceGutterRef} aria-hidden="true">
              {Array.from({ length: sourceLineCount }, (_, index) => <span key={index}>{index + 1}</span>)}
            </div>
            <textarea
              aria-label="Slide source"
              ref={sourceEditorRef}
              value={sourceContent}
              spellCheck={false}
              wrap="off"
              onScroll={(event) => {
                if (sourceGutterRef.current) sourceGutterRef.current.scrollTop = event.currentTarget.scrollTop;
              }}
              onChange={(event) => {
                setSourceContent(event.target.value);
                setSourceDirty(true);
              }}
            />
          </div>
        )}
        <div className="source-dialog-statusbar">
          <span>{sourceLanguage}</span>
          <span>{sourceDirty ? 'Modified' : 'Saved'}</span>
        </div>
      </Dialog>
      <Dialog
        open={verifyVideoOpen}
        title="Verify Manim source for 4K Presenter"
        onClose={() => setVerifyVideoOpen(false)}
      >
        <p className="dialog-copy">
          High-quality rendering runs this slide's Python scene locally. Review scene.py first.
          Verification is tied to the current source and is cleared when it changes.
        </p>
        {sourceDirty && <p className="dialog-copy">Save and rebuild the scene before verifying it.</p>}
        <div className="dialog-actions">
          <Button
            variant="ghost"
            onClick={() => {
              const slide = project.slides.find((item) => item.id === activeSlideId);
              setVerifyVideoOpen(false);
              if (slide?.type === 'video') void openSourceDialog(`slides/${slide.id}/scene.py`);
            }}
          >
            Review scene.py
          </Button>
          <Button
            variant="primary"
            disabled={verifyVideoRunning || sourceDirty}
            onClick={() => void verifyActiveVideo()}
          >
            {verifyVideoRunning ? 'Verifying…' : 'I reviewed this source'}
          </Button>
        </div>
      </Dialog>
      <Dialog open={newSlideOpen} title="Create slide" onClose={() => setNewSlideOpen(false)}>
        <form className="slide-form" onSubmit={(event) => {
          event.preventDefault();
          if (newSlideTitle.trim()) void createSlide(newSlideType, newSlideTitle.trim());
        }}>
          <label>Slide title<input value={newSlideTitle} onChange={(event) => setNewSlideTitle(event.target.value)} required /></label>
          <label>Slide type
            <select value={newSlideType} onChange={(event) => setNewSlideType(event.target.value as 'text' | 'video')}>
              <option value="text">Text (LaTeX)</option>
              <option value="video">Video (Manim)</option>
            </select>
          </label>
          <div className="dialog-actions"><Button type="button" variant="ghost" onClick={() => setNewSlideOpen(false)}>Cancel</Button><Button type="submit" variant="primary">Create slide</Button></div>
        </form>
      </Dialog>
      <Dialog open={deleteSlideOpen} title="Delete slide?" onClose={() => setDeleteSlideOpen(false)}>
        <p className="dialog-copy">Delete <strong>{activeSlide?.title}</strong> and its source files? This action cannot be undone.</p>
        <div className="dialog-actions"><Button variant="ghost" onClick={() => setDeleteSlideOpen(false)}>Cancel</Button><Button variant="danger" onClick={() => void deleteActiveSlide()}><Trash2 size={14} /> Delete slide</Button></div>
      </Dialog>
      <Dialog open={paletteOpen} title="Command palette" onClose={() => setPaletteOpen(false)}>
        <div className="command-search"><Search size={16} /><input autoFocus aria-label="Search commands" placeholder="Search commands…" /><Kbd>ESC</Kbd></div>
        <div className="command-list" role="listbox" aria-label="Available commands">
          {[
            ['Build current slide', '⌘ ↵'], ['Build all slides', ''], ['Open project…', ''], ['Toggle theme', ''], ['Show keyboard shortcuts', '?'],
          ].map(([label, shortcut]) => <button key={label} role="option" aria-selected="false" onClick={() => {
            setPaletteOpen(false);
            if (label === 'Toggle theme') stepTheme();
            else if (label === 'Open project…') setToast('Use the welcome screen to open a project path.');
            else if (label === 'Build current slide') void buildSlide();
            else if (label === 'Build all slides') void buildAll();
            else setToast(`${label} is coming in a later milestone.`);
          }}><span>{label}</span>{shortcut && <Kbd>{shortcut}</Kbd>}</button>)}
        </div>
        <div className="palette-footer"><Command size={13} /> Navigate with ↑ ↓ <span>Enter to select</span></div>
      </Dialog>
      <Toast message={toast} onDismiss={() => setToast('')} />
    </div>
  );
}

function treeContainsFile(node: FileNode | null, path: string): boolean {
  if (!node) return false;
  if (node.type === 'file') return node.path === path;
  return node.children?.some((child) => treeContainsFile(child, path)) ?? false;
}

function slidePageCount(slide: SlideSummary | undefined): number {
  return slide?.type === 'text' ? Math.max(1, slide.pageCount ?? 1) : 1;
}

function PresenterMode({
  slides,
  activeSlideId,
  fileTree,
  outputRevisions,
  videoRenderJobs,
  onSelectSlide,
  onRenderHighQualityVideo,
  onExit,
  onFullscreenError,
  toast,
  onDismissToast,
}: {
  slides: SlideSummary[];
  activeSlideId: string | null;
  fileTree: FileNode | null;
  outputRevisions: Record<string, number>;
  videoRenderJobs: Record<string, Job>;
  onSelectSlide: (slideId: string) => void;
  onRenderHighQualityVideo: (slideId: string) => void;
  onExit: () => void;
  onFullscreenError: (message: string) => void;
  toast: string;
  onDismissToast: () => void;
}) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentPage, setCurrentPage] = useState<{ slideId: string | null; page: number }>({
    slideId: activeSlideId,
    page: 1,
  });
  const requestedHighVideoIds = useRef(new Set<string>());
  const activeIndex = slides.findIndex((slide) => slide.id === activeSlideId);
  const activeSlide = activeIndex >= 0 ? slides[activeIndex] : undefined;
  const pageNumber = currentPage.slideId === activeSlide?.id ? currentPage.page : 1;
  const activePageCount = slidePageCount(activeSlide);
  const totalPages = slides.reduce((total, slide) => total + slidePageCount(slide), 0);
  const currentPageIndex = slides
    .slice(0, Math.max(activeIndex, 0))
    .reduce((total, slide) => total + slidePageCount(slide), 0) + (activeIndex >= 0 ? pageNumber : 0);
  const videoRenderJob = activeSlide?.type === 'video' ? videoRenderJobs[activeSlide.id] : undefined;
  const videoRenderRunning = videoRenderJob?.status === 'queued' || videoRenderJob?.status === 'running';
  const outputName = activeSlide?.type === 'video' ? 'scene.high.mp4' : 'slide.pdf';
  const outputPath = activeSlide ? `slides/${activeSlide.id}/build/${outputName}` : '';
  const outputUrl = activeSlide
    ? `/artifacts/${activeSlide.id}/build/${outputName}`
    : '';
  const outputExists = Boolean(
    outputPath &&
    treeContainsFile(fileTree, outputPath) &&
    (activeSlide?.type !== 'video' || videoRenderJob?.status === 'succeeded'),
  );
  useEffect(() => {
    if (!activeSlide || activeSlide.type !== 'video' || activeSlide.verified !== true) return;
    if (requestedHighVideoIds.current.has(activeSlide.id)) return;
    requestedHighVideoIds.current.add(activeSlide.id);
    onRenderHighQualityVideo(activeSlide.id);
  }, [activeSlide?.id, activeSlide?.type, activeSlide?.verified, onRenderHighQualityVideo]);

  const goNext = useCallback(() => {
    if (activeSlide && pageNumber < activePageCount) {
      setCurrentPage({ slideId: activeSlide.id, page: pageNumber + 1 });
      return;
    }
    const next = slides[activeIndex + 1];
    if (next) onSelectSlide(next.id);
  }, [activeIndex, activePageCount, activeSlide, onSelectSlide, pageNumber, slides]);
  const goPrevious = useCallback(() => {
    if (activeSlide && pageNumber > 1) {
      setCurrentPage({ slideId: activeSlide.id, page: pageNumber - 1 });
      return;
    }
    const previous = slides[activeIndex - 1];
    if (previous) {
      setCurrentPage({ slideId: previous.id, page: slidePageCount(previous) });
      onSelectSlide(previous.id);
    }
  }, [activeIndex, activeSlide, onSelectSlide, pageNumber, slides]);
  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      } else {
        onFullscreenError('Fullscreen mode is not available in this browser.');
      }
    } catch (error) {
      onFullscreenError(error instanceof Error ? `Fullscreen failed: ${error.message}` : 'Fullscreen failed.');
    }
  }, [onFullscreenError]);
  const exitPresenter = useCallback(async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch (error) {
        onFullscreenError(error instanceof Error ? `Could not leave fullscreen: ${error.message}` : 'Could not leave fullscreen.');
      }
    }
    onExit();
  }, [onExit, onFullscreenError]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('video, input, textarea, select')) {
        if (event.key !== 'Escape') return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        void exitPresenter();
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
        event.preventDefault();
        goNext();
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        goPrevious();
      } else if (event.key === 'Home' && slides[0]) {
        event.preventDefault();
        setCurrentPage({ slideId: slides[0].id, page: 1 });
        onSelectSlide(slides[0].id);
      } else if (event.key === 'End' && slides.length) {
        event.preventDefault();
        const last = slides[slides.length - 1]!;
        setCurrentPage({ slideId: last.id, page: slidePageCount(last) });
        onSelectSlide(last.id);
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, exitPresenter, goNext, goPrevious, onSelectSlide, slides, toggleFullscreen]);

  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', updateFullscreen);
    updateFullscreen();
    return () => document.removeEventListener('fullscreenchange', updateFullscreen);
  }, []);

  useEffect(() => {
    if (activeIndex < 0) return;
    const nearbySlides = [slides[activeIndex + 1], slides[activeIndex - 1]].filter(
      (slide): slide is SlideSummary => slide !== undefined,
    );
    const links = nearbySlides.flatMap((slide) => {
      const isVideo = slide.type === 'video';
      const fileName = isVideo ? 'poster.png' : 'slide.pdf';
      const path = `slides/${slide.id}/build/${fileName}`;
      if (!treeContainsFile(fileTree, path)) return [];
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.as = isVideo ? 'image' : 'document';
      link.href = `/artifacts/${slide.id}/build/${fileName}`;
      document.head.appendChild(link);
      return [link];
    });
    return () => links.forEach((link) => link.remove());
  }, [activeIndex, fileTree, outputRevisions, slides]);

  return (
    <>
    <main className="presenter-mode" aria-label="Presenter mode">
      <header className="presenter-toolbar">
        <span className="presenter-brand"><img className="presenter-brand-icon" src={paperOsAppIcon} alt="" /> PAPER OS PRESENT</span>
        <span className="presenter-title">{activeSlide?.title ?? 'No slide selected'}</span>
        <span className="presenter-counter">{currentPageIndex} / {totalPages}</span>
        <Button variant="ghost" onClick={() => void toggleFullscreen()}>{isFullscreen ? 'Windowed' : 'Fullscreen'} <Kbd>F</Kbd></Button>
        <Button variant="ghost" onClick={() => void exitPresenter()}>Exit presenter <Kbd>Esc</Kbd></Button>
      </header>
      <section className="presenter-stage" aria-label="Current slide">
        {activeSlide && outputExists ? activeSlide.type === 'video' ? (
          <video
            key={`${outputUrl}:${outputRevisions[activeSlide.id] ?? 0}`}
            className="presenter-artifact presenter-video"
            src={outputUrl}
            poster={`/artifacts/${activeSlide.id}/build/poster.png`}
            controls
            preload="metadata"
          />
        ) : (
          <PdfSlide
            key={`${outputUrl}:${outputRevisions[activeSlide.id] ?? 0}`}
            className="presenter-artifact"
            src={outputUrl}
            pageNumber={pageNumber}
            title={`Presentation slide: ${activeSlide.title}`}
          />
        ) : activeSlide?.type === 'video' && activeSlide.verified !== true ? (
          <div className="presenter-missing">
            <BookOpen size={30} />
            <h1>Verify this scene for 4K presentation</h1>
            <p>Exit Presenter, build its preview, then review and verify scene.py in the workspace.</p>
          </div>
        ) : activeSlide?.type === 'video' &&
          (videoRenderJob === undefined || videoRenderRunning) ? (
          <div className="presenter-missing">
            <Spinner label="Rendering 4K Presenter video" />
            <h1>Preparing 4K video…</h1>
            <p>{Math.round((videoRenderJob?.progress ?? 0) * 100)}% complete</p>
          </div>
        ) : activeSlide?.type === 'video' && videoRenderJob?.status === 'failed' ? (
          <div className="presenter-missing" role="alert">
            <BookOpen size={30} />
            <h1>4K video render failed</h1>
            <p>{videoRenderJob.errorCode ?? 'Exit Presenter and check the build log.'}</p>
          </div>
        ) : activeSlide?.type === 'video' && videoRenderJob?.status === 'cancelled' ? (
          <div className="presenter-missing">
            <BookOpen size={30} />
            <h1>4K video render cancelled</h1>
            <p>Exit Presenter and try again from the workspace.</p>
          </div>
        ) : (
          <div className="presenter-missing">
            <BookOpen size={30} />
            <h1>{activeSlide ? 'This slide has no built output' : 'No slides to present'}</h1>
            <p>{activeSlide ? 'Exit presenter mode and build this slide to present it.' : 'Add slides to this project first.'}</p>
          </div>
        )}
      </section>
      <footer className="presenter-controls">
        <Button variant="ghost" disabled={activeIndex <= 0 && pageNumber <= 1} onClick={goPrevious}>
          <ArrowLeft size={14} /> Previous
        </Button>
        <span>Use ← →, Space or Page Up / Page Down to navigate</span>
        <Button variant="ghost" disabled={activeIndex < 0 || (activeIndex >= slides.length - 1 && pageNumber >= activePageCount)} onClick={goNext}>
          Next <ArrowRight size={14} />
        </Button>
      </footer>
    </main>
    <Toast message={toast} onDismiss={onDismissToast} />
    </>
  );
}

function FileTreeNode({
  node,
  depth,
  onOpenFile,
}: {
  node: FileNode;
  depth: number;
  onOpenFile: (path: string) => void;
}) {
  if (node.type === 'directory') {
    return (
      <div className="tree-node" style={{ paddingLeft: depth ? 12 : 0 }}>
        <div className="tree-directory"><FolderOpen size={13} /> {node.name}</div>
        {node.children?.map((child) => (
          <FileTreeNode key={child.path} node={child} depth={depth + 1} onOpenFile={onOpenFile} />
        ))}
      </div>
    );
  }
  return (
    <button className="tree-file" style={{ paddingLeft: 12 + depth * 12 }} onClick={() => onOpenFile(node.path)}>
      <FileCode2 size={13} /> {node.name}
    </button>
  );
}

function initialSystemTheme(): 'dark' | 'light' {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function LoadingScreen() {
  return <main className="welcome-screen"><div className="welcome-loading"><Spinner label="Loading project" /><p>Connecting to Paper OS…</p></div></main>;
}

function WelcomeScreen({
  backendError,
  recentProjects,
  theme,
  onThemeChange,
  onBackToWorkspace,
  onOpenDemo,
  onOpenPath,
  onCreate,
  onRetry,
}: {
  backendError: string | null;
  recentProjects: string[];
  theme: ThemePreference;
  onThemeChange: () => void;
  onBackToWorkspace?: () => void;
  onOpenDemo: () => void;
  onOpenPath: (path: string) => void;
  onCreate: (path: string, title: string) => void;
  onRetry: () => void;
}) {
  const [path, setPath] = useState('');
  const [newPath, setNewPath] = useState('./my-lecture');
  const [title, setTitle] = useState('My STEM lecture');
  const [showCreate, setShowCreate] = useState(false);
  return (
    <main className="welcome-screen">
      <header className="welcome-top"><a className="brand" href="/"><img className="brand-icon" src={paperOsAppIcon} alt="" /><span>Paper OS</span></a>{onBackToWorkspace && <Button variant="ghost" onClick={onBackToWorkspace}>Workspace</Button>}<Badge tone={apiClient.mode === 'mock' ? 'warning' : 'neutral'}>{apiClient.mode === 'mock' ? 'Mock mode' : 'Local backend'}</Badge><IconButton label={`Theme: ${theme}. Change theme`} onClick={onThemeChange}>{theme === 'light' ? <Sun size={16} /> : <Moon size={16} />}</IconButton></header>
      <section className="welcome-content">
        <span className="welcome-eyebrow">TEXT & LATEX SLIDE OUTPUT</span>
        <h1>Build it.<br /><span>Present it.</span></h1>
        <p className="welcome-copy">Turn source-authored STEM slides into clean presentation output. Edit the source when you need to; view the built slide without reader controls.</p>
        {backendError && <div className="backend-alert" role="alert"><div><strong>Backend unavailable</strong><p>{backendError}</p></div><Button onClick={onRetry}>Retry</Button></div>}
        <div className="welcome-actions">
          <Button variant="primary" onClick={onOpenDemo}><Play size={16} /> Open demo project <span className="action-arrow">→</span></Button>
          <Button onClick={() => setShowCreate((current) => !current)}><FilePlus2 size={16} /> Create a project</Button>
        </div>
        {showCreate && <form className="welcome-form" onSubmit={(event) => {
          event.preventDefault();
          onCreate(newPath, title);
        }}>
          <label>Project name<input value={title} onChange={(event) => setTitle(event.target.value)} required /></label>
          <label>Folder path<input value={newPath} onChange={(event) => setNewPath(event.target.value)} required /></label>
          <Button type="submit" variant="primary">Create project</Button>
        </form>}
        <form className="open-path" onSubmit={(event) => {
          event.preventDefault();
          if (path.trim()) onOpenPath(path.trim());
        }}>
          <FolderOpen size={16} /><input aria-label="Project folder path" placeholder="Open a project by folder path…" value={path} onChange={(event) => setPath(event.target.value)} /><Button type="submit" variant="ghost">Open</Button>
        </form>
        <div className="welcome-recent"><span>RECENT PROJECTS</span>{recentProjects.length ? recentProjects.map((recentPath) => <button className="recent-empty recent-project" key={recentPath} onClick={() => onOpenPath(recentPath)}><span className="recent-icon"><FolderOpen size={17} /></span><span><strong>{recentPath.split('/').filter(Boolean).slice(-1)[0] || recentPath}</strong><small>{recentPath}</small></span><ChevronDown size={14} /></button>) : <div className="recent-empty"><span className="recent-icon"><FolderOpen size={17} /></span><span><strong>No recent projects</strong><small>Recent paths stay on this device. Project files are never stored in browser storage.</small></span><ChevronDown size={14} /></div>}</div>
        <button className="kitchen-link" onClick={() => { window.history.pushState({}, '', '/kitchen-sink'); window.dispatchEvent(new PopStateEvent('popstate')); }}>Explore the component kitchen sink <ArrowDown size={14} /></button>
      </section>
    </main>
  );
}

function KitchenSink({ onBack }: { onBack: () => void }) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [tab, setTab] = useState('buttons');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const themeNames = useMemo(() => ['dark', 'light'] as const, []);
  return (
    <main className="kitchen-page" data-theme={theme}>
      <header className="kitchen-header"><Button onClick={onBack}><ArrowUp size={14} /> Workspace</Button><h1>Component kitchen sink</h1><div className="theme-toggle">{themeNames.map((name) => <Button key={name} variant={theme === name ? 'primary' : 'ghost'} onClick={() => setTheme(name)}>{name === 'dark' ? <Moon size={14} /> : <Sun size={14} />}{name}</Button>)}</div></header>
      <p className="kitchen-intro">Accessible UI primitives in both design themes. Keyboard focus, reduced motion and semantic states are built in.</p>
      <section className="kitchen-section"><h2>Buttons & controls</h2><div className="component-row"><Button variant="primary">Primary action</Button><Button>Secondary</Button><Button variant="ghost">Ghost button</Button><Button variant="danger">Destructive</Button><IconButton label="Add item"><Plus size={16} /></IconButton><Tabs label="Example tabs" value={tab} onChange={setTab} tabs={[{ value: 'buttons', label: 'Buttons' }, { value: 'panels', label: 'Panels' }]} /></div></section>
      <section className="kitchen-section"><h2>Feedback</h2><div className="component-row"><Badge>Neutral</Badge><Badge tone="success">Ready</Badge><Badge tone="warning">Stale</Badge><Badge tone="danger">Failed</Badge><Kbd>⌘ K</Kbd><Kbd>Enter</Kbd><Spinner /><Skeleton className="kitchen-skeleton" /><Button onClick={() => setToastVisible(true)}>Show toast</Button></div><div className="component-row"><EmptyState title="Nothing here yet" description="Create a project to see your work in this space." action={<Button variant="primary">Get started</Button>} /></div></section>
      <section className="kitchen-section"><h2>Tooltip, menu & dialog</h2><div className="component-row"><Tooltip label="Helpful context for this action"><Button>Hover or focus me</Button></Tooltip><Menu label="Open menu"><button role="menuitem">First action</button><button role="menuitem">Second action</button></Menu><Button onClick={() => setDialogOpen(true)}>Open dialog</Button></div></section>
      <section className="kitchen-section"><h2>Resizable split pane</h2><div className="kitchen-split"><SplitPane left={<div className="split-demo">Project files</div>} right={<div className="split-demo">Editor workspace</div>} initial={28} /></div></section>
      <Dialog open={dialogOpen} title="Accessible dialog" onClose={() => setDialogOpen(false)}><p className="dialog-copy">Dialogs can be dismissed with Escape or the close button. Focus moves to the close control when opened.</p><Button variant="primary" onClick={() => setDialogOpen(false)}>Done</Button></Dialog>
      <Toast message={toastVisible ? 'Your settings have been saved.' : ''} onDismiss={() => setToastVisible(false)} />
    </main>
  );
}

export default App;
