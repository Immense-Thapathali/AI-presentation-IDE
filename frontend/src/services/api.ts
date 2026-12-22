import type {
  ApiEvent,
  Diagnostic,
  Health,
  Job,
  Project,
  SlideId,
  SlideSummary,
  SlideType,
} from './types'

// In-memory mock of the SlideForge contract. Nothing here compiles or renders;
// "builds" only simulate job state transitions and scan sources for a marker.
export class MockApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}
const apiError = (code: string, message: string) => new MockApiError(code, message)

const mockHealth: Health = {
  builderMode: 'mock',
  tools: {
    latex: { found: false, version: null, path: null },
    python: { found: false, version: null, path: null },
    manim: { found: false, version: null, path: null },
    ffmpeg: { found: false, version: null, path: null },
  },
}

const videoStub = 'from manim import *\n\nclass Scene(Scene):\n    def construct(self):\n        pass\n'

const initialFiles = (): Record<string, string> => ({
  'slides/001-title/slide.tex': '\\begin{frame}\\titlepage\\end{frame}\n',
  'slides/002-magnetic-flux/slide.tex': '\\begin{frame}{Magnetic Flux}\n$\\Phi = BA\\cos\\theta$\n\\end{frame}\n',
  'slides/003-faradays-law/scene.py': videoStub,
})

const initialSlides = (): SlideSummary[] => [
  { id: '001-title', type: 'text', title: 'Electromagnetic Induction', depth: 'core', status: 'ready', pageCount: 1, verified: null },
  { id: '002-magnetic-flux', type: 'text', title: 'Magnetic Flux', depth: 'core', status: 'stale', pageCount: 3, verified: null },
  { id: '003-faradays-law', type: 'video', title: "Faraday's Law", depth: 'deep-dive', status: 'never-built', pageCount: null, verified: false },
]

let slides = initialSlides()
let files = initialFiles()
let jobs: Job[] = []
let diagnostics: Record<SlideId, Diagnostic[]> = {}
let jobCounter = 0
let stepMs = 250
const listeners = new Set<(event: ApiEvent) => void>()

const emit = (event: ApiEvent) => listeners.forEach((listener) => listener(event))
const sourcePath = (slide: Pick<SlideSummary, 'id' | 'type'>) =>
  `slides/${slide.id}/${slide.type === 'video' ? 'scene.py' : 'slide.tex'}`
const snapshot = (): Project => ({
  manifest: {
    version: 1,
    title: 'Electromagnetic Induction',
    author: 'STEM Lecturer',
    slides: slides.map((slide) => slide.id),
    settings: { aspectRatio: '16:9', previewVideoQuality: 'low', finalVideoQuality: 'high' },
  },
  slides: slides.map((slide) => ({ ...slide })),
})
const find = (id: SlideId) => {
  const slide = slides.find((item) => item.id === id)
  if (!slide) throw apiError('SLIDE_NOT_FOUND', `No slide with id ${id}.`)
  return slide
}
const reloaded = () => emit({ name: 'project.reloaded', data: { project: snapshot() } })
const setStatus = (slide: SlideSummary, status: SlideSummary['status']) => {
  slide.status = status
  emit({ name: 'slide.status', data: { slideId: slide.id, status } })
}

const slugify = (title: string) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'slide'
const nextId = (title: string) => {
  const highest = slides.reduce((max, slide) => Math.max(max, Number(slide.id.slice(0, 3))), 0)
  return `${String(highest + 1).padStart(3, '0')}-${slugify(title)}`
}

function scan(slide: SlideSummary): Diagnostic[] {
  const path = sourcePath(slide)
  const index = (files[path] ?? '').split('\n').findIndex((line) => line.includes('MOCK_ERROR'))
  if (index === -1) return []
  return [{
    id: `${slide.id}-mock-error`,
    slideId: slide.id,
    severity: 'error',
    source: slide.type === 'video' ? 'manim' : 'latex',
    message: 'Mock diagnostic: MOCK_ERROR marker found. No real compiler ran.',
    file: path,
    line: index + 1,
  }]
}

function runJob(kind: Job['kind'], slide: SlideSummary | null): Job {
  const job: Job = {
    id: `job-${++jobCounter}`,
    kind,
    slideId: slide?.id ?? null,
    quality: null,
    status: 'queued',
    progress: 0,
    startedAt: null,
    finishedAt: null,
  }
  jobs = [job, ...jobs]
  emit({ name: 'job.created', data: { job: { ...job } } })
  const update = (patch: Partial<Job>) => {
    Object.assign(job, patch)
    emit({ name: 'job.updated', data: { job: { ...job } } })
  }
  const targetIds = slide ? [slide.id] : slides.map((item) => item.id)
  setTimeout(() => {
    if (job.status !== 'queued') return
    update({ status: 'running', progress: 0.3, startedAt: new Date().toISOString() })
    targetIds.forEach((id) => {
      const target = slides.find((item) => item.id === id)
      if (target) setStatus(target, 'building')
    })
    emit({ name: 'job.log', data: { jobId: job.id, stream: 'stdout', line: '[mock] simulated build, no real render' } })
  }, stepMs)
  setTimeout(() => {
    if (job.status !== 'running') return
    let failed = false
    targetIds.forEach((id) => {
      const target = slides.find((item) => item.id === id)
      if (!target) return
      const found = scan(target)
      diagnostics[id] = found
      emit({ name: 'diagnostics.updated', data: { slideId: id, diagnostics: found.map((item) => ({ ...item })) } })
      const bad = found.some((item) => item.severity === 'error')
      failed ||= bad
      setStatus(target, bad ? 'failed' : 'ready')
    })
    update({ status: failed ? 'failed' : 'succeeded', progress: failed ? job.progress : 1, finishedAt: new Date().toISOString() })
    reloaded()
  }, stepMs * 3)
  return { ...job }
}

export const api = {
  async health(): Promise<Health> {
    return mockHealth
  },
  async project(): Promise<Project> {
    return snapshot()
  },
  async createSlide(type: SlideType, title: string, afterId?: SlideId | null): Promise<SlideSummary> {
    const clean = title.trim()
    if (!clean) throw apiError('VALIDATION_ERROR', 'Title is required.')
    const slide: SlideSummary = { id: nextId(clean), type, title: clean, depth: 'core', status: 'never-built', pageCount: null, verified: type === 'video' ? false : null }
    const at = afterId ? slides.findIndex((item) => item.id === afterId) + 1 : slides.length
    slides.splice(at, 0, slide)
    files[sourcePath(slide)] = type === 'video' ? videoStub : `\\begin{frame}{${clean}}\n\\end{frame}\n`
    reloaded()
    return { ...slide }
  },
  async duplicateSlide(id: SlideId): Promise<SlideSummary> {
    const source = find(id)
    const copy = await api.createSlide(source.type, `${source.title} copy`, id)
    files[sourcePath(copy)] = files[sourcePath(source)] ?? ''
    return copy
  },
  async deleteSlide(id: SlideId): Promise<void> {
    const slide = find(id)
    slides = slides.filter((item) => item.id !== id)
    delete files[sourcePath(slide)]
    delete diagnostics[id]
    reloaded()
  },
  async moveSlide(id: SlideId, offset: -1 | 1): Promise<void> {
    const from = slides.findIndex((item) => item.id === id)
    if (from === -1) throw apiError('SLIDE_NOT_FOUND', `No slide with id ${id}.`)
    const to = from + offset
    if (to < 0 || to >= slides.length) return
    ;[slides[from], slides[to]] = [slides[to], slides[from]]
    reloaded()
  },
  async readSource(id: SlideId): Promise<{ path: string; content: string }> {
    const path = sourcePath(find(id))
    return { path, content: files[path] ?? '' }
  },
  async writeSource(id: SlideId, content: string): Promise<void> {
    const slide = find(id)
    const path = sourcePath(slide)
    files[path] = content
    if (slide.status !== 'building') setStatus(slide, 'stale')
    emit({ name: 'file.changed', data: { path, origin: 'app' } })
  },
  async build(id: SlideId | null): Promise<Job> {
    return runJob(id ? 'build-slide' : 'build-all', id ? find(id) : null)
  },
  async jobs(): Promise<Job[]> {
    return jobs.map((job) => ({ ...job }))
  },
  async cancelJob(id: string): Promise<void> {
    const job = jobs.find((item) => item.id === id)
    if (!job || (job.status !== 'queued' && job.status !== 'running')) return
    job.status = 'cancelled'
    job.finishedAt = new Date().toISOString()
    emit({ name: 'job.updated', data: { job: { ...job } } })
    slides
      .filter((slide) => slide.status === 'building' && (!job.slideId || slide.id === job.slideId))
      .forEach((slide) => setStatus(slide, 'stale'))
  },
  async diagnostics(id: SlideId): Promise<Diagnostic[]> {
    return (diagnostics[id] ?? []).map((item) => ({ ...item }))
  },
  subscribe(listener: (event: ApiEvent) => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

export const mockControls = {
  setStepMs(ms: number) {
    stepMs = ms
  },
}
