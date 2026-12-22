import { useEffect, useState } from 'react'
import { api } from '../services/api'
import type { SlideSummary, SlideType } from '../services/types'
import { useWorkspace } from '../hooks/useWorkspace'
import { Button } from './Button'
import { Field } from './Field'

export function Workspace() {
  const { health, project, selectedId, setSelectedId, jobs, diagnostics, error, run } = useWorkspace()
  const [newTitle, setNewTitle] = useState('')
  const [newType, setNewType] = useState<SlideType>('text')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [source, setSource] = useState({ path: '', content: '', loadedFor: '' })
  const [dirty, setDirty] = useState(false)

  const selected = project?.slides.find((slide) => slide.id === selectedId) ?? null

  useEffect(() => {
    if (!selectedId) return
    void run(() => api.readSource(selectedId)).then((file) => {
      if (file) {
        setSource({ ...file, loadedFor: selectedId })
        setDirty(false)
      }
    })
  }, [selectedId, run])

  const add = async () => {
    const slide = await run(() => api.createSlide(newType, newTitle, selectedId))
    if (slide) {
      setNewTitle('')
      setSelectedId(slide.id)
    }
  }
  const remove = async (slide: SlideSummary) => {
    await run(() => api.deleteSlide(slide.id))
    setConfirmDelete(null)
  }
  const save = async () => {
    if (!selectedId) return
    await run(() => api.writeSource(selectedId, source.content))
    setDirty(false)
  }

  const slideDiagnostics = selectedId ? (diagnostics[selectedId] ?? []) : []
  const lastJob = jobs[0]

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

      {error && <div className="error-banner" role="alert">{error}</div>}

      <main className="workspace">
        <aside className="slide-list" aria-label="Slides">
          <div className="section-heading"><span>Slides</span></div>
          <ol className="slide-items">
            {project?.slides.map((slide, index) => (
              <li key={slide.id} className={slide.id === selectedId ? 'slide-item active' : 'slide-item'}>
                <button
                  className="slide-row"
                  type="button"
                  aria-current={slide.id === selectedId ? 'true' : undefined}
                  onClick={() => { setSelectedId(slide.id); setConfirmDelete(null) }}
                >
                  <span className="slide-index">{String(index + 1).padStart(2, '0')}</span>
                  <span>
                    <strong>{slide.title}</strong>
                    <small>{slide.type} · <span className={`badge badge-${slide.status === 'never-built' ? 'stale' : slide.status}`}>{slide.status}</span></small>
                  </span>
                </button>
                <div className="slide-actions">
                  <Button size="small" aria-label={`Move ${slide.title} up`} disabled={index === 0} onClick={() => void run(() => api.moveSlide(slide.id, -1))}>↑</Button>
                  <Button size="small" aria-label={`Move ${slide.title} down`} disabled={index === project.slides.length - 1} onClick={() => void run(() => api.moveSlide(slide.id, 1))}>↓</Button>
                  <Button size="small" aria-label={`Duplicate ${slide.title}`} onClick={() => void run(() => api.duplicateSlide(slide.id))}>Copy</Button>
                  {confirmDelete === slide.id ? (
                    <Button size="small" tone="danger" aria-label={`Confirm delete ${slide.title}`} onClick={() => void remove(slide)}>Confirm</Button>
                  ) : (
                    <Button size="small" tone="danger" aria-label={`Delete ${slide.title}`} onClick={() => setConfirmDelete(slide.id)}>Delete</Button>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <form className="add-slide" onSubmit={(event) => { event.preventDefault(); void add() }}>
            <Field label="New slide title" value={newTitle} onChange={(event) => setNewTitle(event.target.value)} />
            <label className="field">
              <span>Type</span>
              <select value={newType} onChange={(event) => setNewType(event.target.value as SlideType)}>
                <option value="text">Text</option>
                <option value="video">Video</option>
              </select>
            </label>
            <Button type="submit" tone="primary">Add slide</Button>
          </form>
        </aside>

        <section className="canvas-panel editor-panel" aria-label="Source editor">
          <div className="canvas-toolbar">
            <span>{selected ? `${selected.title} · ${source.path}` : 'No slide selected'}</span>
            <span className="mock-watermark">MOCK PREVIEW</span>
          </div>
          {selected ? (
            <div className="editor">
              <label className="field editor-field">
                <span>Source ({selected.type === 'video' ? 'Manim' : 'LaTeX'})</span>
                <textarea
                  spellCheck={false}
                  value={source.loadedFor === selected.id ? source.content : ''}
                  onChange={(event) => { setSource({ ...source, content: event.target.value }); setDirty(true) }}
                />
                <small>Add a line containing MOCK_ERROR to see a simulated diagnostic. No real compiler runs.</small>
              </label>
              <div className="editor-actions">
                <Button tone="primary" disabled={!dirty} onClick={() => void save()}>Save source</Button>
                <Button onClick={() => void run(() => api.build(selected.id))}>Build slide (mock)</Button>
                <Button onClick={() => void run(() => api.build(null))}>Build all (mock)</Button>
              </div>
              <div className="slide-canvas" aria-label="Mock slide preview">
                <span className="eyebrow">{selected.id}</span>
                <h1>{selected.title}</h1>
                <p>Placeholder preview. Rendering is not implemented.</p>
                <span className="canvas-mock-label">MOCK OUTPUT</span>
              </div>
            </div>
          ) : (
            <p className="empty">Add a slide to begin.</p>
          )}
        </section>

        <aside className="inspector" aria-label="Jobs and diagnostics">
          <h2>Diagnostics</h2>
          {slideDiagnostics.length === 0 ? (
            <p className="empty">No diagnostics.</p>
          ) : (
            <ul className="diagnostics" aria-label="Diagnostics">
              {slideDiagnostics.map((item) => (
                <li key={item.id} className={`diagnostic diagnostic-${item.severity}`}>
                  <strong>{item.severity}</strong> {item.message}
                  {item.file && <code>{item.file}{item.line ? `:${item.line}` : ''}</code>}
                </li>
              ))}
            </ul>
          )}
          <h2>Jobs</h2>
          {jobs.length === 0 ? (
            <p className="empty">No jobs yet.</p>
          ) : (
            <ul className="jobs" aria-label="Jobs">
              {jobs.map((job) => (
                <li key={job.id} className="job">
                  <span>{job.id} · {job.kind}</span>
                  <span className={`badge badge-${job.status === 'succeeded' ? 'ready' : job.status === 'failed' ? 'failed' : job.status === 'running' ? 'building' : 'stale'}`}>{job.status}</span>
                  <progress max={1} value={job.progress} aria-label={`${job.id} progress`} />
                  {(job.status === 'queued' || job.status === 'running') && (
                    <Button size="small" onClick={() => void run(() => api.cancelJob(job.id))}>Cancel</Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {lastJob && <p className="empty" role="status">Latest: {lastJob.id} {lastJob.status} (mock)</p>}
        </aside>
      </main>
    </div>
  )
}
