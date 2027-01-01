import { parseBuildDiagnostics } from '../core/build-diagnostics.js';
import { assembleDeck } from '../core/deck-assembler.js';
import { isImportedVideoSlide, type LatexCompiler } from '../core/model.js';
import type { ProjectStore } from '../core/project-store.js';
import type { SlideBuilder, SlideEngine } from '../engines/types.js';
import { MockBuilder } from './mock-builder.js';
import { RealBuilder, type RealBuilderTools } from './real-builder.js';

/**
 * Builds the one builder object BuildService talks to. Text slides are compiled
 * by the deck's engine; video slides (Manim) and figures (Python/TikZ) are
 * engine-independent, and decks are assembled from per-slide PDFs.
 */
export function createSlideBuilder(options: {
  engine: SlideEngine;
  mode: 'real' | 'mock';
  store: ProjectStore;
  tools?: RealBuilderTools;
  latexCompiler?: LatexCompiler;
  /** The deck draws its own slide numbers, so the engine theme must not. */
  hidePageNumbers?: boolean;
}): SlideBuilder {
  const { engine, mode, store, latexCompiler, hidePageNumbers } = options;
  const outputsFor = (slideId: string, kind: 'text' | 'video', quality: string) =>
    kind === 'text'
      ? [`slides/${slideId}/build/slide.pdf`]
      : [`slides/${slideId}/build/scene.${quality}.mp4`, `slides/${slideId}/build/poster.png`];
  return {
    engine,
    mode,
    async buildSlide(slide, quality, inputHash, context) {
      if (slide.type === 'interactive') {
        throw new Error('Interactive slides run in the presentation sandbox, not the deck engine.');
      }
      if (isImportedVideoSlide(slide)) {
        throw new Error('Imported video slides do not use a slide builder.');
      }
      let metadata;
      if (mode === 'mock') {
        const mock = new MockBuilder(store);
        metadata = slide.type === 'text'
          ? await mock.buildText(slide, inputHash, context, engine)
          : await mock.buildVideo(slide, quality, inputHash, context);
      } else {
        if (!options.tools) throw new Error('Real builder tools were not provided.');
        const real = new RealBuilder(store, options.tools);
        metadata = slide.type === 'text'
          ? await real.buildText(slide, inputHash, context, engine, latexCompiler, hidePageNumbers)
          : await real.buildVideo(slide, quality, inputHash, context);
      }
      return { metadata, outputs: outputsFor(slide.id, slide.type, quality), diagnostics: [] };
    },
    buildDeck: (entries, title, layout) => assembleDeck(entries, title, layout),
    diagnose: (log, slide) => parseBuildDiagnostics(log, slide, store, engine.diagnosticSource),
  };
}
