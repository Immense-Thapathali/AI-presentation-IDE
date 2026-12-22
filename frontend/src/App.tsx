import { useEffect, useState } from 'react'
import { api } from './services/api'
import type { Health, Project } from './services/types'
import { Button } from './components/Button'
import { Field } from './components/Field'
import { KitchenSink } from './pages/KitchenSink'

function AppShell() {
  const [health, setHealth] = useState<Health | null>(null)
  const [project, setProject] = useState<Project | null>(null)

  useEffect(() => {
    void api.health().then(setHealth)
    void api.project().then(setProject)
  }, [])

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="SlideForge home">
          <span className="brand-mark" aria-hidden="true">SF</span>
          <span>SlideForge</span>
        </a>
        <nav aria-label="Primary">
          <a href="/">Workspace</a>
          <a href="/kitchen-sink">Kitchen sink</a>
        </nav>
        <span className="mock-status" role="status">
          {health?.builderMode === 'mock' ? 'MOCK API · NO REAL RENDER' : 'Checking API'}
        </span>
      </header>

      <main className="workspace">
        <aside className="slide-list" aria-label="Slides">
          <div className="section-heading">
            <span>Slides</span>
            <Button size="small" aria-label="Add slide">+ Add</Button>
          </div>
          {project?.slides.map((slide, index) => (
            <button className="slide-row" type="button" key={slide.id}>
              <span className="slide-index">{String(index + 1).padStart(2, '0')}</span>
              <span>
                <strong>{slide.title}</strong>
                <small>{slide.type} · {slide.status}</small>
              </span>
            </button>
          ))}
        </aside>

        <section className="canvas-panel" aria-label="Slide canvas">
          <div className="canvas-toolbar">
            <span>16:9 canvas</span>
            <span className="mock-watermark">MOCK PREVIEW</span>
          </div>
          <div className="slide-canvas" aria-label="Mock slide preview">
            <span className="eyebrow">STEM / 001</span>
            <h1>Electromagnetic Induction</h1>
            <p>A contract-shaped mock workspace for F0.</p>
            <span className="canvas-mock-label">MOCK OUTPUT</span>
          </div>
        </section>

        <aside className="inspector" aria-label="Inspector">
          <h2>Inspector</h2>
          <Field label="Slide title" value={project?.manifest.title ?? 'Loading'} readOnly />
          <Field label="Author" value={project?.manifest.author ?? 'Loading'} readOnly />
          <label className="field">
            <span>Status</span>
            <select defaultValue="core">
              <option value="core">Core</option>
              <option value="deep-dive">Deep dive</option>
              <option value="appendix">Appendix</option>
            </select>
          </label>
        </aside>
      </main>
    </div>
  )
}

function App() {
  if (window.location.pathname === '/kitchen-sink') {
    return <KitchenSink />
  }
  return <AppShell />
}

export default App
