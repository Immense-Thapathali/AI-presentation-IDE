import type { AssembledDeck, DeckEntry, DeckLayout } from '../core/deck-assembler.js';
import type { JobExecutionContext } from '../core/job-queue.js';
import type { DeckEngine, Diagnostic, JobQuality, LatexCompiler, SlideMetadata, TextSlide } from '../core/model.js';

export interface WrapperOptions {
  /** Suppresses theme page numbers because the deck draws its own. */
  hidePageNumbers?: boolean;
}

export interface EngineTools {
  /** Null when that compiler is not installed or unhealthy. */
  latexCompilers: Record<LatexCompiler, string | null>;
  typst: string | null;
  typstPackagePath: string | null;
}

export interface EngineCompileRequest {
  slide: TextSlide;
  /** Absolute temp workspace that mirrors the project's template/ and slides/<id>/ only. */
  workspace: string;
  /** Absolute path of the generated wrapper inside slides/<id>/build. */
  wrapperPath: string;
  outputDirectory: string;
  /** Compiler selected by the deck; only the Beamer engine uses it. */
  latexCompiler: LatexCompiler;
  tools: EngineTools;
  run(executable: string, args: string[], label: string, env?: NodeJS.ProcessEnv): Promise<void>;
}

/** Engine-specific knowledge. Everything outside src/engines asks the engine instead of branching on its id. */
export interface SlideEngine {
  readonly id: DeckEngine;
  readonly label: string;
  readonly diagnosticSource: 'latex' | 'typst';
  readonly sourceFilename: string;
  readonly sourceExtension: string;
  /** Files written when a deck is created, keyed by project-relative path. */
  readonly templateFiles: Readonly<Record<string, string>>;
  /** Gzipped SyncTeX file `compile` leaves in the output directory; absent when unsupported. */
  readonly sourceMapFilename?: string;
  starterSlide(title: string): string;
  /** Wraps one slide in the deck template so single-slide output equals its deck pages. */
  createWrapper(slide: TextSlide, options?: WrapperOptions): { filename: string; contents: string };
  compile(request: EngineCompileRequest): Promise<string>;
  estimateMockPages(source: string): number;
}

export interface SlideBuildResult {
  metadata: {
    inputHash: string;
    builderMode: 'real' | 'mock';
    builtAt: string;
    pageCount: number | null;
    quality?: JobQuality;
  };
  /** Project-relative output files written by this build. */
  outputs: string[];
  diagnostics: Diagnostic[];
}

/**
 * The single builder interface used by BuildService for both engines and both
 * builder modes. Cancellation is the job's AbortSignal in `context.signal`;
 * aborting terminates the child process tree and rejects with an AbortError.
 */
export interface SlideBuilder {
  readonly engine: SlideEngine;
  readonly mode: 'real' | 'mock';
  buildSlide(
    slide: SlideMetadata,
    quality: JobQuality,
    inputHash: string,
    context: JobExecutionContext,
  ): Promise<SlideBuildResult>;
  buildDeck(entries: DeckEntry[], title: string, layout?: DeckLayout): Promise<AssembledDeck>;
  diagnose(log: string, slide: SlideMetadata): Promise<Diagnostic[]>;
}
