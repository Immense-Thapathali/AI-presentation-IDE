import { createHash } from 'node:crypto';
import { locateSource, type SourceLocation, type SourceQuery } from './source-location.js';
import { hashInputs } from './hash-service.js';
import { parseSlideMetadata } from './manifest.js';
import { ProjectError } from './errors.js';
import { directoryTrustKey, isProjectTrusted } from './project-trust.js';
import {
  BuildTimings,
  confidenceFor,
  heavyWarnings,
  slideCost,
  wallSeconds,
  type BuildEstimate,
  type SlideCost,
} from './build-estimate.js';
import {
  concurrencyFor,
  isLocalProject,
  machineProfile,
  type MachineProfile,
  type Scheduling,
} from './build-scheduling.js';
import type { DiagnosticStore } from './diagnostic-store.js';
import { createDiagnostic } from './diagnostic-store.js';
import type { JobExecutionContext, JobQueue } from './job-queue.js';
import type {
  Diagnostic,
  Job,
  JobCompiler,
  JobQuality,
  ProjectManifest,
  ProjectSnapshot,
  SlideMetadata,
  SlideStatus,
} from './model.js';
import { deckEngine, isImportedVideoSlide, latexCompiler } from './model.js';
import { ProjectService } from './project-service.js';
import type { ProjectStore } from './project-store.js';
import type { RealBuilderTools } from '../builders/real-builder.js';
import { createSlideBuilder } from '../builders/slide-builder.js';
import { getEngine, type SlideBuilder } from '../engines/index.js';
import { videoSceneSourceHash } from './video-verification.js';
import type { DeckEntry, DeckLayout, PageOrientation, PaperSize } from './deck-assembler.js';
import { slideNumbers } from './slide-numbers.js';

export interface ExportOptions {
  depthFilter: 'full' | 'core' | 'skip-appendix';
  /** `placeholder` shows a static frame; `text` keeps only title and caption. */
  videoSlides: 'skip' | 'placeholder' | 'text';
  /** Limits the export to these slides, in deck order; absent means all. */
  slideIds?: string[];
  /** False leaves out the numbers of a deck that shows them. */
  slideNumbers?: boolean;
  /** Absent keeps the slide's own page size. */
  paper?: PaperSize;
  orientation?: PageOrientation;
}

export const DECK_OUTPUT = 'build/deck.pdf';
export const EXPORT_OUTPUT = 'build/export/handout.pdf';

type BuildEventName = 'slide.status' | 'diagnostics.updated';
type EventPublisher = (event: BuildEventName, data: unknown) => void;
type BuilderMode = 'real' | 'mock';

interface StoredBuildMetadata {
  inputHash: string;
  builderMode: 'real' | 'mock';
  builtAt: string;
  pageCount: number | null;
  quality?: JobQuality;
  sceneSourceHash?: string;
  lowRenderSourceHash?: string;
  synctexHash?: string;
  warnings?: Diagnostic[];
}

export interface BuildPlanning {
  /** Defaults to concurrent only for projects created on this computer. */
  scheduling?: () => Promise<Scheduling>;
  timings?: BuildTimings;
  machine?: MachineProfile;
  fromPackage?: boolean;
}

interface PlannedSlide {
  slide: SlideMetadata;
  kind: 'text' | 'video';
  buildable: boolean;
  pending: boolean;
  cost: SlideCost | null;
  seconds: number;
  samples: number;
}

interface SlideBuildStatus {
  status: SlideStatus;
  pageCount: number | null;
}

export class BuildService {
  private readonly statusOverrides = new Map<string, 'building' | 'failed'>();
  private readonly failedInputHashes = new Map<string, string | null>();
  private readonly observedStatuses = new Map<string, SlideStatus>();

  constructor(
    private readonly project: ProjectService,
    private readonly store: ProjectStore,
    private readonly queue: JobQueue,
    private readonly diagnostics: DiagnosticStore,
    private readonly scopeId: string,
    private readonly builderMode: BuilderMode,
    private readonly publish: EventPublisher,
    private readonly getRealBuilderTools?: () => Promise<RealBuilderTools>,
    private readonly isTrusted: () => Promise<boolean> = async () =>
      isProjectTrusted(await directoryTrustKey(scopeId)),
    private readonly planning: BuildPlanning = {},
  ) {
    this.diagnostics.replaceProject(builderMode === 'mock'
      ? [createDiagnostic(
        'info',
        'toolchain',
        'Mock builder is active. Generated outputs are placeholders; LaTeX/Manim validation and visual previews are unavailable.',
      )]
      : []);
  }

  async buildSlide(slideId: string, force = false): Promise<Job> {
    await this.requireTrust();
    const slide = await this.project.readSlide(slideId);
    if (slide.type === 'interactive') {
      throw new ProjectError('INVALID_SLIDE', 'Interactive slides run in presentation mode and do not have a deck-engine build.');
    }
    if (isImportedVideoSlide(slide)) {
      throw new ProjectError('INVALID_SLIDE', 'Imported video slides do not need a Manim build.');
    }
    return this.enqueueSlide(slide, force);
  }

  private async requireTrust(): Promise<void> {
    if (this.builderMode !== 'real' || await this.isTrusted()) return;
    throw new ProjectError(
      'PROJECT_UNTRUSTED',
      'Real builds run this project\'s code with your user permissions. If you trust its source, run "kernova-slides trust <project folder or .pos file>" and build again.',
    );
  }

  async buildAll(force = false): Promise<Job> {
    await this.requireTrust();
    const manifest = await this.project.readManifest();
    const slides = await Promise.all(manifest.slides.map((id) => this.project.readSlide(id)));
    return this.queue.enqueue({
      kind: 'build-all',
      slideId: null,
      quality: null,
      compiler: deckCompiler(manifest),
      builderMode: this.builderMode,
      lane: 'exclusive',
      scopeId: this.scopeId,
      run: async (context) => {
        await this.buildDeckSlides(slides, force, context);
        context.setCurrentSlide?.(null);
        if (slides.length === 0) return;
        const deck = await this.assemble(slides, { depthFilter: 'full', videoSlides: 'placeholder' }, manifest);
        await this.store.writeBinaryAtomic(DECK_OUTPUT, deck.bytes);
        context.log('stdout', `Assembled ${deck.pageCount}-page deck from ${slides.length} slide(s).`);
        context.setProgress(1);
      },
    });
  }

  /** Static inspection only: nothing from the project is executed, so no trust is needed. */
  async estimate(): Promise<BuildEstimate> {
    const manifest = await this.project.readManifest();
    const slides = await Promise.all(manifest.slides.map((id) => this.project.readSlide(id)));
    const machine = this.machine();
    const concurrency = concurrencyFor(machine);
    const scheduling = await this.scheduling();
    const planned = await this.planSlides(slides, false);
    const pending = planned.filter((item) => item.pending);
    const suspicious = pending.filter((item) => item.cost!.suspicious).map((item) => item.slide.id);
    const seconds = wallSeconds(pending, concurrency, scheduling);
    const imported = slides.filter(isImportedVideoSlide).length;
    const counts = {
      total: slides.length,
      text: slides.filter((slide) => slide.type === 'text').length,
      video: slides.filter((slide) => slide.type === 'video').length - imported,
      importedVideo: imported,
      interactive: slides.filter((slide) => slide.type === 'interactive').length,
    };
    const toBuild = {
      text: pending.filter((item) => item.kind === 'text').length,
      video: pending.filter((item) => item.kind === 'video').length,
    };
    const warnings = heavyWarnings({
      seconds,
      slides: counts.total,
      videos: toBuild.video,
      slowest: Math.max(0, ...pending.map((item) => item.seconds)),
      suspicious,
    });
    return {
      builderMode: this.builderMode,
      scheduling,
      fromPackage: this.planning.fromPackage ?? false,
      trusted: this.builderMode === 'mock' || await this.isTrusted(),
      slides: counts,
      toBuild,
      upToDate: planned.filter((item) => item.buildable && !item.pending).length,
      estimatedSeconds: Math.ceil(seconds),
      confidence: confidenceFor(pending.map((item) => item.samples), suspicious.length > 0),
      heavy: warnings.length > 0,
      warnings,
      concurrency: scheduling === 'linear' ? { text: 1, video: 1 } : concurrency,
      machine,
    };
  }

  private machine(): MachineProfile {
    return this.planning.machine ?? machineProfile();
  }

  private async scheduling(): Promise<Scheduling> {
    return this.planning.scheduling
      ? this.planning.scheduling()
      : await isLocalProject(this.scopeId) ? 'concurrent' : 'linear';
  }

  private get timings(): BuildTimings {
    return this.planning.timings ??= new BuildTimings();
  }

  private async costOf(slide: SlideMetadata): Promise<SlideCost> {
    const manifest = await this.project.readManifest();
    return slideCost(this.store, slide, {
      mode: this.builderMode,
      engine: deckEngine(manifest),
      compiler: latexCompiler(manifest),
    });
  }

  private async planSlides(slides: SlideMetadata[], force: boolean): Promise<PlannedSlide[]> {
    const price = await this.timings.pricer(this.machine());
    const planned: PlannedSlide[] = [];
    for (const slide of slides) {
      const kind = slide.type === 'video' ? 'video' : 'text';
      const buildable = slide.type !== 'interactive' && !isImportedVideoSlide(slide);
      const pending = buildable && (force || !(
        await this.videoRenderCurrent(slide) ||
        await this.canUseCache(slide, await this.inputHash(slide), 'low')
      ));
      const cost = pending ? await this.costOf(slide) : null;
      planned.push({ slide, kind, buildable, pending, cost, ...(cost ? price(cost) : { seconds: 0, samples: 0 }) });
    }
    return planned;
  }

  /**
   * Compiles a deck's slides. Received decks go one at a time in slide order; projects created
   * on this computer compile several at once, and stop starting slides after the first failure.
   */
  private async buildDeckSlides(
    slides: SlideMetadata[],
    force: boolean,
    context: JobExecutionContext,
  ): Promise<void> {
    const scheduling = await this.scheduling();
    const concurrency = concurrencyFor(this.machine());
    const planned = await this.planSlides(slides, force);
    const total = planned.filter((item) => item.pending).length;
    const unfinished = new Set(planned.filter((item) => item.pending));
    const startedAt = new Map<PlannedSlide, number>();
    const ratios: Record<'text' | 'video', number[]> = { text: [], video: [] };
    const report = () => {
      // Later slides are rescaled by how this run has actually compared with the estimate.
      const remaining = [...unfinished].map((item) => {
        const measured = ratios[item.kind];
        const ratio = measured.length ? measured.reduce((a, b) => a + b, 0) / measured.length : 1;
        const started = startedAt.get(item);
        const elapsed = started === undefined ? 0 : (performance.now() - started) / 1000;
        return { kind: item.kind, seconds: Math.max(0, item.seconds * ratio - elapsed) };
      });
      context.setBuildProgress?.({
        slidesDone: total - unfinished.size,
        slidesTotal: total,
        remainingSeconds: unfinished.size
          ? Math.max(1, Math.ceil(wallSeconds(remaining, concurrency, scheduling)))
          : 0,
      });
    };
    const compile = async (item: PlannedSlide, slideContext: JobExecutionContext) => {
      const { slide } = item;
      if (slide.type === 'interactive') {
        slideContext.log('stdout', `Using ${slide.id}'s fallback image in the PDF deck.`);
      } else if (isImportedVideoSlide(slide)) {
        slideContext.log('stdout', `Using imported video asset for ${slide.id}.`);
      } else if (!force && await this.videoRenderCurrent(slide)) {
        slideContext.log('stdout', `Build cache hit for ${slide.id}.`);
      } else {
        const started = performance.now();
        startedAt.set(item, started);
        if (item.pending) report();
        await this.buildOne(slide, force, slideContext, 'low');
        if (item.pending && item.seconds > 0) {
          ratios[item.kind].push((performance.now() - started) / 1000 / item.seconds);
        }
      }
      if (unfinished.delete(item)) report();
    };

    report();
    const ticker = setInterval(report, 2_000);
    try {
      if (scheduling === 'linear') {
        for (const [index, item] of planned.entries()) {
          if (context.signal.aborted) throw cancellationError();
          context.setCurrentSlide?.(item.slide.id);
          await compile(item, this.progressContext(context, index, slides.length + 1));
        }
        return;
      }

      const stop = new AbortController();
      const signal = AbortSignal.any([context.signal, stop.signal]);
      let finished = 0;
      let failure: { error: unknown; slideId: string } | null = null;
      const slideContext: JobExecutionContext = {
        signal,
        setProgress: () => undefined,
        log: (stream, line) => context.log(stream, line),
      };
      const pool = async (kind: 'text' | 'video') => {
        const queue = planned.filter((item) => item.kind === kind);
        const worker = async () => {
          for (let item = queue.shift(); item && !signal.aborted; item = queue.shift()) {
            context.setCurrentSlide?.(item.slide.id);
            try {
              await compile(item, slideContext);
              context.setProgress(++finished / (slides.length + 1));
            } catch (error) {
              if (!signal.aborted) {
                failure = { error, slideId: item.slide.id };
                stop.abort();
              }
            }
          }
        };
        await Promise.all(Array.from({ length: concurrency[kind] }, worker));
      };
      await Promise.all([pool('text'), pool('video')]);
      if (context.signal.aborted) throw cancellationError();
      if (failure) {
        const { error, slideId } = failure as { error: unknown; slideId: string };
        context.setCurrentSlide?.(slideId);
        throw error;
      }
    } finally {
      clearInterval(ticker);
    }
  }

  async exportPdf(options: ExportOptions): Promise<Job> {
    if (
      !['full', 'core', 'skip-appendix'].includes(options.depthFilter) ||
      !['skip', 'placeholder', 'text'].includes(options.videoSlides) ||
      (options.slideIds !== undefined &&
        (!Array.isArray(options.slideIds) || options.slideIds.some((id) => typeof id !== 'string'))) ||
      (options.slideNumbers !== undefined && typeof options.slideNumbers !== 'boolean') ||
      (options.paper !== undefined && !['slide', 'a4', 'letter'].includes(options.paper)) ||
      (options.orientation !== undefined && !['landscape', 'portrait'].includes(options.orientation))
    ) {
      throw new ProjectError('INVALID_REQUEST', 'Export options are invalid.');
    }
    await this.requireTrust();
    const manifest = await this.project.readManifest();
    const range = options.slideIds === undefined ? null : new Set(options.slideIds);
    if (range && [...range].some((id) => !manifest.slides.includes(id))) {
      throw new ProjectError('INVALID_REQUEST', 'The export range names a slide that is not in this deck.');
    }
    const all = await Promise.all(manifest.slides.map((id) => this.project.readSlide(id)));
    const slides = all.filter((slide) =>
      (!range || range.has(slide.id)) &&
      (options.depthFilter === 'full' ||
        (options.depthFilter === 'core' ? slide.depth === 'core' : slide.depth !== 'appendix')) &&
      (slide.type !== 'video' || options.videoSlides !== 'skip'));
    if (slides.length === 0) {
      throw new ProjectError('EXPORT_EMPTY', 'No slides match the selected export options.');
    }
    return this.queue.enqueue({
      kind: 'export-pdf',
      slideId: null,
      quality: null,
      compiler: deckCompiler(manifest),
      builderMode: this.builderMode,
      lane: 'exclusive',
      scopeId: this.scopeId,
      run: async (context) => {
        for (const [index, slide] of slides.entries()) {
          if (context.signal.aborted) throw cancellationError();
          context.setCurrentSlide?.(slide.id);
          const progress = this.progressContext(context, index, slides.length + 1);
          if (slide.type === 'interactive') {
            progress.log('stdout', `Using ${slide.id}'s fallback image in the PDF export.`);
            continue;
          }
          if (slide.type === 'video' && options.videoSlides === 'text') {
            progress.log('stdout', `Keeping only the title and caption of ${slide.id}.`);
            continue;
          }
          if (isImportedVideoSlide(slide)) {
            progress.log('stdout', `Using imported video asset for ${slide.id} in its PDF placeholder.`);
            continue;
          }
          // Export only needs a current poster; never downgrade a final-quality render.
          if (await this.videoRenderCurrent(slide)) {
            progress.log('stdout', `Using the current ${slide.id} render for its placeholder page.`);
            continue;
          }
          await this.buildOne(slide, false, progress, 'low');
        }
        context.setCurrentSlide?.(null);
        const deck = await this.assemble(slides, options, manifest);
        await this.store.writeBinaryAtomic(EXPORT_OUTPUT, deck.bytes);
        await this.store.writeTextAtomic('build/export/meta.json', JSON.stringify({
          builderMode: this.builderMode,
          exportedAt: new Date().toISOString(),
          pageCount: deck.pageCount,
          options,
          slides: deck.slides,
        }, null, 2));
        context.log('stdout', `Exported ${deck.pageCount}-page PDF handout.`);
        context.setProgress(1);
      },
    });
  }

  async latestExport(): Promise<Uint8Array> {
    if (!(await this.store.exists(EXPORT_OUTPUT))) {
      throw new ProjectError('EXPORT_NOT_FOUND', 'No PDF export has completed for this project yet.');
    }
    return this.store.readBinary(EXPORT_OUTPUT);
  }

  private async assemble(slides: SlideMetadata[], options: ExportOptions, manifest: ProjectManifest) {
    const entries: DeckEntry[] = [];
    const numbering = manifest.settings.slideNumbers;
    const numbers = slideNumbers(manifest.slides, options.slideNumbers === false ? undefined : numbering);
    for (const slide of slides) {
      const common = {
        slideId: slide.id,
        title: slide.title,
        section: manifest.sections?.find((section) => section.slides.includes(slide.id)),
        number: numbers.get(slide.id),
      };
      if (slide.type === 'text') {
        entries.push({ ...common, kind: 'pdf', bytes: await this.store.readBinary(`slides/${slide.id}/build/slide.pdf`) });
      } else if (slide.type === 'interactive') {
        entries.push({
          ...common,
          kind: 'placeholder',
          caption: 'Interactive slide; static fallback shown.',
          poster: await this.store.readBinary(`slides/${slide.id}/${slide.fallback}`),
        });
      } else if (options.videoSlides !== 'skip') {
        const posterPath = isImportedVideoSlide(slide)
          ? slide.poster
          : `slides/${slide.id}/build/poster.png`;
        const omitMedia = options.videoSlides === 'text';
        entries.push({
          ...common,
          kind: 'placeholder',
          caption: slide.caption,
          poster: !omitMedia && await this.store.exists(posterPath) ? await this.store.readBinary(posterPath) : null,
          omitMedia,
        });
      }
    }
    const layout: DeckLayout = {
      numberPosition: numbering?.position,
      paper: options.paper,
      orientation: options.orientation,
    };
    return (await this.slideBuilder(false)).buildDeck(entries, manifest.title, layout);
  }

  /** The only place that picks an engine/builder; everything else uses the SlideBuilder interface. */
  private async slideBuilder(requireTools = true): Promise<SlideBuilder> {
    const manifest = await this.project.readManifest();
    const engine = getEngine(deckEngine(manifest));
    if (this.builderMode === 'mock' || !requireTools) {
      return createSlideBuilder({ engine, mode: this.builderMode, store: this.store });
    }
    if (!this.getRealBuilderTools) {
      throw new ProjectError('BUILDER_NOT_IMPLEMENTED', 'Real builders are not configured for this backend.');
    }
    return createSlideBuilder({
      engine,
      mode: 'real',
      store: this.store,
      tools: await this.getRealBuilderTools(),
      latexCompiler: latexCompiler(manifest),
      hidePageNumbers: hidesThemeNumbers(manifest),
    });
  }

  async renderVideo(slideId: string, quality: JobQuality): Promise<Job> {
    await this.requireTrust();
    const slide = await this.project.readSlide(slideId);
    if (slide.type !== 'video' || isImportedVideoSlide(slide)) {
      throw new ProjectError('INVALID_SLIDE', 'Only video slides can be rendered.');
    }
    if (quality === 'high') await this.requireVerifiedVideo(slide.id);
    return this.queue.enqueue({
      kind: 'render-video',
      slideId,
      quality,
      compiler: 'manim',
      builderMode: this.builderMode,
      lane: 'manim',
      scopeId: this.scopeId,
      run: async (context) => {
        const currentSlide = await this.project.readSlide(slide.id);
        if (quality === 'high') await this.requireVerifiedVideo(slide.id);
        if (currentSlide.type !== 'video' || isImportedVideoSlide(currentSlide)) {
          throw new ProjectError('INVALID_SLIDE', 'Only video slides can be rendered.');
        }
        await this.buildOne(currentSlide, false, context, quality);
      },
    });
  }

  async projectSnapshot(): Promise<ProjectSnapshot> {
    const snapshot = await this.project.open();
    const slides = await Promise.all(snapshot.slides.map(async (summary) => {
      const current = await this.buildStatus(summary.id);
      const previous = this.observedStatuses.get(summary.id);
      if (previous !== undefined && previous !== current.status) {
        this.publish('slide.status', { slideId: summary.id, status: current.status });
      }
      this.observedStatuses.set(summary.id, current.status);
      return { ...summary, ...current };
    }));
    return { manifest: snapshot.manifest, slides };
  }

  async refreshStatuses(): Promise<void> {
    await this.projectSnapshot();
  }

  removeSlide(slideId: string): void {
    this.statusOverrides.delete(slideId);
    this.failedInputHashes.delete(slideId);
    this.observedStatuses.delete(slideId);
    this.diagnostics.clearSlide(slideId);
  }

  diagnosticsFor(slideId?: string) {
    return this.diagnostics.list(slideId);
  }

  async previewArtifact(slideId: string): Promise<{
    slide: SlideMetadata;
    inputHash: string;
    builtAt: string;
    quality: JobQuality;
    output?: Uint8Array;
    videoPath?: string;
  }> {
    if (this.builderMode === 'mock') {
      throw new ProjectError(
        'PREVIEW_UNAVAILABLE',
        'Visual previews are unavailable in mock mode because its outputs are placeholders.',
      );
    }

    const slide = await this.project.readSlide(slideId);
    const status = await this.buildStatus(slideId);
    if (status.status === 'building') {
      throw new ProjectError('BUILD_IN_PROGRESS', 'The slide is still building; retry the preview when the job finishes.');
    }
    if (status.status === 'failed') {
      throw new ProjectError('OUTPUT_FAILED', 'The latest build failed; inspect get_diagnostics and job logs before previewing.');
    }

    const metadata = await this.readMetadata(slideId);
    if (!metadata) {
      throw new ProjectError('OUTPUT_MISSING', 'No successful build output exists for this slide.');
    }
    const currentHash = await this.inputHash(slide);
    if (!(await this.matchesSource(slide, metadata, currentHash)) || metadata.builderMode !== 'real') {
      throw new ProjectError('OUTPUT_STALE', 'The latest build output does not match the current slide source.');
    }

    const quality = slide.type === 'video' ? metadata.quality ?? 'low' : 'low';
    const outputPath = slide.type === 'text'
      ? `slides/${slideId}/build/slide.pdf`
      : `slides/${slideId}/build/scene.${quality}.mp4`;
    if (!(await this.store.exists(outputPath))) {
      throw new ProjectError('OUTPUT_MISSING', `The built ${slide.type} output is missing.`);
    }
    const maximumBytes = slide.type === 'text' ? 32 * 1024 * 1024 : 64 * 1024 * 1024;
    if (await this.store.fileSize(outputPath) > maximumBytes) {
      throw new ProjectError('PREVIEW_LIMIT', `The built ${slide.type} output exceeds the preview size limit.`);
    }
    if (slide.type === 'text') {
      const output = await this.store.readBinary(outputPath);
      if (output.byteLength > maximumBytes) {
        throw new ProjectError('PREVIEW_LIMIT', 'The built PDF exceeds the preview size limit.');
      }
      return {
        slide,
        inputHash: metadata.inputHash,
        builtAt: metadata.builtAt,
        quality,
        output,
      };
    }
    return {
      slide,
      inputHash: metadata.inputHash,
      builtAt: metadata.builtAt,
      quality,
      videoPath: await this.store.resolveExistingFilePath(outputPath),
    };
  }

  /** Maps a point on a built slide page (PDF points from top-left) to a source line. */
  async sourceLocation(slideId: string, query: SourceQuery): Promise<SourceLocation> {
    const slide = await this.project.readSlide(slideId);
    const unavailable = (reason: string) => new ProjectError('SOURCE_MAP_UNAVAILABLE', reason);
    if (slide.type !== 'text') throw unavailable('Click-to-source works on text slides only.');
    if (this.builderMode === 'mock') {
      throw unavailable('Click-to-source is unavailable for mock builds. Use real builds to enable it.');
    }
    const engine = getEngine(deckEngine(await this.project.readManifest()));
    if (!engine.sourceMapFilename) {
      throw unavailable(`${engine.label} does not provide source positions, so click-to-source is unavailable.`);
    }
    // Rejects mock, stale, failed, building and missing output.
    const { output } = await this.previewArtifact(slideId);
    const path = `slides/${slideId}/build/slide.synctex.gz`;
    const expected = (await this.readMetadata(slideId))?.synctexHash;
    const syncTex = expected && await this.store.exists(path) ? await this.store.readBinary(path) : null;
    if (!syncTex || createHash('sha256').update(syncTex).digest('hex') !== expected) {
      throw unavailable('This build has no source map. Force a rebuild to enable click-to-source.');
    }
    return locateSource({
      store: this.store,
      slideDirectory: `slides/${slideId}`,
      sourceFilename: slide.source,
      syncTex,
      pdf: output!,
      query,
    });
  }

  private async enqueueSlide(slide: SlideMetadata, force: boolean): Promise<Job> {
    const video = slide.type === 'video';
    const compiler = video ? 'manim' : deckCompiler(await this.project.readManifest());
    return this.queue.enqueue({
      kind: 'build-slide',
      slideId: slide.id,
      quality: video ? 'low' : null,
      compiler,
      builderMode: this.builderMode,
      lane: video ? 'manim' : 'latex',
      scopeId: this.scopeId,
      run: (context) => this.buildOne(slide, force, context, 'low'),
    });
  }

  private async buildOne(
    slide: SlideMetadata,
    force: boolean,
    context: JobExecutionContext,
    quality: JobQuality,
  ): Promise<void> {
    if (isImportedVideoSlide(slide)) {
      throw new ProjectError('INVALID_SLIDE', 'Imported video slides do not need a Manim build.');
    }
    const slideId = slide.id;
    // Read before clearing: a cache hit has no new compiler output to parse.
    const cachedWarnings = (await this.readMetadata(slideId))?.warnings ?? [];
    this.setStatus(slideId, 'building');
    this.failedInputHashes.delete(slideId);
    this.diagnostics.replaceSlide(slideId, []);
    this.publish('diagnostics.updated', {
      slideId,
      diagnostics: this.diagnostics.list(slideId),
    });

    let inputHash: string | null = null;
    const buildLog: string[] = [];
    const loggedContext: JobExecutionContext = {
      signal: context.signal,
      setProgress: (progress) => context.setProgress(progress),
      log: (stream, line) => {
        buildLog.push(line);
        if (buildLog.length > 1_000) buildLog.splice(0, buildLog.length - 1_000);
        context.log(stream, line);
      },
    };
    try {
      const sceneSourceHash = slide.type === 'video'
        ? await videoSceneSourceHash(slide, this.store)
        : undefined;
      inputHash = await this.inputHash(slide);
      if (!force && await this.canUseCache(slide, inputHash, quality)) {
        loggedContext.log('stdout', `Build cache hit for ${slideId}.`);
        if (cachedWarnings.length) {
          this.diagnostics.replaceSlide(slideId, cachedWarnings);
          this.publish('diagnostics.updated', { slideId, diagnostics: this.diagnostics.list(slideId) });
        }
        this.statusOverrides.delete(slideId);
        context.setProgress(1);
        this.observedStatuses.set(slideId, 'ready');
        this.publish('slide.status', { slideId, status: 'ready' });
        return;
      }

      const builder = await this.slideBuilder();
      loggedContext.log(
        'stdout',
        builder.mode === 'mock'
          ? `Starting labelled mock build for ${slideId}.`
          : `Running trusted local ${slide.type === 'text' ? builder.engine.label : 'Python/Manim'} project source.`,
      );
      const startedAt = performance.now();
      const result = await builder.buildSlide(slide, quality, inputHash, loggedContext);
      // Final-quality renders are far slower and would skew preview estimates.
      if (quality === 'low') {
        const seconds = (performance.now() - startedAt) / 1000;
        await this.costOf(slide).then((cost) => this.timings.record(cost, seconds)).catch(() => undefined);
      }
      const metadata: StoredBuildMetadata = result.metadata;
      let warnings: Diagnostic[] = [];
      if (builder.mode === 'real' && slide.type === 'text') {
        const parsed = await builder.diagnose(buildLog.join('\n'), slide);
        warnings = parsed.filter((diagnostic) => diagnostic.severity === 'warning');
        if (warnings.length) {
          this.diagnostics.replaceSlide(slideId, warnings);
          this.publish('diagnostics.updated', {
            slideId,
            diagnostics: this.diagnostics.list(slideId),
          });
        }
      }
      const previousMetadata = slide.type === 'video' && quality === 'high'
        ? await this.readMetadata(slide.id)
        : null;
      const completeMetadata: StoredBuildMetadata = {
        ...metadata,
        ...(warnings.length ? { warnings } : {}),
        ...(sceneSourceHash ? {
          sceneSourceHash,
          ...(quality === 'low'
            ? { lowRenderSourceHash: sceneSourceHash }
            : previousMetadata?.lowRenderSourceHash
              ? { lowRenderSourceHash: previousMetadata.lowRenderSourceHash }
              : {}),
        } : {}),
      };
      await this.store.writeTextAtomic(
        `slides/${slideId}/build/meta.json`,
        JSON.stringify(completeMetadata, null, 2),
      );
      this.statusOverrides.delete(slideId);
      this.failedInputHashes.delete(slideId);
      const currentInputHash = await this.inputHash(slide);
      const status = currentInputHash === inputHash ? 'ready' : 'stale';
      this.observedStatuses.set(slideId, status);
      this.publish('slide.status', { slideId, status });
    } catch (error) {
      if (context.signal.aborted) {
        this.statusOverrides.delete(slideId);
        // Clients only leave "building" on a slide.status event.
        const current = await this.buildStatus(slideId).catch(() => null);
        if (current) {
          this.observedStatuses.set(slideId, current.status);
          this.publish('slide.status', { slideId, status: current.status });
        }
      } else {
        const message = error instanceof Error ? error.message : 'Build failed.';
        const builder = await this.slideBuilder().catch(() => null);
        const diagnostics = this.builderMode === 'real' && builder
          ? await builder.diagnose(`${buildLog.join('\n')}\n${message}`, slide)
          : [];
        if (diagnostics.length === 0) {
          const source = slide.type === 'video' ? 'manim' : builder?.engine.diagnosticSource ?? 'latex';
          diagnostics.push(createDiagnostic('error', source, message.slice(0, 500), { slideId }));
        }
        this.diagnostics.replaceSlide(slideId, diagnostics);
        this.failedInputHashes.set(slideId, inputHash);
        this.setStatus(slideId, 'failed');
        this.publish('diagnostics.updated', {
          slideId,
          diagnostics: this.diagnostics.list(slideId),
        });
      }
      throw error;
    }
  }

  private async buildStatus(slideId: string): Promise<SlideBuildStatus> {
    const override = this.statusOverrides.get(slideId);
    if (override === 'building') return { status: 'building', pageCount: await this.cachedPageCount(slideId) };

    const metadata = await this.readMetadata(slideId);
    if (override === 'failed') {
      const failedHash = this.failedInputHashes.get(slideId);
      if (failedHash === null) return { status: 'failed', pageCount: metadata?.pageCount ?? null };
      const currentHash = await this.inputHash(await this.project.readSlide(slideId));
      if (currentHash === failedHash) {
        return { status: 'failed', pageCount: metadata?.pageCount ?? null };
      }
      this.statusOverrides.delete(slideId);
      this.failedInputHashes.delete(slideId);
    }
    const slide = await this.project.readSlide(slideId);
    if (isImportedVideoSlide(slide)) {
      const available = await this.store.exists(slide.media) &&
        await this.store.exists(slide.poster);
      return { status: available ? 'ready' : 'failed', pageCount: null };
    }
    if (!metadata) return { status: 'never-built', pageCount: null };
    const currentHash = await this.inputHash(slide);
    const outputsReady = await this.hasBuiltOutputs(slide, metadata.quality ?? 'low');
    return {
      status: await this.matchesSource(slide, metadata, currentHash) &&
        metadata.builderMode === this.builderMode &&
        outputsReady
        ? 'ready'
        : 'stale',
      pageCount: metadata.pageCount,
    };
  }

  private async cachedPageCount(slideId: string): Promise<number | null> {
    return (await this.readMetadata(slideId))?.pageCount ?? null;
  }

  private async readMetadata(slideId: string): Promise<StoredBuildMetadata | null> {
    const path = `slides/${slideId}/build/meta.json`;
    if (!(await this.store.exists(path))) return null;
    // This is a disposable cache: a damaged entry means "not built", so a rebuild can replace it.
    const text = await this.store.readText(path);
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return null;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (
      typeof record.inputHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(record.inputHash) ||
      (record.builderMode !== 'real' && record.builderMode !== 'mock') ||
      typeof record.builtAt !== 'string' ||
      (record.pageCount !== null &&
        (!Number.isInteger(record.pageCount) || (record.pageCount as number) < 0)) ||
      (record.quality !== undefined && record.quality !== 'low' && record.quality !== 'high')
      || (record.sceneSourceHash !== undefined &&
        (typeof record.sceneSourceHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.sceneSourceHash)))
      || (record.lowRenderSourceHash !== undefined &&
        (typeof record.lowRenderSourceHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.lowRenderSourceHash)))
    ) {
      return null;
    }
    return record as unknown as StoredBuildMetadata;
  }

  /** True when a video slide has a current render (at any quality) and poster. */
  private async videoRenderCurrent(slide: SlideMetadata): Promise<boolean> {
    if (slide.type !== 'video') return false;
    if (isImportedVideoSlide(slide)) {
      return await this.store.exists(slide.media) && await this.store.exists(slide.poster);
    }
    const metadata = await this.readMetadata(slide.id);
    if (!metadata?.quality || metadata.builderMode !== this.builderMode) return false;
    if (!(await this.matchesSource(slide, metadata, await this.inputHash(slide)))) return false;
    return await this.store.exists(`slides/${slide.id}/build/scene.${metadata.quality}.mp4`) &&
      await this.store.exists(`slides/${slide.id}/build/poster.png`);
  }

  private async canUseCache(
    slide: SlideMetadata,
    inputHash: string,
    quality: JobQuality,
  ): Promise<boolean> {
    const metadata = await this.readMetadata(slide.id);
    if (
      !metadata ||
      !(await this.matchesSource(slide, metadata, inputHash)) ||
      metadata.builderMode !== this.builderMode ||
      (slide.type === 'video' && metadata.quality !== quality)
    ) return false;
    const outputs = slide.type === 'text'
      ? [`slides/${slide.id}/build/slide.pdf`]
      : [
        `slides/${slide.id}/build/scene.${quality}.mp4`,
        `slides/${slide.id}/build/poster.png`,
      ];
    for (const output of outputs) {
      if (!(await this.store.exists(output))) return false;
    }
    return true;
  }

  private async hasBuiltOutputs(slide: SlideMetadata, quality: JobQuality): Promise<boolean> {
    if (slide.type === 'text') {
      return this.store.exists(`slides/${slide.id}/build/slide.pdf`);
    }
    return (
      await this.store.exists(`slides/${slide.id}/build/scene.${quality}.mp4`) &&
      await this.store.exists(`slides/${slide.id}/build/poster.png`)
    );
  }

  /**
   * Compares a stored build with the current source. Builds recorded before speaker notes
   * were left out of the hash are upgraded here, so a later notes edit does not stale them.
   */
  private async matchesSource(
    slide: SlideMetadata,
    metadata: StoredBuildMetadata,
    currentHash: string,
  ): Promise<boolean> {
    if (metadata.inputHash === currentHash) return true;
    if (metadata.inputHash !== await this.inputHash(slide, true)) return false;
    const latest = await this.readMetadata(slide.id);
    if (latest?.inputHash === metadata.inputHash) {
      await this.store.writeTextAtomic(
        `slides/${slide.id}/build/meta.json`,
        JSON.stringify({ ...latest, inputHash: currentHash }, null, 2),
      ).catch(() => undefined); // A read-only project must still report its status.
    }
    metadata.inputHash = currentHash;
    return true;
  }

  /** `withNotes` reproduces the hash of older builds, which covered the whole slide.json. */
  private async inputHash(slide: SlideMetadata, withNotes = false): Promise<string> {
    const files: Record<string, string> = {};
    const slideDirectory = `slides/${slide.id}`;
    for (const relativePath of await this.store.listFiles(slideDirectory)) {
      if (relativePath === 'build' || relativePath.startsWith('build/')) continue;
      const path = `${slideDirectory}/${relativePath}`;
      const bytes = Buffer.from(await this.store.readBinary(path));
      if (relativePath === 'slide.json' && !withNotes) {
        // Parsed with sorted keys, because saving notes rewrites the file in its own layout.
        const relevant = Object.entries(parseSlideMetadata(bytes.toString('utf8'), slide.id))
          .filter(([key]) => key !== 'notes' && key !== 'autoplay' && key !== 'volume')
          .sort(([left], [right]) => (left < right ? -1 : 1));
        files[path] = Buffer.from(JSON.stringify(Object.fromEntries(relevant)), 'utf8').toString('base64');
        continue;
      }
      if (
        relativePath === 'slide.json' &&
        slide.type === 'video'
      ) {
        const metadata = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
        if ('autoplay' in metadata || 'volume' in metadata) {
          delete metadata.autoplay;
          delete metadata.volume;
          files[path] = Buffer.from(JSON.stringify(metadata, null, 2), 'utf8').toString('base64');
          continue;
        }
      }
      files[path] = bytes.toString('base64');
    }
    if (slide.type === 'text') {
      const directories = ['template'];
      if (await this.store.exists('assets')) directories.push('assets');
      for (const directory of directories) {
        for (const relativePath of await this.store.listFiles(directory)) {
          const path = `${directory}/${relativePath}`;
          files[path] = Buffer.from(await this.store.readBinary(path)).toString('base64');
        }
      }
      // pdflatex is left out so hashes of existing builds stay valid.
      const manifest = await this.project.readManifest();
      const compiler = latexCompiler(manifest);
      if (compiler !== 'pdflatex') files['slideforge.latex-compiler'] = compiler;
      if (hidesThemeNumbers(manifest)) files['slideforge.hide-page-numbers'] = 'on';
    }
    return hashInputs(files);
  }

  private async requireVerifiedVideo(slideId: string): Promise<void> {
    const slide = await this.project.readSlide(slideId);
    if (slide.type !== 'video' || isImportedVideoSlide(slide)) {
      throw new ProjectError('INVALID_SLIDE', 'Only video slides can be rendered.');
    }
    const currentHash = await videoSceneSourceHash(slide, this.store);
    const metadata = await this.readMetadata(slide.id);
    if (
      !slide.verified ||
      slide.verifiedSourceHash !== currentHash ||
      metadata?.lowRenderSourceHash !== currentHash ||
      !(await this.store.exists(`slides/${slide.id}/build/scene.low.mp4`))
    ) {
      throw new ProjectError(
        'not_verified',
        'The current video source has not been verified. Render low quality and verify it first.',
      );
    }
  }

  private progressContext(
    context: JobExecutionContext,
    step: number,
    total: number,
  ): JobExecutionContext {
    return {
      signal: context.signal,
      setProgress: (progress) => context.setProgress((step + progress) / total),
      log: (stream, line) => context.log(stream, line),
    };
  }

  private setStatus(slideId: string, status: 'building' | 'failed'): void {
    this.statusOverrides.set(slideId, status);
    this.observedStatuses.set(slideId, status);
    this.publish('slide.status', { slideId, status });
  }
}

function hidesThemeNumbers(manifest: ProjectManifest): boolean {
  return deckEngine(manifest) === 'beamer' && manifest.settings.slideNumbers?.enabled === true;
}

function deckCompiler(manifest: ProjectManifest): JobCompiler {
  return deckEngine(manifest) === 'typst' ? 'typst' : latexCompiler(manifest);
}

function cancellationError(): Error {
  const error = new Error('Build was cancelled.');
  error.name = 'AbortError';
  return error;
}
