import { useState } from 'react'
import { navigate } from '../routing'
import { Atom, FolderOpen, Plus, Presentation } from 'lucide-react'
import { Field } from '../components/Field'
import { Button, Badge, EmptyState, Spinner } from '../ui'
import { useWorkspaceStore } from '../store/workspace'
import { apiMode } from '../api'
import paperOsMark from '../../Assets/paperos-mark.svg'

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

export function Welcome() {
  const { loading, error, load, createProject, clearError } =
    useWorkspaceStore()
  const [openPath, setOpenPath] = useState(demoPath)
  const [createPath, setCreatePath] = useState('./new-lecture')
  const [title, setTitle] = useState('My STEM Lecture')
  const [recent, setRecent] = useState(recentProjects)
  const [createCollision, setCreateCollision] = useState(false)
  const enter = async (path: string) => {
    await load(path)
    const state = useWorkspaceStore.getState()
    if (state.error) return
    const next = [path, ...recent.filter((item) => item !== path)].slice(0, 5)
    localStorage.setItem(recentKey, JSON.stringify(next))
    setRecent(next)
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
      const next = [
        createPath,
        ...recent.filter((item) => item !== createPath),
      ].slice(0, 5)
      localStorage.setItem(recentKey, JSON.stringify(next))
      setRecent(next)
      navigate('/workspace')
    }
  }

  return (
    <div className="welcome-page">
      <header className="welcome-brand">
        <div className="brand">
          <img className="brand-mark" src={paperOsMark} alt="" />
          <span>Paper OS</span>
          <span className="product-badge">Slide</span>
        </div>
        <Badge tone={apiMode === 'mock' ? 'warning' : 'muted'}>
          {apiMode === 'mock' ? 'MOCK MODE' : 'LIVE API'}
        </Badge>
      </header>
      <main className="welcome-main">
        <div className="welcome-copy">
          <p className="eyebrow">SLIDE · SOURCE-FIRST PRESENTATIONS</p>
          <h1>
            Open your lecture.
            <br />
            Build the output.
          </h1>
          <p>
            {apiMode === 'mock'
              ? 'Mock mode uses in-memory project data. No backend or rendering tool is connected.'
              : 'Open a project on the connected Paper OS backend.'}
          </p>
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
          <section className="welcome-card">
            <FolderOpen aria-hidden="true" />
            <h2>Open a project</h2>
            <p>
              Choose a local project path. It stays on your machine in a live
              backend session.
            </p>
            <form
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
              <Button
                className="button-primary"
                type="submit"
                disabled={loading}
              >
                {loading ? <Spinner /> : 'Open project'}
              </Button>
            </form>
            <Button disabled={loading} onClick={() => void enter(demoPath)}>
              <Presentation aria-hidden="true" size={16} />
              Open demo project
            </Button>
            {maxwellDemoPath && (
              <Button
                disabled={loading}
                onClick={() => void enter(maxwellDemoPath)}
              >
                <Atom aria-hidden="true" size={16} />
                Open Maxwell demo
              </Button>
            )}
          </section>
          <section className="welcome-card">
            <Plus aria-hidden="true" />
            <h2>Create a project</h2>
            <p>Start a presentation with the default Slide template.</p>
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
              <Button
                className="button-primary"
                type="submit"
                disabled={loading}
              >
                Create project
              </Button>
            </form>
          </section>
        </div>
        <section className="recent-projects" aria-labelledby="recent-heading">
          <h2 id="recent-heading">Recent projects</h2>
          {recent.length ? (
            <ul>
              {recent.map((path) => (
                <li key={path}>
                  <button disabled={loading} onClick={() => void enter(path)}>
                    {path}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No recent projects"
              detail="Projects appear here after you open or create one."
            />
          )}
        </section>
      </main>
    </div>
  )
}
