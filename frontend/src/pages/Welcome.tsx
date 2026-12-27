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
import { resolveTheme, settingsStore } from '../features/commands/settingsStore'
import { useSettings } from '../features/commands/useSettings'

const recentKey = 'slideforge.recentProjects'
const demoPath =
  apiMode === 'mock'
    ? './demo-lecture'
    : import.meta.env.VITE_DEMO_PROJECT_PATH || './fixtures/demo-lecture'
const maxwellDemoPath =
  apiMode === 'live'
    ? import.meta.env.VITE_DEMO_MAXWELL_PROJECT_PATH ||
      './fixtures/maxwell-equations'
    : null
function recentProjects(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    return Array.isArray(parsed)
      ? parsed
          .filter((item): item is string => typeof item === 'string')
          .slice(0, 5)
      : []
  } catch {
    return []
  }
}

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
  const { settings } = useSettings()
  const dark = resolveTheme(settings.theme) === 'graphite'
  const [openPath, setOpenPath] = useState(demoPath)
  const [createPath, setCreatePath] = useState('./new-lecture')
  const [title, setTitle] = useState('My STEM Lecture')
  const [recent, setRecent] = useState(recentProjects)
  const [createCollision, setCreateCollision] = useState(false)
  const remember = (path: string) => {
    const next = [path, ...recent.filter((item) => item !== path)].slice(0, 5)
    localStorage.setItem(recentKey, JSON.stringify(next))
    setRecent(next)
  }
  const enter = async (path: string) => {
    await load(path)
    const state = useWorkspaceStore.getState()
    if (state.error) return
    remember(path)
    navigate('/workspace')
  }
  const create = async () => {
    setCreateCollision(false)
    await createProject(createPath, title)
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
            Write slides in LaTeX and Manim, preview the real output and
            present, all from a local project.{' '}
            {apiMode === 'mock'
              ? 'Mock mode uses in-memory project data. No backend or rendering tool is connected.'
              : 'Open a project on the connected Paper OS backend.'}
          </p>
          <div className="welcome-actions">
            <Button
              tone="primary"
              size="large"
              disabled={loading}
              onClick={() => void enter(demoPath)}
            >
              <Presentation aria-hidden="true" size={16} />
              Open demo project
            </Button>
            <Button size="large" onClick={() => focusField('title')}>
              <Plus aria-hidden="true" size={16} />
              New project
            </Button>
            <Button
              size="large"
              tone="ghost"
              onClick={() => focusField('project-path')}
            >
              <FolderOpen aria-hidden="true" size={16} />
              Open folder path
            </Button>
            {maxwellDemoPath && (
              <Button
                size="large"
                tone="ghost"
                disabled={loading}
                onClick={() => void enter(maxwellDemoPath)}
              >
                <Atom aria-hidden="true" size={16} />
                Open Maxwell demo
              </Button>
            )}
          </div>
        </div>
        {error && (
          <div className="error-banner" role="alert">
            {createCollision ? (
              <>
                This directory already contains project data, so nothing was
                overwritten. Change the path below to try again, or{' '}
                <Button
                  disabled={loading}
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
                  <p>A local path. Files stay on your machine.</p>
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
                <Button type="submit" disabled={loading}>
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
                <Button type="submit" disabled={loading}>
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
