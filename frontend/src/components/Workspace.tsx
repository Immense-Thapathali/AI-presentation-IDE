import { useEffect } from 'react'
import { useWorkspace } from '../hooks/useWorkspace'
import { Badge, Button, EmptyState, Skeleton, SplitPane } from '../ui'

export function Workspace() {
  const {
    health,
    project,
    selectedId,
    setSelectedId,
    error,
    loading,
    loadedPath,
    load,
  } = useWorkspace()

  useEffect(() => {
    if (!project && !loading && !error) void load()
  }, [error, load, loading, project])

  const selected =
    project?.slides.find((slide) => slide.id === selectedId) ?? null

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="SlideForge home">
          <span className="brand-mark" aria-hidden="true">
            SF
          </span>
          <span>SlideForge</span>
        </a>
        <div className="project-title">
          <strong>{project?.manifest.title ?? 'Loading project'}</strong>
          <small>{loadedPath}</small>
        </div>
        <nav aria-label="Primary">
          <a href="/workspace">Workspace</a>
          <a href="/kitchen-sink">Kitchen sink</a>
        </nav>
        <span role="status">
          <Badge tone={health?.builderMode === 'mock' ? 'warning' : 'muted'}>
            {health?.builderMode === 'mock'
              ? 'MOCK API · NO REAL RENDER'
              : 'CHECKING API'}
          </Badge>
        </span>
      </header>
      {error && (
        <div className="error-banner" role="alert">
          {error}
          <Button
            size="small"
            onClick={() => void load(loadedPath ?? undefined)}
          >
            Retry
          </Button>
        </div>
      )}
      <main className="workspace">
        <SplitPane
          left={
            <aside className="slide-list" aria-label="Slides">
              <div className="section-heading">
                <span>Slides</span>
                <span>{project?.slides.length ?? 0}</span>
              </div>
              {loading && !project ? (
                <>
                  <Skeleton />
                  <Skeleton />
                  <Skeleton />
                </>
              ) : null}
              {project && project.slides.length === 0 ? (
                <EmptyState
                  title="No slides"
                  detail="This project has no slides yet. Slide editing arrives in F2."
                />
              ) : null}
              <ol className="slide-items">
                {project?.slides.map((slide, index) => (
                  <li
                    key={slide.id}
                    className={
                      slide.id === selectedId
                        ? 'slide-item active'
                        : 'slide-item'
                    }
                  >
                    <button
                      className="slide-row"
                      type="button"
                      aria-current={
                        slide.id === selectedId ? 'true' : undefined
                      }
                      onClick={() => setSelectedId(slide.id)}
                    >
                      <span className="slide-index">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span>
                        <strong>{slide.title}</strong>
                        <small>
                          {slide.type} ·{' '}
                          <Badge
                            tone={slide.status === 'ready' ? 'ready' : 'stale'}
                          >
                            {slide.status}
                          </Badge>
                        </small>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </aside>
          }
          middle={
            <section className="canvas-panel" aria-label="Workspace canvas">
              <div className="canvas-toolbar">
                <span>Project workspace</span>
                <span className="mock-watermark">F1 SHELL</span>
              </div>
              <div className="slide-canvas" aria-label="Mock slide preview">
                <span className="eyebrow">
                  {selected?.id ?? 'NO SELECTION'}
                </span>
                <h1>{selected?.title ?? 'Open a project to begin'}</h1>
                <p>
                  {selected
                    ? 'Editor and build controls arrive in F2/F3. This is a mock shell preview only.'
                    : 'Use the Welcome screen to open or create a project.'}
                </p>
                <span className="canvas-mock-label">MOCK OUTPUT</span>
              </div>
            </section>
          }
          right={
            <aside className="inspector" aria-label="Project details">
              <h2>Project</h2>
              {project ? (
                <dl className="project-details">
                  <dt>Author</dt>
                  <dd>{project.manifest.author}</dd>
                  <dt>Aspect ratio</dt>
                  <dd>{project.manifest.settings.aspectRatio}</dd>
                  <dt>Slides</dt>
                  <dd>{project.manifest.slides.length}</dd>
                  <dt>Project path</dt>
                  <dd>
                    <code>{loadedPath}</code>
                  </dd>
                </dl>
              ) : (
                <Skeleton />
              )}
              <h2>Toolchain</h2>
              {health ? (
                <ul className="toolchain-list">
                  {Object.entries(health.tools).map(([name, tool]) => (
                    <li key={name}>
                      <span>{name}</span>
                      <Badge tone={tool.found ? 'ready' : 'stale'}>
                        {tool.found ? 'found' : 'missing'}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <Skeleton />
              )}
              <p className="empty">
                Mock mode: toolchain state is illustrative; no build ran.
              </p>
            </aside>
          }
        />
      </main>
      <footer className="instrument-statusbar" aria-label="Workspace status">
        <span>{health?.builderMode === 'mock' ? 'Mock API' : 'Live API'}</span>
        <span>{project?.slides.length ?? 0} slides</span>
        <span>{loadedPath ?? 'No project'}</span>
        <span className="status-spacer" />
        <span>
          {selected ? `${selected.type} · ${selected.status}` : 'No selection'}
        </span>
        <span>Mock · no render</span>
      </footer>
    </div>
  )
}
