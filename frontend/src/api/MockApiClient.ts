import type { ApiClient } from './client'
import { ApiClientError } from './client'
import { buildBlocker } from '../features/output/buildable'
import mockPdf from '../assets/mock/mock-slide.pdf'
import mockVideo from '../assets/mock/mock-slide.mp4'
import mockPoster from '../assets/mock/poster.png'
import { mockHandout } from './mockHandout'
import { mockAssetPath } from './mockAsset'
import { mockAiEdit, mockHash } from './mockAi'
import { ENGINES } from '../features/engines'
import { normalizeProjectPath } from '../../../backend/src/core/path-safety'
import {
  isSearchBinaryPath,
  isSearchExcludedPath,
  isSearchText,
  searchText,
  SEARCH_DEFAULT_RESULTS,
  SEARCH_MAX_BYTES,
  SEARCH_MAX_FILE_BYTES,
  SEARCH_MAX_FILES,
  SEARCH_MAX_QUERY,
  SEARCH_MAX_RESULTS,
} from '../../../backend/src/core/project-search-text'
import {
  isSlideLayout,
  layoutSource,
} from '../../../backend/src/engines/layouts'
import { isSlideNumberSettings } from '../../../backend/src/core/slide-numbers'
import { parseSlideMetadata } from '../../../backend/src/core/manifest'
import type {
  AiApplyResult,
  AiContext,
  AiProposal,
  AiProposalRequest,
  AiStatus,
  AiStreamOptions,
  AiUndoResult,
  ApiEvent,
  BuildMetadata,
  BuildEstimate,
  CreateSlideRequest,
  DeckEngine,
  DeckSection,
  FileContent,
  FileNode,
  FileSearchOptions,
  FileSearchResult,
  FileWriteResult,
  Diagnostic,
  ExportOptions,
  Health,
  Job,
  LatexCompiler,
  PackageState,
  Project,
  ProjectCreateRequest,
  ProjectManifest,
  ProjectOpenRequest,
  SectionId,
  SectionMembership,
  SlideId,
  SlideSummary,
  VideoQuality,
  UpdateProjectSettingsRequest,
  UpdateSlideRequest,
} from './types'

// In-memory mock of the Kernova Slides contract. Nothing here compiles or renders;
// "builds" only simulate job state transitions and scan sources for a marker.
const apiError = (code: string, message: string) =>
  new ApiClientError(code, message)

const missingTool = {
  found: false,
  state: 'missing' as const,
  version: null,
  path: null,
  error: null,
}

const mockHealth: Health = {
  builderMode: 'mock',
  builderModeReason: 'Mock builder mode was explicitly requested.',
  tools: {
    latex: {
      found: false,
      state: 'missing',
      version: null,
      path: null,
      error: null,
    },
    python: {
      found: false,
      state: 'missing',
      version: null,
      path: null,
      error: null,
    },
    manim: {
      found: false,
      state: 'missing',
      version: null,
      path: null,
      error: null,
    },
    ffmpeg: {
      found: false,
      state: 'missing',
      version: null,
      path: null,
      error: null,
    },
    typst: {
      found: false,
      state: 'missing',
      version: null,
      path: null,
      error: null,
    },
    latexCompilers: {
      pdflatex: missingTool,
      xelatex: missingTool,
      lualatex: missingTool,
    },
  },
}

const videoStub =
  'from manim import *\n\nclass Scene(Scene):\n    def construct(self):\n        pass\n'

const templates: Record<DeckEngine, string> = {
  beamer: '% Mock Kernova Slides template\n\\usepackage{amsmath}\n',
  typst:
    '// Mock Kernova Slides template\n#import "@preview/touying:0.8.1": *\n#import themes.simple: *\n',
}

const textStarter = (title: string) =>
  projectEngine === 'typst'
    ? `#import "/template/deck.typ": *\n\n== ${title}\n`
    : `\\begin{frame}{${title}}\n\\end{frame}\n`

const initialFiles = (): Record<string, string> => ({
  [ENGINES.beamer.templatePath]: templates.beamer,
  'slides/001-title/slide.tex': '\\begin{frame}\\titlepage\\end{frame}\n',
  'slides/002-magnetic-flux/slide.tex':
    '\\begin{frame}{Magnetic Flux}\n$\\Phi = BA\\cos\\theta$\n\\end{frame}\n',
  'slides/003-faradays-law/scene.py': videoStub,
})

const initialSlides = (): SlideSummary[] => [
  {
    id: '001-title',
    type: 'text',
    title: 'Electromagnetic Induction',
    depth: 'core',
    status: 'ready',
    pageCount: 1,
    verified: null,
  },
  {
    id: '002-magnetic-flux',
    type: 'text',
    title: 'Magnetic Flux',
    depth: 'core',
    status: 'stale',
    pageCount: 1,
    verified: null,
  },
  {
    id: '003-faradays-law',
    type: 'video',
    title: "Faraday's Law",
    depth: 'deep-dive',
    status: 'never-built',
    pageCount: null,
    verified: false,
  },
]

let slides = initialSlides()
let jobs: Job[] = []
let diagnostics: Record<SlideId, Diagnostic[]> = {}
let jobCounter = 0
let stepMs = 250
let projectTitle = 'Electromagnetic Induction'
let projectPath = './demo-lecture'
let projectEngine: DeckEngine = 'beamer'
let projectCompiler: LatexCompiler = 'pdflatex'
let qualities = new Map<SlideId, VideoQuality>()
let exportUrl: string | null = null
let assets = new Map<string, File>()
let sections: DeckSection[] = []
let videoAutoplay = false
let slideNumberSettings: ProjectManifest['settings']['slideNumbers']
/** Deleted slides that can still be restored, like the backend. */
const deleted = new Map<
  SlideId,
  {
    slide: SlideSummary
    order: SlideId[]
    section?: SectionId
    files: [string, string][]
    assets: [string, File][]
  }
>()
const projects = new Map<
  string,
  {
    title: string
    engine: DeckEngine
    latexCompiler: LatexCompiler
    slides: SlideSummary[]
    sections: DeckSection[]
    videoAutoplay: boolean
    slideNumbers: ProjectManifest['settings']['slideNumbers']
    files: Record<string, string>
    assets: Map<string, File>
    jobs: Job[]
    diagnostics: Record<SlideId, Diagnostic[]>
    qualities: Map<SlideId, VideoQuality>
    exportUrl: string | null
  }
>()
const listeners = new Set<(event: ApiEvent) => void>()

let aiConfigured = true
let aiCounter = 0
const aiProposals = new Map<
  string,
  { project: string; path: string; original: string; proposed: string }
>()
const aiCheckpoints = new Map<
  string,
  { project: string; path: string; before: string; after: string }
>()
const aiConflict = () =>
  apiError(
    'CONFLICT',
    'The slide source changed since this edit was generated.',
  )

const emit = (event: ApiEvent) =>
  listeners.forEach((listener) => listener(event))
const sourcePath = (slide: Pick<SlideSummary, 'id' | 'type'>) =>
  `slides/${slide.id}/${slide.type === 'video' ? 'scene.py' : slide.type === 'interactive' ? 'slide.js' : ENGINES[projectEngine].textSource}`
const directory = (id: SlideId) => `slides/${id}/`
const metadata = (slide: SlideSummary) =>
  JSON.stringify(
    {
      id: slide.id,
      type: slide.type,
      title: slide.title,
      notes: '',
      depth: slide.depth,
      durationSec: null,
      video: null,
      ...(slide.type === 'video'
        ? {
            scene: 'scene.py',
            sceneClass: 'Scene',
            caption: '',
            verified: false,
          }
        : slide.type === 'interactive'
          ? {
              script: 'slide.js',
              fallback: 'fallback.png',
              parameters: {},
            }
          : { source: ENGINES[projectEngine].textSource, override: null }),
    },
    null,
    2,
  ) + '\n'

function demoFiles() {
  const result = initialFiles()
  for (const slide of initialSlides())
    result[`${directory(slide.id)}slide.json`] = metadata(slide)
  return result
}

let files = demoFiles()

function saveProject() {
  for (const job of jobs) {
    if (job.status !== 'running' && job.status !== 'queued') continue
    job.status = 'cancelled'
    job.finishedAt = new Date().toISOString()
  }
  for (const slide of slides) {
    if (slide.status === 'building') slide.status = 'stale'
  }
  projects.set(projectPath, {
    title: projectTitle,
    engine: projectEngine,
    latexCompiler: projectCompiler,
    slides,
    sections,
    videoAutoplay,
    slideNumbers: slideNumberSettings,
    files,
    assets,
    jobs,
    diagnostics,
    qualities,
    exportUrl,
  })
}
const snapshot = (): Project => ({
  manifest: {
    version: 1,
    title: projectTitle,
    author: 'STEM Lecturer',
    ...(projectEngine === 'beamer'
      ? { latexCompiler: projectCompiler }
      : { engine: projectEngine }),
    slides: slides.map((slide) => slide.id),
    ...(sections.length
      ? {
          sections: sections.map((section) => ({
            ...section,
            slides: [...section.slides],
          })),
        }
      : {}),
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
      videoAutoplay,
      ...(slideNumberSettings ? { slideNumbers: slideNumberSettings } : {}),
    },
  },
  slides: slides.map((slide) => ({ ...slide })),
})
const find = (id: SlideId) => {
  const slide = slides.find((item) => item.id === id)
  if (!slide) throw apiError('SLIDE_NOT_FOUND', `No slide with id ${id}.`)
  return slide
}
const reloaded = () =>
  emit({ name: 'project.reloaded', data: { project: snapshot() } })
const setStatus = (slide: SlideSummary, status: SlideSummary['status']) => {
  slide.status = status
  emit({ name: 'slide.status', data: { slideId: slide.id, status } })
}

const slugify = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'slide'
const nextId = (title: string) => {
  const highest = [
    ...slides.map((slide) => slide.id),
    ...deleted.keys(),
  ].reduce((max, id) => Math.max(max, Number(id.split('-')[0])), 0)
  return `${String(highest + 1).padStart(3, '0')}-${slugify(title)}`
}
const nextSectionId = () => {
  const highest = sections.reduce((max, section) => {
    const number = Number(section.id.match(/^section-(\d+)$/)?.[1])
    return Number.isInteger(number) ? Math.max(max, number) : max
  }, 0)
  return `section-${String(highest + 1).padStart(3, '0')}`
}
const canonicalSlideOrder = () => {
  const sectioned = new Set(sections.flatMap((section) => section.slides))
  return [
    ...slides.filter((slide) => !sectioned.has(slide.id)),
    ...sections.flatMap((section) => section.slides.map((id) => find(id))),
  ]
}

function scan(slide: SlideSummary): Diagnostic[] {
  const path = sourcePath(slide)
  const index = (files[path] ?? '')
    .split('\n')
    .findIndex((line) => line.includes('MOCK_ERROR'))
  if (index === -1) return []
  return [
    {
      id: `${slide.id}-mock-error`,
      slideId: slide.id,
      severity: 'error',
      source:
        slide.type === 'video'
          ? 'manim'
          : projectEngine === 'typst'
            ? 'typst'
            : 'latex',
      message:
        'Mock diagnostic: MOCK_ERROR marker found. No real compiler ran.',
      file: path,
      line: index + 1,
    },
  ]
}

function runJob(
  kind: Job['kind'],
  slide: SlideSummary | null,
  quality: Job['quality'] = null,
  complete?: () => void,
): Job {
  if (jobs.some((job) => job.status === 'queued' || job.status === 'running')) {
    throw apiError(
      'JOB_ACTIVE',
      'Wait for the current mock job to finish or cancel it.',
    )
  }
  const job: Job = {
    id: `job-${++jobCounter}`,
    kind,
    slideId: slide?.id ?? null,
    quality,
    status: 'queued',
    progress: 0,
    startedAt: null,
    finishedAt: null,
    compiler:
      kind === 'render-video' || slide?.type === 'video'
        ? 'manim'
        : projectEngine === 'typst'
          ? 'typst'
          : projectCompiler,
    builderMode: 'mock',
    currentSlideId: slide?.id ?? null,
  }
  jobs = [job, ...jobs]
  emit({ name: 'job.created', data: { job: { ...job } } })
  const update = (patch: Partial<Job>) => {
    Object.assign(job, patch)
    emit({ name: 'job.updated', data: { job: { ...job } } })
  }
  const targetIds =
    kind === 'export-pdf'
      ? []
      : slide
        ? [slide.id]
        : slides.filter((item) => !buildBlocker(item)).map((item) => item.id)
  setTimeout(() => {
    if (job.status !== 'queued') return
    update({
      status: 'running',
      progress: 0.3,
      startedAt: new Date().toISOString(),
    })
    targetIds.forEach((id) => {
      const target = slides.find((item) => item.id === id)
      if (target) setStatus(target, 'building')
    })
    emit({
      name: 'job.log',
      data: {
        jobId: job.id,
        stream: 'stdout',
        line: '[mock] simulated build, no real render',
        timestamp: new Date().toISOString(),
      },
    })
  }, stepMs)
  setTimeout(() => {
    if (job.status !== 'running') return
    let failed = false
    targetIds.forEach((id) => {
      const target = slides.find((item) => item.id === id)
      if (!target) return
      const found = scan(target)
      diagnostics[id] = found
      emit({
        name: 'diagnostics.updated',
        data: { slideId: id, diagnostics: found.map((item) => ({ ...item })) },
      })
      const bad = found.some((item) => item.severity === 'error')
      // As the backend does, keep the slide a deck-wide job failed on.
      if (bad && !failed && !slide) job.currentSlideId = id
      failed ||= bad
      if (!bad && target.type === 'text') target.pageCount = 1
      if (!bad && target.type === 'video') {
        qualities.set(id, quality ?? 'low')
        if (quality !== 'high') target.verified = false
      }
      setStatus(target, bad ? 'failed' : 'ready')
    })
    complete?.()
    update({
      status: failed ? 'failed' : 'succeeded',
      progress: failed ? job.progress : 1,
      finishedAt: new Date().toISOString(),
    })
    reloaded()
  }, stepMs * 3)
  return { ...job }
}

export class MockApiClient implements ApiClient {
  async health(): Promise<Health> {
    return mockHealth
  }

  async packageState(): Promise<PackageState> {
    return { id: null, path: null, dirty: false }
  }

  async savePackage(): Promise<PackageState> {
    throw apiError(
      'FEATURE_NOT_IMPLEMENTED',
      'Use the live backend to save a .pos document.',
    )
  }

  async openProject({ path }: ProjectOpenRequest): Promise<Project> {
    if (/\.pos$/i.test(path)) {
      throw apiError(
        'FEATURE_NOT_IMPLEMENTED',
        'Use the live backend to open a .pos document.',
      )
    }
    path = path.trim()
    if (!path) throw apiError('VALIDATION_ERROR', 'Project path is required.')
    if (path === projectPath) return snapshot()
    saveProject()
    deleted.clear()
    const saved = projects.get(path)
    projectPath = path
    projectEngine = saved?.engine ?? 'beamer'
    projectCompiler = saved?.latexCompiler ?? 'pdflatex'
    slides = saved?.slides ?? initialSlides()
    sections = saved?.sections ?? []
    videoAutoplay = saved?.videoAutoplay ?? false
    slideNumberSettings = saved?.slideNumbers
    files = saved?.files ?? demoFiles()
    assets = saved?.assets ?? new Map()
    jobs = saved?.jobs ?? []
    diagnostics = saved?.diagnostics ?? {}
    qualities = saved?.qualities ?? new Map()
    exportUrl = saved?.exportUrl ?? null
    projectTitle = saved?.title ?? 'Electromagnetic Induction'
    return snapshot()
  }

  async createProject(request: ProjectCreateRequest): Promise<Project> {
    const path = request.path.trim()
    const title = request.title.trim()
    if (!path || !title)
      throw apiError('VALIDATION_ERROR', 'Project path and title are required.')
    if (path === projectPath || projects.has(path)) {
      throw apiError(
        'PROJECT_EXISTS',
        'A mock project already exists at that path.',
      )
    }
    saveProject()
    deleted.clear()
    projectPath = path
    projectTitle = title
    projectEngine = request.engine ?? 'beamer'
    projectCompiler = request.latexCompiler ?? 'pdflatex'
    slides = [
      {
        id: '001-title',
        type: 'text',
        title,
        depth: 'core',
        status: 'never-built',
        pageCount: null,
        verified: null,
      },
    ]
    sections = []
    videoAutoplay = false
    slideNumberSettings = undefined
    files = {
      [ENGINES[projectEngine].templatePath]: templates[projectEngine],
      'slides/001-title/slide.json': metadata(slides[0]),
      [sourcePath(slides[0])]:
        projectEngine === 'typst'
          ? textStarter(title)
          : `\\begin{frame}\n${title}\n\\end{frame}\n`,
    }
    jobs = []
    assets = new Map()
    diagnostics = {}
    qualities = new Map()
    sections = []
    videoAutoplay = false
    exportUrl = null
    return snapshot()
  }

  async fileTree(): Promise<FileNode> {
    const root: FileNode = {
      name: projectPath.split(/[/\\]/).filter(Boolean).at(-1) ?? 'project',
      path: '',
      type: 'directory',
      children: [],
    }
    for (const path of [...Object.keys(files), ...assets.keys()].sort()) {
      const parts = path.split('/')
      let parent = root
      parts.forEach((name, index) => {
        const children = (parent.children ??= [])
        let node = children.find((child) => child.name === name)
        if (!node) {
          node = {
            name,
            path: parts.slice(0, index + 1).join('/'),
            type: index === parts.length - 1 ? 'file' : 'directory',
          }
          children.push(node)
        }
        parent = node
      })
    }
    return root
  }
  async searchFiles(
    {
      query,
      directory,
      caseSensitive,
      limit = SEARCH_DEFAULT_RESULTS,
    }: FileSearchOptions,
    signal?: AbortSignal,
  ): Promise<FileSearchResult> {
    signal?.throwIfAborted()
    if (
      typeof query !== 'string' ||
      !query.length ||
      query.length > SEARCH_MAX_QUERY ||
      (directory !== undefined &&
        (typeof directory !== 'string' || !directory.length)) ||
      (caseSensitive !== undefined && typeof caseSensitive !== 'boolean') ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > SEARCH_MAX_RESULTS
    ) {
      throw apiError('INVALID_REQUEST', 'Invalid project search parameters.')
    }
    let scope = ''
    if (directory !== undefined) {
      try {
        scope = normalizeProjectPath(directory)
      } catch {
        throw apiError(
          'INVALID_PATH',
          'Choose a project-relative search directory.',
        )
      }
      if (isSearchExcludedPath(scope)) {
        throw apiError(
          'INVALID_PATH',
          'This project area is not accessible through file tools.',
        )
      }
    }
    const paths = [...new Set([...Object.keys(files), ...assets.keys()])]
      .sort()
      .filter(
        (path) =>
          (!scope || path.startsWith(`${scope}/`)) &&
          !isSearchExcludedPath(path),
      )
    if (scope && !paths.length) {
      if (Object.hasOwn(files, scope) || assets.has(scope)) {
        throw apiError(
          'INVALID_PATH',
          'Only project directories can be listed.',
        )
      }
      throw apiError(
        'FILE_NOT_FOUND',
        'The requested project directory was not found.',
      )
    }
    const matches: FileSearchResult['matches'] = []
    const findMatches = searchText(query, caseSensitive)
    const encoder = new TextEncoder()
    let scannedBytes = 0
    let truncated = paths.length > SEARCH_MAX_FILES
    for (const path of paths.slice(0, SEARCH_MAX_FILES)) {
      if (isSearchBinaryPath(path)) continue
      const content = files[path]
      const size = encoder.encode(content).byteLength
      if (size > SEARCH_MAX_FILE_BYTES) continue
      if (scannedBytes + size > SEARCH_MAX_BYTES) {
        truncated = true
        continue
      }
      scannedBytes += size
      if (!isSearchText(content)) continue
      for (const match of findMatches(path, content)) {
        if (matches.length === limit) return { matches, truncated: true }
        matches.push(match)
      }
    }
    return { matches, truncated }
  }
  async project(): Promise<Project> {
    return snapshot()
  }
  async updateProjectSettings(
    request: UpdateProjectSettingsRequest,
  ): Promise<Project> {
    const { videoAutoplay: autoplay, slideNumbers } = request
    if (autoplay !== undefined && typeof autoplay !== 'boolean') {
      throw apiError('INVALID_PROJECT', 'videoAutoplay must be a boolean.')
    }
    if (slideNumbers !== undefined && !isSlideNumberSettings(slideNumbers)) {
      throw apiError('INVALID_PROJECT', 'slideNumbers is invalid.')
    }
    if (autoplay === undefined && slideNumbers === undefined) {
      throw apiError('INVALID_PROJECT', 'No setting to update.')
    }
    videoAutoplay = autoplay ?? videoAutoplay
    slideNumberSettings = slideNumbers ?? slideNumberSettings
    reloaded()
    return snapshot()
  }

  async createSlide({
    type,
    title,
    afterId,
    layout,
    mediaPath,
    posterPath,
    sectionId,
    parameters,
  }: CreateSlideRequest): Promise<SlideSummary> {
    const clean = title.trim()
    if (!clean) throw apiError('VALIDATION_ERROR', 'Title is required.')
    if (layout !== undefined && (type !== 'text' || !isSlideLayout(layout))) {
      throw apiError(
        'INVALID_SLIDE',
        'Choose a supported layout for a text slide.',
      )
    }
    if (parameters !== undefined && type !== 'interactive') {
      throw apiError(
        'INVALID_SLIDE',
        'Parameter declarations are only valid for interactive slides.',
      )
    }
    if (
      (mediaPath === undefined) !== (posterPath === undefined) ||
      (mediaPath !== undefined &&
        (type !== 'video' ||
          !assets.has(mediaPath) ||
          !assets.has(posterPath ?? '')))
    ) {
      throw apiError(
        'INVALID_SLIDE',
        'Imported video and poster must be existing project assets.',
      )
    }
    const slide: SlideSummary = {
      id: nextId(clean),
      type,
      title: clean,
      depth: 'core',
      status: 'never-built',
      pageCount: null,
      verified: type === 'video' ? false : null,
      ...(mediaPath !== undefined
        ? { videoSource: 'imported' as const, verified: null }
        : type === 'video'
          ? { videoSource: 'manim' as const }
          : {}),
    }
    const interactiveMetadata =
      type === 'interactive'
        ? parseSlideMetadata(
            JSON.stringify({
              ...JSON.parse(metadata(slide)),
              parameters: parameters ?? {},
            }),
            slide.id,
          )
        : null
    const section = sectionId
      ? sections.find((candidate) => candidate.id === sectionId)
      : afterId
        ? sections.find((candidate) => candidate.slides.includes(afterId))
        : undefined
    if (sectionId && !section) {
      throw apiError('SECTION_NOT_FOUND', `No section with id ${sectionId}.`)
    }
    if (sectionId && afterId && !section?.slides.includes(afterId)) {
      throw apiError(
        'INVALID_SECTION',
        `Slide ${afterId} does not belong to section ${sectionId}.`,
      )
    }
    const at = afterId ? slides.indexOf(find(afterId)) + 1 : slides.length
    slides.splice(at, 0, slide)
    if (section) {
      const sectionAt = afterId
        ? section.slides.indexOf(afterId)
        : section.slides.length - 1
      section.slides.splice(sectionAt + 1, 0, slide.id)
      slides = canonicalSlideOrder()
    } else if (!afterId && sections.length) {
      slides = canonicalSlideOrder()
    }
    if (mediaPath === undefined) {
      files[sourcePath(slide)] = isSlideLayout(layout)
        ? layoutSource(projectEngine, layout, clean)
        : type === 'video'
          ? videoStub
          : type === 'interactive'
            ? ''
            : textStarter(clean)
    }
    files[`${directory(slide.id)}slide.json`] = interactiveMetadata
      ? `${JSON.stringify(interactiveMetadata, null, 2)}\n`
      : metadata(slide)
    if (type === 'interactive') {
      assets.set(
        `${directory(slide.id)}fallback.png`,
        new File([], 'fallback.png', { type: 'image/png' }),
      )
    }
    if (mediaPath && posterPath) {
      const parsed = JSON.parse(files[`${directory(slide.id)}slide.json`])
      delete parsed.scene
      delete parsed.sceneClass
      delete parsed.verified
      delete parsed.verifiedSourceHash
      files[`${directory(slide.id)}slide.json`] = JSON.stringify(
        { ...parsed, media: mediaPath, poster: posterPath, caption: '' },
        null,
        2,
      )
      slide.status = 'ready'
    }
    reloaded()
    return { ...slide }
  }

  async updateSlide(
    id: SlideId,
    request: UpdateSlideRequest,
  ): Promise<SlideSummary> {
    const slide = find(id)
    if ('parameters' in request && slide.type !== 'interactive') {
      throw apiError(
        'INVALID_SLIDE',
        'Parameter declarations are only valid for interactive slides.',
      )
    }
    if (
      ('autoplay' in request || 'volume' in request) &&
      slide.type !== 'video'
    ) {
      throw apiError(
        'INVALID_SLIDE',
        'Playback settings are only valid for video slides.',
      )
    }
    if (
      'autoplay' in request &&
      request.autoplay !== null &&
      typeof request.autoplay !== 'boolean'
    ) {
      throw apiError('INVALID_SLIDE', 'autoplay must be true, false or null.')
    }
    if (
      'volume' in request &&
      (typeof request.volume !== 'number' ||
        request.volume < 0 ||
        request.volume > 1)
    ) {
      throw apiError('INVALID_SLIDE', 'volume must be between 0 and 1.')
    }
    if (request.title !== undefined) slide.title = request.title.trim()
    if (request.depth !== undefined) slide.depth = request.depth
    const metadataPath = `${directory(id)}slide.json`
    const parsed = JSON.parse(files[metadataPath]) as Record<string, unknown>
    for (const [key, value] of Object.entries(request)) {
      parsed[key] = value
    }
    files[metadataPath] = `${JSON.stringify(
      parseSlideMetadata(JSON.stringify(parsed), id),
      null,
      2,
    )}\n`
    reloaded()
    return { ...slide }
  }

  async duplicateSlide(id: SlideId): Promise<SlideSummary> {
    const source = find(id)
    const sourceMetadata = JSON.parse(files[`${directory(id)}slide.json`]) as {
      media?: string
      poster?: string
    }
    const copy = await this.createSlide({
      type: source.type,
      title: `${source.title} copy`,
      afterId: id,
      ...(source.type === 'interactive'
        ? {
            parameters: JSON.parse(files[`${directory(id)}slide.json`])
              .parameters,
          }
        : {}),
      ...(sourceMetadata.media && sourceMetadata.poster
        ? {
            mediaPath: sourceMetadata.media,
            posterPath: sourceMetadata.poster,
          }
        : {}),
    })
    const fallback = assets.get(`${directory(id)}fallback.png`)
    if (fallback) assets.set(`${directory(copy.id)}fallback.png`, fallback)
    for (const [path, content] of Object.entries(files)) {
      if (!path.startsWith(directory(id))) continue
      const name = path.slice(directory(id).length)
      if (name === 'slide.json') {
        files[`${directory(copy.id)}${name}`] =
          JSON.stringify(
            {
              ...JSON.parse(content),
              id: copy.id,
              title: copy.title,
            },
            null,
            2,
          ) + '\n'
      } else {
        files[`${directory(copy.id)}${name}`] = content
      }
    }
    reloaded()
    return find(copy.id)
  }

  async deleteSlide(id: SlideId): Promise<void> {
    const slide = find(id)
    deleted.set(id, {
      slide,
      order: slides.map((item) => item.id),
      section: sections.find((section) => section.slides.includes(id))?.id,
      files: Object.entries(files).filter(([path]) =>
        path.startsWith(directory(id)),
      ),
      assets: [...assets].filter(([path]) => path.startsWith(directory(id))),
    })
    slides = slides.filter((item) => item.id !== id)
    sections = sections.map((section) => ({
      ...section,
      slides: section.slides.filter((slideId) => slideId !== id),
    }))
    for (const path of Object.keys(files)) {
      if (path.startsWith(directory(id))) delete files[path]
    }
    qualities.delete(id)
    delete diagnostics[id]
    reloaded()
  }

  async restoreSlide(id: SlideId): Promise<SlideSummary> {
    const entry = deleted.get(id)
    if (!entry) {
      throw apiError(
        'SLIDE_NOT_FOUND',
        `Deleted slide ${id} can no longer be restored.`,
      )
    }
    const slide = { ...entry.slide, status: 'never-built' as const }
    const before = entry.order.slice(0, entry.order.indexOf(id)).reverse()
    const previous = before.find((other) =>
      slides.some((item) => item.id === other),
    )
    slides.splice(
      previous ? slides.findIndex((item) => item.id === previous) + 1 : 0,
      0,
      slide,
    )
    const section = sections.find((item) => item.id === entry.section)
    if (section) {
      const anchor = before.find((other) => section.slides.includes(other))
      section.slides.splice(
        anchor ? section.slides.indexOf(anchor) + 1 : 0,
        0,
        id,
      )
    }
    if (sections.length) slides = canonicalSlideOrder()
    for (const [path, content] of entry.files) files[path] = content
    for (const [path, file] of entry.assets) assets.set(path, file)
    deleted.delete(id)
    reloaded()
    return slide
  }

  async reorderSlides(
    ids: SlideId[],
    memberships?: SectionMembership[],
  ): Promise<void> {
    if (
      ids.length !== slides.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !slides.some((slide) => slide.id === id))
    ) {
      throw apiError(
        'VALIDATION_ERROR',
        'Slide order must contain every slide exactly once.',
      )
    }
    if (memberships) {
      if (
        memberships.length !== sections.length ||
        new Set(memberships.map(({ id }) => id)).size !== sections.length
      ) {
        throw apiError(
          'INVALID_SECTION',
          'Section membership must include every section.',
        )
      }
      sections = sections.map((section) => {
        const next = memberships.find(({ id }) => id === section.id)
        if (!next) throw apiError('INVALID_SECTION', 'Unknown section.')
        return {
          ...section,
          slides: ids.filter((id) => next.slides.includes(id)),
        }
      })
    } else {
      sections = sections.map((section) => ({
        ...section,
        slides: ids.filter((id) => section.slides.includes(id)),
      }))
    }
    slides = ids.map((id) => find(id))
    slides = canonicalSlideOrder()
    reloaded()
  }

  async createSection(title: string): Promise<DeckSection> {
    const clean = title.trim()
    if (!clean || clean.length > 120) {
      throw apiError(
        'INVALID_SECTION',
        'Section title must be 1-120 characters.',
      )
    }
    const section = {
      id: nextSectionId(),
      title: clean,
      collapsed: false,
      slides: [],
    }
    sections.push(section)
    reloaded()
    return { ...section, slides: [] }
  }

  async updateSection(
    id: SectionId,
    patch: { title?: string; collapsed?: boolean },
  ): Promise<DeckSection> {
    const section = sections.find((candidate) => candidate.id === id)
    if (!section)
      throw apiError('SECTION_NOT_FOUND', `No section with id ${id}.`)
    if (patch.title !== undefined) {
      const title = patch.title.trim()
      if (!title || title.length > 120) {
        throw apiError(
          'INVALID_SECTION',
          'Section title must be 1-120 characters.',
        )
      }
      section.title = title
    }
    if (patch.collapsed !== undefined) section.collapsed = patch.collapsed
    reloaded()
    return { ...section, slides: [...section.slides] }
  }

  async deleteSection(id: SectionId): Promise<void> {
    const section = sections.find((candidate) => candidate.id === id)
    if (!section)
      throw apiError('SECTION_NOT_FOUND', `No section with id ${id}.`)
    if (section.slides.length) {
      throw apiError(
        'SECTION_NOT_EMPTY',
        'Move every slide out of a section before deleting it.',
      )
    }
    sections = sections.filter((candidate) => candidate.id !== id)
    reloaded()
  }

  async reorderSections(ids: SectionId[]): Promise<SectionId[]> {
    if (
      ids.length !== sections.length ||
      new Set(ids).size !== sections.length ||
      ids.some((id) => !sections.some((section) => section.id === id))
    ) {
      throw apiError(
        'INVALID_SECTION',
        'Section order must contain every section exactly once.',
      )
    }
    sections = ids.map((id) => sections.find((section) => section.id === id)!)
    slides = canonicalSlideOrder()
    reloaded()
    return [...ids]
  }

  async readFile(path: string): Promise<{ path: string; content: string }> {
    if (assets.has(path)) {
      throw apiError('BINARY_FILE', 'Assets cannot be read as source text.')
    }
    if (!Object.hasOwn(files, path)) {
      throw apiError('FILE_NOT_FOUND', `No file at ${path}.`)
    }
    return { path, content: files[path] }
  }

  async uploadAsset(file: File) {
    const destination = assets
    const path = await mockAssetPath(file)
    if (destination.has(path)) {
      throw apiError('ASSET_EXISTS', 'An asset already uses this filename.')
    }
    destination.set(path, file)
    if (destination === assets) {
      for (const slide of slides) {
        if (slide.type === 'text' && slide.status === 'ready') {
          setStatus(slide, 'stale')
        }
      }
      emit({ name: 'file.changed', data: { path, origin: 'app' } })
    }
    return { path }
  }

  async writeFile({ path, content }: FileContent): Promise<FileWriteResult> {
    await this.readFile(path)
    const slide = path.startsWith('slides/') ? find(path.split('/')[1]) : null
    if (slide && path.endsWith('/slide.json')) {
      let parsed: unknown
      try {
        parsed = JSON.parse(content)
      } catch {
        throw apiError('VALIDATION_ERROR', 'Slide metadata must be valid JSON.')
      }
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !('id' in parsed) ||
        parsed.id !== slide.id ||
        !('type' in parsed) ||
        parsed.type !== slide.type ||
        !('title' in parsed) ||
        typeof parsed.title !== 'string' ||
        !parsed.title.trim() ||
        !('depth' in parsed) ||
        (parsed.depth !== 'core' &&
          parsed.depth !== 'deep-dive' &&
          parsed.depth !== 'appendix')
      )
        throw apiError(
          'VALIDATION_ERROR',
          'Keep the slide id and type, and supply a title and valid depth.',
        )
      slide.title = parsed.title
      slide.depth = parsed.depth
    }
    files[path] = content
    for (const target of slide ? [slide] : slides) {
      if (target.status === 'building' || target.status === 'never-built')
        continue
      if (target.type === 'video') target.verified = false
      setStatus(target, 'stale')
    }
    emit({ name: 'file.changed', data: { path, origin: 'app' } })
    reloaded()
    return { path, written: true }
  }

  async buildSlide(id: SlideId): Promise<Job> {
    const blocker = buildBlocker(find(id))
    if (blocker) throw apiError('INVALID_SLIDE', blocker)
    return runJob('build-slide', find(id))
  }

  async buildAll(): Promise<Job> {
    return runJob('build-all', null)
  }

  async buildEstimate(): Promise<BuildEstimate> {
    const count = (type: string) =>
      slides.filter((item) => item.type === type).length
    const buildable = slides.filter((item) => !buildBlocker(item))
    const pending = buildable.filter((item) => item.status !== 'ready')
    const videos = pending.filter((item) => item.type === 'video').length
    return {
      builderMode: 'mock',
      scheduling: 'concurrent',
      fromPackage: false,
      trusted: true,
      slides: {
        total: slides.length,
        text: count('text'),
        video: count('video'),
        importedVideo: 0,
        interactive: count('interactive'),
      },
      toBuild: { text: pending.length - videos, video: videos },
      upToDate: buildable.length - pending.length,
      estimatedSeconds: pending.length,
      confidence: 'low',
      heavy: false,
      warnings: [],
      concurrency: { text: 4, video: 1 },
      machine: { cores: 4, memoryGb: 8 },
    }
  }

  async renderVideo(id: SlideId, quality: VideoQuality): Promise<Job> {
    const slide = find(id)
    if (slide.type !== 'video')
      throw apiError('VALIDATION_ERROR', 'Select a video slide to render.')
    if (quality === 'high' && (!slide.verified || slide.status !== 'ready')) {
      throw apiError(
        'VIDEO_NOT_VERIFIED',
        'Verify the current preview before rendering final quality.',
      )
    }
    return runJob('render-video', slide, quality)
  }

  async verifyVideo(id: SlideId, verified: boolean): Promise<SlideSummary> {
    const slide = find(id)
    if (
      slide.type !== 'video' ||
      slide.status !== 'ready' ||
      !qualities.has(id)
    ) {
      throw apiError(
        'VALIDATION_ERROR',
        'Build the video before marking it verified.',
      )
    }
    slide.verified = verified
    reloaded()
    return { ...slide }
  }

  async exportPdf(options: ExportOptions): Promise<Job> {
    const eligible = slides.filter(
      (slide) =>
        (options.slideIds?.includes(slide.id) ?? true) &&
        (options.depthFilter === 'full' ||
          (options.depthFilter === 'core'
            ? slide.depth === 'core'
            : slide.depth !== 'appendix')) &&
        (slide.pageCount ||
          slide.type === 'interactive' ||
          (slide.type === 'video' &&
            options.videoSlides !== 'skip' &&
            qualities.has(slide.id))),
    )
    if (!eligible.length)
      throw apiError(
        'NOTHING_TO_EXPORT',
        'Build an included slide before exporting.',
      )
    return runJob('export-pdf', null, null, () => {
      if (exportUrl) URL.revokeObjectURL(exportUrl)
      exportUrl = URL.createObjectURL(mockHandout(projectTitle, eligible))
    })
  }

  latestExportUrl() {
    if (!exportUrl)
      throw apiError('EXPORT_NOT_FOUND', 'No completed handout is available.')
    return exportUrl
  }

  artifactUrl(_id: SlideId, file: string) {
    if (file === 'slide.pdf') return mockPdf
    if (file === 'scene.low.mp4' || file === 'scene.high.mp4') return mockVideo
    if (file === 'poster.png') return mockPoster
    throw apiError('ARTIFACT_NOT_FOUND', `No mock fixture for ${file}.`)
  }
  importedVideoUrl(id: SlideId) {
    const metadata = JSON.parse(files[`${directory(id)}slide.json`]) as {
      media?: string
    }
    const file = metadata.media ? assets.get(metadata.media) : undefined
    if (!file)
      throw apiError('OUTPUT_MISSING', 'Imported video is unavailable.')
    return URL.createObjectURL(file)
  }
  importedVideoPosterUrl(id: SlideId) {
    const metadata = JSON.parse(files[`${directory(id)}slide.json`]) as {
      poster?: string
    }
    const file = metadata.poster ? assets.get(metadata.poster) : undefined
    if (!file)
      throw apiError('OUTPUT_MISSING', 'Imported poster is unavailable.')
    return URL.createObjectURL(file)
  }
  interactiveFallbackUrl(id: SlideId) {
    if (find(id).type !== 'interactive')
      throw apiError('INVALID_SLIDE', 'Slide is not interactive.')
    return mockPoster
  }

  async buildMetadata(id: SlideId): Promise<BuildMetadata | null> {
    const slide = find(id)
    const hasOutput =
      slide.type === 'video' ? qualities.has(id) : Boolean(slide.pageCount)
    if (!hasOutput) return null
    const build = jobs.find(
      (job) =>
        job.status === 'succeeded' &&
        (job.slideId === id || job.kind === 'build-all'),
    )
    return {
      inputHash: '0'.repeat(64),
      builderMode: 'mock',
      builtAt: build?.finishedAt ?? new Date(0).toISOString(),
      pageCount: slide.pageCount,
      quality: qualities.get(id),
    }
  }

  async sourceLocation(): Promise<never> {
    throw apiError(
      'SOURCE_MAP_UNAVAILABLE',
      'Click-to-source is unavailable for mock builds. Use real builds to enable it.',
    )
  }

  async jobs(): Promise<Job[]> {
    return jobs.map((job) => ({ ...job }))
  }

  async cancelJob(id: string): Promise<void> {
    const job = jobs.find((item) => item.id === id)
    if (!job || (job.status !== 'queued' && job.status !== 'running')) return
    job.status = 'cancelled'
    job.finishedAt = new Date().toISOString()
    emit({ name: 'job.updated', data: { job: { ...job } } })
    slides
      .filter(
        (slide) =>
          slide.status === 'building' &&
          (!job.slideId || slide.id === job.slideId),
      )
      .forEach((slide) => setStatus(slide, 'stale'))
  }

  async diagnostics(id?: SlideId): Promise<Diagnostic[]> {
    const items =
      id === undefined
        ? Object.values(diagnostics).flat()
        : (diagnostics[id] ?? [])
    return items.map((item) => ({ ...item }))
  }

  async aiStatus(): Promise<AiStatus> {
    return { configured: aiConfigured }
  }

  async aiContext(slideId: SlideId): Promise<AiContext> {
    const slide = find(slideId)
    if (slide.type !== 'text') {
      throw apiError(
        'AI_UNSUPPORTED_SLIDE',
        'AI editing is available for text slides only.',
      )
    }
    const engine = ENGINES[projectEngine]
    const path = sourcePath(slide)
    const source = files[path]
    const found = (diagnostics[slideId] ?? []).map(
      (item) =>
        `- ${item.severity} [${item.source}] ${item.file ?? ''}:${item.line ?? ''}: ${item.message}`,
    )
    const content = [
      `Deck engine: ${engine.label}`,
      `File to edit: ${path}`,
      `<current-file>\n${source}\n</current-file>`,
      `Deck template (${engine.templatePath}, read-only):`,
      `<template>\n${files[engine.templatePath] ?? '(missing)'}\n</template>`,
      'Current diagnostics for this slide:',
      found.join('\n') || '(none)',
    ].join('\n')
    return {
      slideId,
      path,
      sourceHash: mockHash(source),
      provider: 'fake',
      model: 'mock',
      instructions: `Mock instructions: edit one ${engine.label} slide.`,
      content,
      contextHash: mockHash(content),
    }
  }

  async aiPropose(
    { slideId, contextHash, consent }: AiProposalRequest,
    { signal, onDelta }: AiStreamOptions,
  ): Promise<AiProposal> {
    if (consent !== true)
      throw apiError('VALIDATION_ERROR', 'Consent is required.')
    if (!aiConfigured)
      throw apiError('AI_NOT_CONFIGURED', 'No AI provider is configured.')
    const context = await this.aiContext(slideId)
    if (context.contextHash !== contextHash) {
      throw apiError(
        'AI_CONTEXT_CHANGED',
        'The content to be sent changed. Review it and send again.',
      )
    }
    const project = projectPath
    const original = files[context.path]
    const proposed = mockAiEdit(original)
    const step = Math.ceil(proposed.length / 3)
    for (let start = 0; start < proposed.length; start += step) {
      await new Promise((resolve) => setTimeout(resolve, stepMs))
      if (signal.aborted)
        throw apiError('AI_CANCELLED', 'Generation cancelled.')
      onDelta(proposed.slice(start, start + step))
    }
    const proposalId = `mock-proposal-${++aiCounter}`
    aiProposals.set(proposalId, {
      project,
      path: context.path,
      original,
      proposed,
    })
    return {
      proposalId,
      slideId,
      path: context.path,
      sourceHash: context.sourceHash,
      original,
      proposed,
    }
  }

  async aiReject(proposalId: string): Promise<void> {
    if (!aiProposals.delete(proposalId)) {
      throw apiError('AI_PROPOSAL_NOT_FOUND', 'This proposal is gone.')
    }
  }

  async aiAccept(proposalId: string): Promise<AiApplyResult> {
    const proposal = aiProposals.get(proposalId)
    if (!proposal || proposal.project !== projectPath) {
      throw apiError('AI_PROPOSAL_NOT_FOUND', 'This proposal is gone.')
    }
    aiProposals.delete(proposalId)
    const { project, path, original, proposed } = proposal
    if (files[path] !== original) throw aiConflict()
    const checkpointId = `mock-checkpoint-${++aiCounter}`
    aiCheckpoints.set(checkpointId, {
      project,
      path,
      before: original,
      after: proposed,
    })
    await this.writeFile({ path, content: proposed })
    return { path, expectedHash: mockHash(proposed), checkpointId }
  }

  async aiUndo(checkpointId: string): Promise<AiUndoResult> {
    const change = aiCheckpoints.get(checkpointId)
    if (!change || change.project !== projectPath) {
      throw apiError(
        'CHECKPOINT_NOT_FOUND',
        'This AI edit can no longer be undone here.',
      )
    }
    if (files[change.path] !== change.after) throw aiConflict()
    aiCheckpoints.delete(checkpointId)
    await this.writeFile({ path: change.path, content: change.before })
    return {
      path: change.path,
      expectedHash: mockHash(change.before),
      safetyCheckpointId: `mock-checkpoint-${++aiCounter}`,
    }
  }

  subscribe(
    listener: (event: ApiEvent) => void,
    onConnectionChange?: (connected: boolean) => void,
  ): () => void {
    listeners.add(listener)
    onConnectionChange?.(true)
    return () => {
      listeners.delete(listener)
    }
  }
}

export const mockControls = {
  setStepMs(ms: number) {
    stepMs = ms
  },
  setAiConfigured(value: boolean) {
    aiConfigured = value
  },
  reset() {
    aiConfigured = true
    aiProposals.clear()
    aiCheckpoints.clear()
    slides = initialSlides()
    files = demoFiles()
    assets = new Map()
    jobs = []
    diagnostics = {}
    jobCounter = 0
    stepMs = 250
    projectTitle = 'Electromagnetic Induction'
    projectPath = './demo-lecture'
    projectEngine = 'beamer'
    for (const saved of projects.values()) {
      if (saved.exportUrl) URL.revokeObjectURL(saved.exportUrl)
    }
    if (exportUrl) URL.revokeObjectURL(exportUrl)
    exportUrl = null
    projects.clear()
    qualities = new Map()
    sections = []
    videoAutoplay = false
    slideNumberSettings = undefined
    listeners.clear()
    deleted.clear()
  },
}
