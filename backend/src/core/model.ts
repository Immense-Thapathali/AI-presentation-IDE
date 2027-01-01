import type { SlideNumberSettings } from './slide-numbers.js';

export type SlideType = 'text' | 'video' | 'interactive';
export type SlideDepth = 'core' | 'deep-dive' | 'appendix';
export type SlideStatus = 'never-built' | 'stale' | 'building' | 'ready' | 'failed';

export interface ProjectSettings {
  aspectRatio: '16:9';
  previewVideoQuality: 'low';
  finalVideoQuality: 'high';
  videoAutoplay?: boolean;
  /** Absent means slide numbers are off. */
  slideNumbers?: SlideNumberSettings;
}

export interface DeckSection {
  id: string;
  title: string;
  collapsed: boolean;
  slides: string[];
}

export interface SectionMembership {
  id: string;
  slides: string[];
}

export type DeckEngine = 'beamer' | 'typst';
export const DECK_ENGINES: readonly DeckEngine[] = ['beamer', 'typst'];

export type LatexCompiler = 'pdflatex' | 'xelatex' | 'lualatex';
export const LATEX_COMPILERS: readonly LatexCompiler[] = ['pdflatex', 'xelatex', 'lualatex'];
export const LATEX_COMPILER_LABELS: Readonly<Record<LatexCompiler, string>> = {
  pdflatex: 'pdfLaTeX',
  xelatex: 'XeLaTeX',
  lualatex: 'LuaLaTeX',
};

export interface ProjectManifest {
  version: 1;
  title: string;
  author: string;
  /** Absent in decks created before engine selection; those are Beamer decks. */
  engine?: DeckEngine;
  /** Beamer decks only. Absent means pdflatex. */
  latexCompiler?: LatexCompiler;
  slides: string[];
  /** Absent in older projects; all slides are unsectioned. */
  sections?: DeckSection[];
  settings: ProjectSettings;
}

export function canonicalSlideOrder(
  slideOrder: string[],
  sections: readonly DeckSection[],
): string[] {
  const sectioned = new Set(sections.flatMap((section) => section.slides));
  return [
    ...slideOrder.filter((id) => !sectioned.has(id)),
    ...sections.flatMap((section) => section.slides),
  ];
}

interface SlideBase {
  id: string;
  title: string;
  type: SlideType;
  notes: string;
  depth: SlideDepth;
  durationSec: number | null;
  video: null;
}

export interface TextSlide extends SlideBase {
  type: 'text';
  source: string;
  override: string | null;
}

export interface VideoSlide extends SlideBase {
  type: 'video';
  scene: string;
  sceneClass: string;
  caption: string;
  verified: boolean;
  verifiedSourceHash: string | null;
  autoplay?: boolean | null;
  volume?: number;
}

export interface ImportedVideoSlide extends SlideBase {
  type: 'video';
  media: string;
  poster: string;
  caption: string;
  autoplay?: boolean | null;
  volume?: number;
}

export type InteractiveParameter =
  | { type: 'number'; default: number; min: number; max: number }
  | { type: 'boolean'; default: boolean }
  | { type: 'select'; default: string; options: string[] };

export type InteractiveRenderer = 'canvas' | 'webgl';

export interface InteractiveSlide extends SlideBase {
  type: 'interactive';
  script: string;
  fallback: string;
  parameters: Record<string, InteractiveParameter>;
  renderer?: InteractiveRenderer;
}

export type SlideMetadata = TextSlide | VideoSlide | ImportedVideoSlide | InteractiveSlide;

export interface SlideSummary {
  id: string;
  type: SlideType;
  title: string;
  depth: SlideDepth;
  status: SlideStatus;
  pageCount: number | null;
  verified: boolean | null;
  videoSource?: 'manim' | 'imported';
}

export function isImportedVideoSlide(
  slide: SlideMetadata,
): slide is ImportedVideoSlide {
  return slide.type === 'video' && 'media' in slide;
}

export interface ProjectSnapshot {
  manifest: ProjectManifest;
  slides: SlideSummary[];
}

export type JobKind = 'build-slide' | 'build-all' | 'render-video' | 'export-pdf';
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
export type JobQuality = 'low' | 'high';

export interface Job {
  id: string;
  kind: JobKind;
  slideId: string | null;
  quality: JobQuality | null;
  status: JobStatus;
  progress: number;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode?: string;
  compiler?: JobCompiler;
  builderMode?: 'real' | 'mock';
  currentSlideId?: string | null;
  /** Deck builds only: slides compiled so far, out of those that needed compiling. */
  slidesDone?: number;
  slidesTotal?: number;
  remainingSeconds?: number;
}

export type JobCompiler = LatexCompiler | 'typst' | 'manim';

export type DiagnosticSeverity = 'error' | 'warning' | 'info';
export type DiagnosticSource = 'latex' | 'typst' | 'python' | 'manim' | 'toolchain' | 'project';

export interface Diagnostic {
  id: string;
  slideId?: string | null;
  severity: DiagnosticSeverity;
  source: DiagnosticSource;
  message: string;
  file?: string;
  line?: number;
  column?: number;
  snippet?: string;
  raw?: string;
}

export interface TextSlidePatch {
  title?: string;
  notes?: string;
  depth?: SlideDepth;
}

export interface VideoSlidePatch extends TextSlidePatch {
  caption?: string;
  sceneClass?: string;
  autoplay?: boolean | null;
  volume?: number;
}

export interface InteractiveSlidePatch extends TextSlidePatch {
  parameters?: Record<string, InteractiveParameter>;
}

export type SlidePatch = TextSlidePatch | VideoSlidePatch | InteractiveSlidePatch;

export function deckEngine(manifest: Pick<ProjectManifest, 'engine'>): DeckEngine {
  return manifest.engine ?? 'beamer';
}

export function latexCompiler(manifest: Pick<ProjectManifest, 'latexCompiler'>): LatexCompiler {
  return manifest.latexCompiler ?? 'pdflatex';
}
