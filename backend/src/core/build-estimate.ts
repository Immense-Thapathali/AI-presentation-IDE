/**
 * Build time estimates. Everything here is static: sources are read as text and never executed,
 * so an unapproved project can be estimated safely.
 */
import type { MachineProfile, Scheduling } from './build-scheduling.js';
import { configFile, readUserJson, writeUserJson } from './project-trust.js';
import type { DeckEngine, LatexCompiler, SlideMetadata } from './model.js';
import type { ProjectStore } from './project-store.js';

export type Confidence = 'low' | 'medium' | 'high';

export interface SlideCost {
  kind: 'text' | 'video';
  /** Timing samples are kept per category. */
  category: string;
  /** Seconds on a 4-core reference computer, before any measurement. */
  baseSeconds: number;
  /** Loop or sample counts large enough to make a build run for a very long time. */
  suspicious: boolean;
}

export interface BuildEstimate {
  builderMode: 'real' | 'mock';
  scheduling: Scheduling;
  fromPackage: boolean;
  trusted: boolean;
  slides: { total: number; text: number; video: number; importedVideo: number; interactive: number };
  toBuild: { text: number; video: number };
  upToDate: number;
  estimatedSeconds: number;
  confidence: Confidence;
  heavy: boolean;
  warnings: string[];
  concurrency: { text: number; video: number };
  machine: MachineProfile;
}

export const HEAVY_TOTAL_SECONDS = 180;
export const HEAVY_SLIDE_SECONDS = 90;
export const HEAVY_VIDEO_COUNT = 5;
export const HEAVY_SLIDE_COUNT = 80;

const TEXT_SECONDS = { pdflatex: 3, xelatex: 5, lualatex: 8, typst: 0.5 } as const;
const MAX_SCANNED_BYTES = 1024 * 1024;
const LARGE_WORK = [
  /\b(?:range|linspace|arange)\s*\([^()\n]{0,80}?\d{5,}/,
  /\bsamples(?:\s+y)?\s*=\s*\d{4,}/,
  /\\foreach[^{\n]{0,80}\{[^}\n]{0,80}\.\.\.\s*,\s*\d{4,}/,
  /\bwhile\s+True\s*:/,
];

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

export async function slideCost(
  store: ProjectStore,
  slide: SlideMetadata,
  options: { mode: 'real' | 'mock'; engine: DeckEngine; compiler: LatexCompiler },
): Promise<SlideCost> {
  const kind = slide.type === 'video' ? 'video' : 'text';
  const directory = `slides/${slide.id}`;
  let source = '';
  let figures = 0;
  let oversized = false;
  for (const path of await store.listFiles(directory)) {
    if (path === 'build' || path.startsWith('build/') || !/\.(tex|typ|py)$/i.test(path)) continue;
    if (path.startsWith('figures/')) figures += 1;
    if (await store.fileSize(`${directory}/${path}`) > MAX_SCANNED_BYTES) oversized = true;
    else source += `${await store.readText(`${directory}/${path}`)}\n`;
  }
  const suspicious = oversized || LARGE_WORK.some((pattern) => pattern.test(source));
  const toolchain = kind === 'video' ? 'manim' : options.engine === 'typst' ? 'typst' : options.compiler;
  const category = `${options.mode}:${toolchain}`;
  if (options.mode === 'mock') {
    return { kind, category, baseSeconds: kind === 'video' ? 0.8 : 0.05, suspicious };
  }
  const baseSeconds = toolchain === 'manim'
    ? 15 + 2.5 * count(source, /\bself\.(?:play|wait)\s*\(/g) + (/\b(?:Math)?Tex\s*\(/.test(source) ? 5 : 0)
    : TEXT_SECONDS[toolchain] +
      0.1 * count(source, /\\(?:pause|only|onslide|uncover)\b|#pause\b/g) +
      (/\\begin\{(?:tikzpicture|axis)\}/.test(source) ? 3 : 0) +
      4 * figures +
      source.length / 20_000;
  return { kind, category, baseSeconds, suspicious };
}

function machineFactor({ cores, memoryGb }: MachineProfile): number {
  return Math.sqrt(4 / Math.max(1, Math.min(cores, 8))) * (memoryGb < 4 ? 1.5 : 1);
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

const KEPT_SAMPLES = 20;

/** Measured "actual / reference" ratios of earlier builds on this computer. */
export class BuildTimings {
  private samples: Promise<Record<string, number[]>> | null = null;
  private writing = Promise.resolve();

  constructor(private readonly file = configFile('build-timings.json', 'KERNOVA_TIMINGS_FILE')) {}

  private load(): Promise<Record<string, number[]>> {
    this.samples ??= readUserJson(this.file).then((value) => {
      if (typeof value !== 'object' || value === null) return {};
      return Object.fromEntries(Object.entries(value).map(([key, list]) => [
        key,
        Array.isArray(list) ? list.filter((n): n is number => Number.isFinite(n) && n > 0) : [],
      ]));
    });
    return this.samples;
  }

  async record(cost: SlideCost, seconds: number): Promise<void> {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const samples = await this.load();
    samples[cost.category] = [...(samples[cost.category] ?? []), seconds / cost.baseSeconds].slice(-KEPT_SAMPLES);
    // A lost timing only makes the next estimate rougher, so write errors are ignored.
    this.writing = this.writing.then(() => writeUserJson(this.file, samples)).catch(() => undefined);
    await this.writing;
  }

  /** Returns a function so that one snapshot of the samples prices a whole deck. */
  async pricer(machine: MachineProfile) {
    const samples = await this.load();
    return (cost: SlideCost) => {
      const measured = samples[cost.category] ?? [];
      return {
        seconds: cost.baseSeconds * (measured.length ? median(measured) : machineFactor(machine)),
        samples: measured.length,
      };
    };
  }
}

export function confidenceFor(sampleCounts: number[], suspicious: boolean): Confidence {
  if (sampleCounts.length === 0) return 'high';
  const fewest = Math.min(...sampleCounts);
  if (suspicious || fewest < 3) return 'low';
  return fewest < 10 ? 'medium' : 'high';
}

/** Wall-clock time for the pending slides; text and video slides run in separate pools. */
export function wallSeconds(
  pending: readonly { kind: 'text' | 'video'; seconds: number }[],
  concurrency: { text: number; video: number },
  scheduling: Scheduling,
): number {
  const total = (list: typeof pending) => list.reduce((sum, item) => sum + item.seconds, 0);
  if (scheduling === 'linear') return total(pending);
  return Math.max(0, ...(['text', 'video'] as const).map((kind) => {
    const list = pending.filter((item) => item.kind === kind);
    return Math.max(total(list) / concurrency[kind], ...list.map((item) => item.seconds));
  }));
}

export function heavyWarnings(input: {
  seconds: number;
  slides: number;
  videos: number;
  slowest: number;
  suspicious: string[];
}): string[] {
  const warnings: string[] = [];
  if (input.seconds > HEAVY_TOTAL_SECONDS) warnings.push('Building this deck is expected to take several minutes.');
  if (input.videos > HEAVY_VIDEO_COUNT) warnings.push(`${input.videos} videos need rendering.`);
  if (input.slides > HEAVY_SLIDE_COUNT) warnings.push(`This is a large deck (${input.slides} slides).`);
  if (input.slowest > HEAVY_SLIDE_SECONDS) warnings.push('At least one slide is unusually expensive.');
  if (input.suspicious.length) {
    warnings.push(
      `Very large loops or sample counts in ${input.suspicious.slice(0, 5).join(', ')}; it may run far longer than estimated.`,
    );
  }
  return warnings;
}
