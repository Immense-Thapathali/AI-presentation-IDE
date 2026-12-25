import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDown, ArrowUp, BookOpen, Check, ChevronDown, Command, Copy, FileCode2,
  FilePlus2, Film, FolderOpen, Layers3, Moon, PanelLeftClose, Play, Plus, Save, Search, Sun, Trash2,
  TerminalSquare,
} from 'lucide-react';
import { apiClient } from './api/client';
import type { FileNode, Job } from './api/types';
import { useStudioStore, type ThemePreference } from './state/studio';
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
  const [route, setRoute] = useState(window.location.pathname);
  const [fileTree, setFileTree] = useState<FileNode | null>(null);
  const [sourcePath, setSourcePath] = useState('');
  const [sourceContent, setSourceContent] = useState('');
  const [sourceHash, setSourceHash] = useState<string>();
  const [sourceDirty, setSourceDirty] = useState(false);
  const [sourceLoading, setSourceLoading] = useState(false);
  const sourceEditorRef = useRef<HTMLTextAreaElement>(null);
  const [newSlideOpen, setNewSlideOpen] = useState(false);
  const [deleteSlideOpen, setDeleteSlideOpen] = useState(false);
  const [newSlideTitle, setNewSlideTitle] = useState('New slide');
  const [newSlideType, setNewSlideType] = useState<'text' | 'video'>('text');
  const [buildSlideRunning, setBuildSlideRunning] = useState(false);
  const [buildSlideJob, setBuildSlideJob] = useState<Job | null>(null);
  const [buildAllRunning, setBuildAllRunning] = useState(false);
  const [buildAllJob, setBuildAllJob] = useState<Job | null>(null);
  const [outputRevision, setOutputRevision] = useState(() => Date.now());

  const loadProject = useCallback(async (
    action: () => Promise<Awaited<ReturnType<typeof apiClient.getProject>>>,
    recentPath?: string,
  ) => {
    setLoading(true);
    try {
      setProject(await action());
      if (recentPath) addRecentProject(recentPath);
      setBackendError(null);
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

  const goToSource = useCallback(async () => {
    const slide = project?.slides.find((item) => item.id === activeSlideId) ?? project?.slides[0];
    if (!slide) return;
    const path = slide.type === 'video'
      ? `slides/${slide.id}/scene.py`
      : `slides/${slide.id}/slide.tex`;
    if (sourceDirty && sourcePath !== path && !(await saveSource())) return;
    if (sourcePath !== path && !(await openSource(path))) return;
    requestAnimationFrame(() => sourceEditorRef.current?.focus());
  }, [activeSlideId, openSource, project, saveSource, sourceDirty, sourcePath]);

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
      setOutputRevision((revision) => revision + 1);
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
      setOutputRevision((revision) => revision + 1);
      if (job.status === 'succeeded') {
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
    if (!project || !activeSlideId) return;
    const slide = project.slides.find((item) => item.id === activeSlideId);
    if (!slide) return;
    const path = slide.type === 'video'
      ? `slides/${slide.id}/scene.py`
      : `slides/${slide.id}/slide.tex`;
    void openSource(path);
  }, [activeSlideId, project, openSource]);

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
    document.documentElement.dataset.theme = theme === 'system' ? initialSystemTheme() : theme;
    document.documentElement.dataset.themePreference = theme;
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
  const outputPath = activeSlide
    ? `slides/${activeSlide.id}/build/${activeSlide.type === 'video' ? 'scene.low.mp4' : 'slide.pdf'}`
    : null;
  const outputUrl = activeSlide
    ? `/artifacts/${activeSlide.id}/build/${activeSlide.type === 'video' ? 'scene.low.mp4' : 'slide.pdf'}?v=${outputRevision}`
    : '';
  const outputExists = outputPath !== null && treeContainsFile(fileTree, outputPath);
  const sourceLanguage = sourcePath.toLowerCase().endsWith('.py')
    ? 'Python'
    : sourcePath.toLowerCase().endsWith('.json')
      ? 'JSON'
      : sourcePath.toLowerCase().endsWith('.tex')
        ? 'LaTeX'
        : 'Text';

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="SlideForge home" onClick={(event) => {
          event.preventDefault();
          goToWorkspace();
        }}>
          <span className="brand-icon"><Layers3 size={17} /></span><span>slideforge</span>
        </a>
        <span className="topbar-divider" />
        <div className="project-title"><strong>{project.manifest.title}</strong><Badge tone="success">Project open</Badge></div>
        <div className="topbar-actions">
          <Badge tone={apiClient.mode === 'mock' ? 'warning' : 'neutral'}>{apiClient.mode === 'mock' ? 'Mock mode' : 'Live API'}</Badge>
          <Button variant="ghost" disabled={buildAllRunning || buildSlideRunning || !project.slides.length} onClick={() => void buildAll()}>
            <Activity size={15} /> {buildAllRunning ? 'Building…' : 'Build all'}
          </Button>
          <Button variant="primary" disabled={buildAllRunning || buildSlideRunning || !activeSlide} onClick={() => void buildSlide()}>
            <Play size={14} /> {buildSlideRunning ? 'Building…' : 'Build slide'} <Kbd>⌘↵</Kbd>
          </Button>
          <Button variant="ghost" onClick={() => setToast('Export is coming soon.')}>Export</Button>
          <Button variant="ghost" onClick={() => setToast('Presenter is coming soon.')}>Present</Button>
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
                    ? <FileTreeNode node={fileTree} depth={0} onOpenFile={(path) => void openSource(path)} />
                    : <p><Spinner label="Loading files" /> Loading project files…</p>}
                </div>
              )}
              <div className="sidebar-footer"><span className="connection-indicator" /> {apiClient.mode === 'mock' ? 'Mock API' : 'Backend API'}<button onClick={goToKitchenSink}>UI components</button></div>
            </aside>
          }
          right={
            <section className="work-area" aria-label="Workspace">
              <div className="editor-tabs">
                {activeSlide && (
                  <>
                    <button
                      className={`editor-tab ${sourcePath.endsWith(activeSlide.type === 'video' ? 'scene.py' : 'slide.tex') ? 'active' : ''}`}
                      onClick={() => void openSource(activeSlide.type === 'video' ? `slides/${activeSlide.id}/scene.py` : `slides/${activeSlide.id}/slide.tex`)}
                    >
                      <FileCode2 size={14} /> {activeSlide.type === 'video' ? 'scene.py' : 'slide.tex'}
                      <span className={sourceDirty ? 'tab-dirty' : 'tab-clean'} aria-label={sourceDirty ? 'Unsaved changes' : 'Saved'} />
                    </button>
                    <button
                      className={`editor-tab ${sourcePath.endsWith('slide.json') ? 'active' : ''}`}
                      onClick={() => void openSource(`slides/${activeSlide.id}/slide.json`)}
                    >
                      <FileCode2 size={14} /> slide.json
                      <span className={sourceDirty ? 'tab-dirty' : 'tab-clean'} aria-label={sourceDirty ? 'Unsaved changes' : 'Saved'} />
                    </button>
                  </>
                )}
                <div className="editor-tab-actions">
                  <Button variant="ghost" disabled={!sourceDirty} onClick={() => void saveSource()}><Save size={13} /> Save <Kbd>⌘S</Kbd></Button>
                </div>
              </div>
              <section className="source-placeholder" aria-label="Source editor">
                <div className="pane-label"><span><FileCode2 size={14} /> SOURCE EDITOR</span><span>UTF-8 · {sourceLanguage}</span></div>
                {activeSlide ? (
                  <div className="editor-empty source-editor">
                    {sourceLoading ? <><Spinner label="Loading source" /><p>Loading {sourcePath || 'source'}…</p></> : (
                      <>
                        <div className="source-editor-heading"><span>{sourcePath || 'No source selected'}</span>{sourceDirty && <Badge tone="warning">Unsaved</Badge>}</div>
                        <textarea
                          aria-label="Slide source"
                          ref={sourceEditorRef}
                          value={sourceContent}
                          spellCheck={false}
                          onChange={(event) => {
                            setSourceContent(event.target.value);
                            setSourceDirty(true);
                          }}
                        />
                      </>
                    )}
                  </div>
                ) : <EmptyState title="Welcome to your workspace" description="Your project is ready. Add a slide or open a source file to begin." />}
                <div className="preview-placeholder">
                  <div className="pane-label">
                    <span><BookOpen size={14} /> BUILT OUTPUT</span>
                    {activeSlide && (
                      <div className="preview-actions">
                        <Badge tone={activeSlide.status === 'ready' ? 'success' : activeSlide.status === 'failed' ? 'danger' : activeSlide.status === 'stale' ? 'warning' : 'neutral'}>
                          {buildSlideRunning && buildSlideJob?.slideId === activeSlide.id ? 'building' : activeSlide.status}
                        </Badge>
                        <Button variant="ghost" disabled={sourceLoading} onClick={() => void goToSource()}>
                          <FileCode2 size={13} /> Go to source code
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="preview-frame">
                    {activeSlide && outputExists ? activeSlide.type === 'video' ? (
                      <video
                        key={outputUrl}
                        className="preview-artifact preview-video"
                        src={outputUrl}
                        poster={`/artifacts/${activeSlide.id}/build/poster.png?v=${outputRevision}`}
                        controls
                      />
                    ) : (
                      <iframe
                        key={outputUrl}
                        className="preview-artifact"
                        src={outputUrl}
                        title="Built slide PDF"
                      />
                    ) : activeSlide ? (
                      <EmptyState
                        title={buildSlideRunning ? 'Building slide…' : 'No build output yet'}
                        description={buildSlideRunning ? 'The rendered output will appear here when the build finishes.' : 'Build this slide to see its rendered output.'}
                      />
                    ) : <EmptyState title="No output yet" description="Built slides appear here without exposing source in presentation mode." />}
                  </div>
                </div>
              </section>
              <div className="console">
                <Tabs label="Workspace console" value={consoleTab} onChange={setConsoleTab} tabs={[{ value: 'build', label: 'Build log' }, { value: 'problems', label: 'Problems' }, { value: 'jobs', label: 'Jobs' }, { value: 'toolchain', label: 'Toolchain' }]} />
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
            </section>
          }
        />
      </main>
      <footer className="statusbar"><span><span className="connection-indicator" /> {apiClient.mode === 'mock' ? 'Mock API connected' : 'Backend connected'}</span><span>{project.manifest.settings.aspectRatio} <span className="status-separator">·</span> Source-first workspace</span><button onClick={() => setPaletteOpen(true)}><Search size={13} /> Find command <Kbd>⌘K</Kbd></button></footer>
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
  return <main className="welcome-screen"><div className="welcome-loading"><Spinner label="Loading project" /><p>Connecting to SlideForge…</p></div></main>;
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
      <header className="welcome-top"><a className="brand" href="/"><span className="brand-icon"><Layers3 size={17} /></span>slideforge</a>{onBackToWorkspace && <Button variant="ghost" onClick={onBackToWorkspace}>Workspace</Button>}<Badge tone={apiClient.mode === 'mock' ? 'warning' : 'neutral'}>{apiClient.mode === 'mock' ? 'Mock mode' : 'Local backend'}</Badge><IconButton label={`Theme: ${theme}. Change theme`} onClick={onThemeChange}>{theme === 'light' ? <Sun size={16} /> : <Moon size={16} />}</IconButton></header>
      <section className="welcome-content">
        <span className="welcome-eyebrow">SOURCE-FIRST PRESENTATION STUDIO</span>
        <h1>Make ideas<br /><span>clearer.</span></h1>
        <p className="welcome-copy">An IDE for thoughtful, source-authored STEM slides. Your work stays in files you can read, edit, and version.</p>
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
