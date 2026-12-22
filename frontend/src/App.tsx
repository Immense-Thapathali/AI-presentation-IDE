import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDown, ArrowUp, ChevronDown, Command, FileCode2,
  FilePlus2, FolderOpen, Layers3, Moon, PanelLeftClose, Play, Plus, Search, Sun,
  X,
} from 'lucide-react';
import { apiClient } from './api/client';
import type { Diagnostic, FileNode, Health, Job, Project, SlideDepth } from './api/types';
import { useStudioStore, type ThemePreference } from './state/studio';
import { useWorkspaceStore } from './state/workspace';
import {
  Badge, Button, Dialog, EmptyState, IconButton, Kbd, Menu, Skeleton, Spinner, SplitPane,
  Tabs, Toast, Tooltip,
} from './ui';
import { pathLanguage } from './editor/language';
import { FileTree } from './panels/FileTree';
import { SlideList } from './panels/SlideList';
import { PreviewPane } from './panels/PreviewPane';
import { Console } from './panels/Console';
import { ALL_DEPTHS } from './presenter/depthFilter';
import { PresentRoute } from './presenter/PresentRoute';
import { PresenterViewRoute } from './presenter/PresenterViewRoute';
import { PreflightDialog } from './presenter/PreflightDialog';

const CodeEditor = lazy(() => import('./editor/CodeEditor'));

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
  const openFiles = useWorkspaceStore((state) => state.openFiles);
  const activeFilePath = useWorkspaceStore((state) => state.activeFilePath);
  const diagnostics = useWorkspaceStore((state) => state.diagnostics);
  const jobs = useWorkspaceStore((state) => state.jobs);
  const logLines = useWorkspaceStore((state) => state.logLines);
  const jumpTarget = useWorkspaceStore((state) => state.jumpTarget);
  const conflict = useWorkspaceStore((state) => state.conflict);
  const openFile = useWorkspaceStore((state) => state.openFile);
  const closeFile = useWorkspaceStore((state) => state.closeFile);
  const setActiveFile = useWorkspaceStore((state) => state.setActiveFile);
  const updateFileContent = useWorkspaceStore((state) => state.updateFileContent);
  const saveFile = useWorkspaceStore((state) => state.saveFile);
  const reloadFile = useWorkspaceStore((state) => state.reloadFile);
  const dismissConflict = useWorkspaceStore((state) => state.dismissConflict);
  const setDiagnostics = useWorkspaceStore((state) => state.setDiagnostics);
  const mergeDiagnostics = useWorkspaceStore((state) => state.mergeDiagnostics);
  const setJobs = useWorkspaceStore((state) => state.setJobs);
  const upsertJob = useWorkspaceStore((state) => state.upsertJob);
  const appendLog = useWorkspaceStore((state) => state.appendLog);
  const jumpTo = useWorkspaceStore((state) => state.jumpTo);
  const clearJump = useWorkspaceStore((state) => state.clearJump);
  const resetWorkspace = useWorkspaceStore((state) => state.reset);
  const [fileTree, setFileTree] = useState<FileNode | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [sidebarTab, setSidebarTab] = useState('slides');
  const [consoleTab, setConsoleTab] = useState('build');
  const [route, setRoute] = useState(window.location.pathname);
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [presenterDepths, setPresenterDepths] = useState<Set<SlideDepth>>(new Set(ALL_DEPTHS));
  const presenterWindowRef = useRef<Window | null>(null);
  const openSlideIds = useRef(new Set<string>());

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

  useEffect(() => {
    void loadProject(() => apiClient.getProject());
  }, [loadProject]);

  useEffect(() => {
    if (!project) {
      resetWorkspace();
      setFileTree(null);
      setHealth(null);
      openSlideIds.current.clear();
      return;
    }
    let cancelled = false;
    void apiClient.getFileTree().then((tree) => { if (!cancelled) setFileTree(tree); }).catch(() => {});
    void apiClient.getHealth().then((value) => { if (!cancelled) setHealth(value); }).catch(() => {});
    void apiClient.listDiagnostics().then((value) => { if (!cancelled) setDiagnostics(value); }).catch(() => {});
    void apiClient.listJobs().then((value) => { if (!cancelled) setJobs(value); }).catch(() => {});
    return () => { cancelled = true; };
  }, [project, resetWorkspace, setDiagnostics, setJobs]);

  useEffect(() => {
    if (!project) return undefined;
    const unsubscribe = apiClient.subscribeEvents((name, data) => {
      if (name === 'job.created' || name === 'job.updated') upsertJob((data as { job: Job }).job);
      else if (name === 'job.log') {
        const payload = data as { stream: 'stdout' | 'stderr'; line: string };
        appendLog({ stream: payload.stream, line: payload.line });
      } else if (name === 'diagnostics.updated') {
        const payload = data as { slideId: string; diagnostics: Diagnostic[] };
        mergeDiagnostics(payload.slideId, payload.diagnostics);
      } else if (name === 'project.reloaded') {
        setProject((data as { project: Project }).project);
      }
    });
    return unsubscribe;
  }, [project, appendLog, mergeDiagnostics, setProject, upsertJob]);

  const defaultSourcePath = useCallback((slideId: string) => {
    const slide = project?.slides.find((entry) => entry.id === slideId);
    return slide?.type === 'video' ? `slides/${slideId}/scene.py` : `slides/${slideId}/slide.tex`;
  }, [project]);

  useEffect(() => {
    if (!activeSlideId || openSlideIds.current.has(activeSlideId)) return;
    openSlideIds.current.add(activeSlideId);
    void openFile(defaultSourcePath(activeSlideId));
  }, [activeSlideId, defaultSourcePath, openFile]);

  const handleBuild = useCallback(async (scope: 'slide' | 'all') => {
    try {
      const job = await apiClient.createBuild(scope, scope === 'slide' ? activeSlideId : null);
      upsertJob(job);
      setConsoleTab('build');
      setToast(scope === 'slide' ? 'Build started for the current slide.' : 'Build started for all slides.');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Build could not be started.');
    }
  }, [activeSlideId, upsertJob]);

  const handleCancelJob = useCallback(async (id: string) => {
    try {
      const job = await apiClient.cancelJob(id);
      upsertJob(job);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Job could not be cancelled.');
    }
  }, [upsertJob]);

  const handleJumpToDiagnostic = useCallback((diagnostic: Diagnostic) => {
    const slideId = diagnostic.slideId ?? activeSlideId;
    if (!slideId) return;
    const path = diagnostic.file ? `slides/${slideId}/${diagnostic.file}` : defaultSourcePath(slideId);
    selectSlide(slideId);
    void openFile(path).then(() => jumpTo({ path, line: diagnostic.line, column: diagnostic.column }));
  }, [activeSlideId, defaultSourcePath, jumpTo, openFile, selectSlide]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        void handleBuild('slide');
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (activeFilePath) void saveFile(activeFilePath);
      }
      if (event.key === 'F5' || ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key === 'Enter')) {
        event.preventDefault();
        if (project) setPreflightOpen(true);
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
  }, [activeFilePath, handleBuild, saveFile, project]);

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
  const resolvedTheme = theme === 'system' ? initialSystemTheme() : theme;

  const handleStartPresenting = (depths: Set<SlideDepth>) => {
    setPreflightOpen(false);
    setPresenterDepths(depths);
    window.history.pushState({}, '', '/present');
    setRoute('/present');
    presenterWindowRef.current = window.open('/presenter-view', 'slideforge-presenter-view', 'width=960,height=640');
  };
  const handleExitPresent = () => {
    presenterWindowRef.current?.close();
    presenterWindowRef.current = null;
    goToWorkspace();
  };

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
  if (route === '/presenter-view') return <PresenterViewRoute theme={resolvedTheme} />;
  if (route === '/welcome') return <>{welcomeScreen}<Toast message={toast} onDismiss={() => setToast('')} /></>;
  if (route === '/present') {
    return project
      ? <PresentRoute project={project} initialDepths={presenterDepths} theme={resolvedTheme} onExit={handleExitPresent} />
      : <LoadingScreen />;
  }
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
  const activeFile = openFiles.find((file) => file.path === activeFilePath) ?? null;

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
          <Button variant="ghost" onClick={() => void handleBuild('all')}><Activity size={15} /> Build all</Button>
          <Button variant="primary" onClick={() => void handleBuild('slide')} disabled={!activeSlideId}><Play size={14} /> Build slide <Kbd>⌘↵</Kbd></Button>
          <Button variant="ghost" onClick={() => setToast('Export is coming soon.')}>Export</Button>
          <Button variant="ghost" onClick={() => setPreflightOpen(true)}><Play size={14} /> Present <Kbd>F5</Kbd></Button>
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
                <SlideList
                  slides={project.slides}
                  activeSlideId={activeSlideId}
                  onSelect={selectSlide}
                  onCreate={() => setToast('Slide creation is coming soon.')}
                />
              ) : (
                <FileTree
                  root={fileTree}
                  activePath={activeFilePath}
                  onOpen={(path) => void openFile(path)}
                />
              )}
              <div className="sidebar-footer"><span className="connection-indicator" /> {apiClient.mode === 'mock' ? 'Mock API' : 'Backend API'}<button onClick={goToKitchenSink}>UI components</button></div>
            </aside>
          }
          right={
            <section className="work-area" aria-label="Workspace">
              <div className="editor-tabs" role="tablist" aria-label="Open files">
                {openFiles.map((file) => (
                  <span key={file.path} className={`editor-tab ${file.path === activeFilePath ? 'active' : ''}`}>
                    <button type="button" role="tab" aria-selected={file.path === activeFilePath} onClick={() => setActiveFile(file.path)}>
                      <FileCode2 size={14} /> {file.path.split('/').pop()}
                    </button>
                    <span className={file.dirty ? 'tab-dirty' : 'tab-clean'} aria-label={file.dirty ? 'Unsaved changes' : 'Saved'} />
                    <IconButton label={`Close ${file.path}`} onClick={() => closeFile(file.path)}><X size={12} /></IconButton>
                  </span>
                ))}
                <div className="editor-tab-actions">
                  <Button variant="ghost" onClick={() => setToast('Split view selected.')}>Split</Button>
                  <Button variant="ghost" onClick={() => setToast('Code-only preset selected.')}>Code only</Button>
                  <Button variant="ghost" onClick={() => setToast('Preview-only preset selected.')}>Preview only</Button>
                </div>
              </div>
              <section className="source-preview-row">
                <section className="source-pane" aria-label="Source editor">
                  <div className="pane-label">
                    <span><FileCode2 size={14} /> SOURCE EDITOR</span>
                    <span>{activeFilePath ?? 'No file open'}</span>
                  </div>
                  {activeFile ? (
                    activeFile.loading ? (
                      <div className="editor-skeleton" aria-label="Loading file"><Spinner label="Loading file" /></div>
                    ) : activeFile.error ? (
                      <EmptyState title="File could not be loaded" description={activeFile.error} />
                    ) : (
                      <Suspense fallback={<div className="editor-skeleton" aria-label="Loading editor"><Spinner label="Loading editor" /></div>}>
                        <CodeEditor
                          path={activeFile.path}
                          value={activeFile.content}
                          language={pathLanguage(activeFile.path)}
                          diagnostics={diagnostics.filter((diagnostic) => activeFile.path.endsWith(diagnostic.file ?? '\0'))}
                          jumpToLine={jumpTarget?.path === activeFile.path ? jumpTarget : undefined}
                          onJumpHandled={clearJump}
                          onChange={(content) => updateFileContent(activeFile.path, content)}
                        />
                      </Suspense>
                    )
                  ) : (
                    <EmptyState title="Welcome to your workspace" description="Select a slide or open a file from the Files tab to begin editing." />
                  )}
                </section>
                <PreviewPane slide={activeSlide ?? null} />
              </section>
              <Console
                tab={consoleTab}
                onTabChange={setConsoleTab}
                logLines={logLines}
                diagnostics={diagnostics}
                jobs={jobs}
                health={health}
                onJumpToDiagnostic={handleJumpToDiagnostic}
                onCancelJob={(id) => void handleCancelJob(id)}
              />
            </section>
          }
        />
      </main>
      <footer className="statusbar"><span><span className="connection-indicator" /> {apiClient.mode === 'mock' ? 'Mock API connected' : 'Backend connected'}</span><span>{project.manifest.settings.aspectRatio} <span className="status-separator">·</span> Source-first workspace</span><button onClick={() => setPaletteOpen(true)}><Search size={13} /> Find command <Kbd>⌘K</Kbd></button></footer>
      <Dialog open={!!conflict} title="File changed on disk" onClose={dismissConflict}>
        <p className="dialog-copy">
          This file was modified outside your editor since it was last read. Reload the latest version to discard
          your local changes, or overwrite with your current edits.
        </p>
        <div className="component-row">
          <Button variant="primary" onClick={() => { if (conflict) void reloadFile(conflict.path); }}>Reload latest</Button>
          <Button variant="danger" onClick={() => {
            if (!conflict) return;
            const file = openFiles.find((entry) => entry.path === conflict.path);
            dismissConflict();
            if (file) void apiClient.writeFile(file.path, file.content).then(() => reloadFile(file.path));
          }}>Overwrite anyway</Button>
        </div>
      </Dialog>
      <Dialog open={paletteOpen} title="Command palette" onClose={() => setPaletteOpen(false)}>
        <div className="command-search"><Search size={16} /><input autoFocus aria-label="Search commands" placeholder="Search commands…" /><Kbd>ESC</Kbd></div>
        <div className="command-list" role="listbox" aria-label="Available commands">
          {[
            ['Build current slide', '⌘ ↵'], ['Build all slides', ''], ['Present', 'F5'], ['Open project…', ''], ['Toggle theme', ''], ['Show keyboard shortcuts', '?'],
          ].map(([label, shortcut]) => <button key={label} role="option" aria-selected="false" onClick={() => {
            setPaletteOpen(false);
            if (label === 'Toggle theme') stepTheme();
            else if (label === 'Open project…') setToast('Use the welcome screen to open a project path.');
            else if (label === 'Present') setPreflightOpen(true);
            else if (label === 'Build current slide') void handleBuild('slide');
            else if (label === 'Build all slides') void handleBuild('all');
            else setToast(`${label} is coming in a later milestone.`);
          }}><span>{label}</span>{shortcut && <Kbd>{shortcut}</Kbd>}</button>)}
        </div>
        <div className="palette-footer"><Command size={13} /> Navigate with ↑ ↓ <span>Enter to select</span></div>
      </Dialog>
      <PreflightDialog
        open={preflightOpen}
        slides={project.slides}
        onClose={() => setPreflightOpen(false)}
        onStart={handleStartPresenting}
      />
      <Toast message={toast} onDismiss={() => setToast('')} />
    </div>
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
