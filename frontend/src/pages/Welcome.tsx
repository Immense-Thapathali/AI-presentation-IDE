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

/** Folder for a new project, from its title. */
const pathFor = (title: string) =>
  `./${
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '') || 'presentation'
  }`

export function Welcome() {
  const { loading, error, load, createProject, clearError } =
    useWorkspaceStore()
  const { busy: documentBusy, error: documentError } = useDocumentStore()
  const { settings } = useSettings()
  const dark = resolveTheme(settings.theme) === 'graphite'
  const [openPath, setOpenPath] = useState(demoPath)
  const [createPath, setCreatePath] = useState('')
  const [title, setTitle] = useState('My presentation')
  const [engine, setEngine] = useState<DeckEngine>('beamer')
  const [latexCompiler, setLatexCompiler] = useState<LatexCompiler>('pdflatex')
  const [moreOptions, setMoreOptions] = useState(false)
  const targetPath = createPath.trim() || pathFor(title)
  const [recent, setRecent] = useState(recentProjects)
  const [createCollision, setCreateCollision] = useState<string | null>(null)
  const remember = (path: string) => {
    setRecent(rememberProject(path))
  }
  const forgetCollision = () => {
    if (createCollision === null) return
    setCreateCollision(null)
    clearError()
  }
  const enter = async (path: string) => {
    if (apiMode === 'live' && /\.pos$/i.test(path)) {
      await openDocument(path)
      return
    }
    if (!(await confirmLeave())) return
    await load(path)
    const state = useWorkspaceStore.getState()
    if (state.error) return
    remember(path)
    navigate('/workspace')
  }
  const create = async () => {
    if (!(await confirmLeave())) return
    setCreateCollision(null)
    await createProject(targetPath, title, engine, latexCompiler)
    const createError = useWorkspaceStore.getState().error
    if (createError?.startsWith('INVALID_PROJECT:')) {
      setCreateCollision(targetPath)
      setMoreOptions(true)
      return
    }
    if (!createError) {
      remember(targetPath)
      navigate('/workspace')
    }
  }

  return (
    <div className="welcome-page">
      <header className="welcome-brand">
        <div className="brand">
          <BrandMark />
          <span>Kernova Slides</span>
        </div>
        <div className="welcome-brand-end">
          {apiMode === 'mock' && <Badge tone="warning">Mock mode</Badge>}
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
        <div className="welcome-start">
          <div className="welcome-copy">
            <h1>Your presentations</h1>
            <p>
              Make slides with real equations, figures and animations.{' '}
              {apiMode === 'mock'
                ? 'Mock mode keeps projects in memory and builds placeholders.'
                : 'Everything stays on your computer.'}
            </p>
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
                  A project already exists at {createCollision}, so nothing was
                  overwritten. Change the title or project path to try again, or{' '}
                  <Button
                    disabled={loading || !!documentBusy}
                    onClick={() => void enter(createCollision)}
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
            <div className="welcome-actions">
              {apiMode === 'live' && window.paperOSDocuments && (
                <Button
                  disabled={loading || !!documentBusy}
                  onClick={() => void openDocument()}
                >
                  <FolderOpen aria-hidden="true" size={16} />
                  Open .pos
                </Button>
              )}
              <Button
                disabled={loading || !!documentBusy}
                onClick={() => void enter(demoPath)}
              >
                <Presentation aria-hidden="true" size={16} />
                Open demo project
              </Button>
              {maxwellDemoPath && (
                <Button
                  disabled={loading || !!documentBusy}
                  onClick={() => void enter(maxwellDemoPath)}
                >
                  <Atom aria-hidden="true" size={16} />
                  Open Maxwell demo
                </Button>
              )}
            </div>
            <details className="welcome-more">
              <summary>Open from a path</summary>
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
            </details>
          </section>
        </div>
        <div className="welcome-forms">
          <section className="welcome-card" aria-labelledby="create-heading">
            <header>
              <span className="welcome-card-icon">
                <Plus size={17} aria-hidden="true" />
              </span>
              <div>
                <h2 id="create-heading">New presentation</h2>
                <p>Give it a title and start adding slides.</p>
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
                onChange={(event) => {
                  setTitle(event.target.value)
                  if (!createPath.trim()) forgetCollision()
                }}
                required
              />
              <Button
                tone="primary"
                size="large"
                type="submit"
                disabled={loading || !!documentBusy}
              >
                Create project
              </Button>
              <details
                className="welcome-more"
                open={moreOptions}
                onToggle={(event) => setMoreOptions(event.currentTarget.open)}
              >
                <summary>More options</summary>
                <Field
                  label="New project path"
                  value={createPath}
                  placeholder={pathFor(title)}
                  onChange={(event) => {
                    setCreatePath(event.target.value)
                    forgetCollision()
                  }}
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
              </details>
            </form>
          </section>
        </div>
      </main>
    </div>
  )
}
