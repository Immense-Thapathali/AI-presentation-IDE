import { useState } from 'react'
import {
  ArrowRight,
  Atom,
  Folder,
  FolderOpen,
  Moon,
  Plus,
  Presentation,
  Sun,
} from 'lucide-react'
import { navigate } from '../routing'
import { Field } from '../components/Field'
import {
  Badge,
  BrandMark,
  Button,
  EmptyState,
  IconButton,
  Spinner,
} from '../ui'
import { useWorkspaceStore } from '../store/workspace'
import { apiMode } from '../api'
import type { DeckEngine, LatexCompiler } from '../api/types'
import { ENGINES, LATEX_COMPILERS } from '../features/engines'
import { resolveTheme, settingsStore } from '../features/commands/settingsStore'
import { useSettings } from '../features/commands/useSettings'
import {
  confirmLeave,
  openDocument,
  recentProjects,
  rememberProject,
  useDocumentStore,
} from '../features/documents/session'

const demoPath =
  apiMode === 'mock'
    ? './demo-lecture'
    : import.meta.env.VITE_DEMO_PROJECT_PATH || './fixtures/demo-lecture'
const maxwellDemoPath =
  apiMode === 'live'
    ? import.meta.env.VITE_DEMO_MAXWELL_PROJECT_PATH ||
      './fixtures/maxwell-equations'
    : null
const projectName = (path: string) =>
  path.split(/[\\/]/).filter(Boolean).pop() ?? path

const focusField = (id: string) => {
  const input = document.getElementById(id) as HTMLInputElement | null
  input?.focus()
  input?.select()
}

export function Welcome() {
  const { loading, error, load, createProject, clearError } =
    useWorkspaceStore()
  const { busy: documentBusy, error: documentError } = useDocumentStore()
  const { settings } = useSettings()
  const dark = resolveTheme(settings.theme) === 'graphite'
  const [openPath, setOpenPath] = useState(demoPath)
  const [createPath, setCreatePath] = useState('./new-lecture')
  const [title, setTitle] = useState('My STEM Lecture')
  const [engine, setEngine] = useState<DeckEngine>('beamer')
  const [latexCompiler, setLatexCompiler] = useState<LatexCompiler>('pdflatex')
  const [recent, setRecent] = useState(recentProjects)
  const [createCollision, setCreateCollision] = useState(false)
  const remember = (path: string) => {
    setRecent(rememberProject(path))
  }
  const enter = async (path: string) => {
    if (apiMode === 'live' && /\.pos$/i.test(path)) {
      await openDocument(path)
      return
    }
    if (!confirmLeave()) return
    await load(path)
    const state = useWorkspaceStore.getState()
    if (state.error) return
    remember(path)
    navigate('/workspace')
  }
  const create = async () => {
    if (!confirmLeave()) return
    setCreateCollision(false)
    await createProject(createPath, title, engine, latexCompiler)
    const createError = useWorkspaceStore.getState().error
    if (createError?.startsWith('INVALID_PROJECT:')) {
      setCreateCollision(true)
      return
    }
    if (!createError) {
      remember(createPath)
      navigate('/workspace')
    }
  }

  return (
    <div className="welcome-page">
      <header className="welcome-brand">
        <div className="brand">
          <BrandMark />
          <span>Paper OS</span>
          <span className="product-badge">Slide</span>
        </div>
        <div className="welcome-brand-end">
          <Badge tone={apiMode === 'mock' ? 'warning' : 'muted'}>
            {apiMode === 'mock' ? 'Mock mode' : 'Live API'}
          </Badge>
          <IconButton
            label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={() =>
              settingsStore.update({ theme: dark ? 'paper' : 'graphite' })
            }
          >
            {dark ? (
              <Sun size={16} aria-hidden="true" />
            ) : (
              <Moon size={16} aria-hidden="true" />
            )}
          </IconButton>
        </div>
      </header>
      <main className="welcome-main">
        <div className="welcome-copy">
          <p className="eyebrow">Source-first STEM presentations</p>
          <h1>
            Open your lecture.
            <span>Build the output.</span>
          </h1>
          <p>
            Write slides in LaTeX or Typst with Manim, preview the real output
            and present, all from a local project.{' '}
            {apiMode === 'mock'
              ? 'Mock mode uses in-memory project data. No backend or rendering tool is connected.'
              : 'Open a project on the connected Paper OS backend.'}
          </p>
          <div className="welcome-actions">
            <Button
              tone="primary"
              size="large"
              disabled={loading || !!documentBusy}
              onClick={() => void enter(demoPath)}
            >
              <Presentation aria-hidden="true" size={16} />
              Open demo project
            </Button>
            <Button size="large" onClick={() => focusField('title')}>
              <Plus aria-hidden="true" size={16} />
              New project
            </Button>
            {apiMode === 'live' && window.paperOSDocuments && (
              <Button
                size="large"
                disabled={loading || !!documentBusy}
                onClick={() => void openDocument()}
              >
                <FolderOpen aria-hidden="true" size={16} />
                Open .pos
              </Button>
            )}
            <Button
              size="large"
              tone="ghost"
              onClick={() => focusField('project-path')}
            >
              <FolderOpen aria-hidden="true" size={16} />
              {apiMode === 'live' ? 'Open local path' : 'Open folder path'}
            </Button>
            {maxwellDemoPath && (
              <Button
                size="large"
                tone="ghost"
                disabled={loading || !!documentBusy}
                onClick={() => void enter(maxwellDemoPath)}
              >
                <Atom aria-hidden="true" size={16} />
                Open Maxwell demo
              </Button>
            )}
          </div>
        </div>
        {documentError && (
          <div className="error-banner" role="alert">
            {documentError}
          </div>
        )}
        {documentBusy === 'opening' && (
          <p role="status">Opening presentation…</p>
        )}
        {error && (
          <div className="error-banner" role="alert">
            {createCollision ? (
              <>
                This directory already contains project data, so nothing was
                overwritten. Change the path below to try again, or{' '}
                <Button
                  disabled={loading || !!documentBusy}
                  onClick={() => void enter(createPath)}
                >
                  Open existing project
                </Button>
                .
              </>
            ) : (
              error
            )}
          </div>
        )}
        <div className="welcome-grid">
          <section
            className="welcome-card recent-projects"
            aria-labelledby="recent-heading"
          >
            <header>
              <span className="welcome-card-icon">
                <Folder size={17} aria-hidden="true" />
              </span>
              <div>
                <h2 id="recent-heading">Recent projects</h2>
                <p>Pick up where you left off.</p>
              </div>
            </header>
            {recent.length ? (
              <ul>
                {recent.map((path) => (
                  <li key={path}>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void enter(path)}
                    >
                      <Folder size={18} aria-hidden="true" />
                      <span className="recent-name">
                        <strong>{projectName(path)}</strong>
                        <small>{path}</small>
                      </span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<FolderOpen size={18} />}
                title="No recent projects"
                detail="Projects appear here after you open or create one."
              />
            )}
          </section>
          <div className="welcome-forms">
            <section className="welcome-card" aria-labelledby="open-heading">
              <header>
                <span className="welcome-card-icon">
                  <FolderOpen size={17} aria-hidden="true" />
                </span>
                <div>
                  <h2 id="open-heading">Open a project</h2>
                  <p>
                    {apiMode === 'live'
                      ? 'A project folder or .pos file on the connected backend.'
                      : 'A local path. Files stay on your machine.'}
                  </p>
                </div>
              </header>
              <form
                className="welcome-inline-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  void enter(openPath)
                }}
              >
                <Field
                  label="Project path"
                  value={openPath}
                  onChange={(event) => setOpenPath(event.target.value)}
                  required
                />
                <Button type="submit" disabled={loading || !!documentBusy}>
                  {loading ? <Spinner /> : 'Open project'}
                </Button>
              </form>
            </section>
            <section className="welcome-card" aria-labelledby="create-heading">
              <header>
                <span className="welcome-card-icon">
                  <Plus size={17} aria-hidden="true" />
                </span>
                <div>
                  <h2 id="create-heading">Create a project</h2>
                  <p>Start from the default Slide template.</p>
                </div>
              </header>
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  void create()
                }}
              >
                <Field
                  label="Title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  required
                />
                <Field
                  label="New project path"
                  value={createPath}
                  onChange={(event) => {
                    setCreatePath(event.target.value)
                    if (createCollision) {
                      setCreateCollision(false)
                      clearError()
                    }
                  }}
                  required
                />
                <div className="field">
                  <label htmlFor="engine">Slide engine</label>
                  <select
                    id="engine"
                    aria-describedby="engine-hint"
                    value={engine}
                    onChange={(event) =>
                      setEngine(event.target.value as DeckEngine)
                    }
                  >
                    {Object.entries(ENGINES).map(([value, { optionLabel }]) => (
                      <option key={value} value={value}>
                        {optionLabel}
                      </option>
                    ))}
                  </select>
                  <small id="engine-hint">
                    Cannot be changed after the project is created.
                  </small>
                </div>
                {engine === 'beamer' && (
                  <div className="field">
                    <label htmlFor="latex-compiler">LaTeX compiler</label>
                    <select
                      id="latex-compiler"
                      aria-describedby="latex-compiler-hint"
                      value={latexCompiler}
                      onChange={(event) =>
                        setLatexCompiler(event.target.value as LatexCompiler)
                      }
                    >
                      {Object.entries(LATEX_COMPILERS).map(
                        ([value, { label }]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                    <small id="latex-compiler-hint">
                      {LATEX_COMPILERS[latexCompiler].description}
                    </small>
                  </div>
                )}
                <Button type="submit" disabled={loading || !!documentBusy}>
                  Create project
                </Button>
              </form>
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}
