import { ProjectError } from '../core/errors.js';
import type { DeckEngine } from '../core/model.js';
import { beamerEngine } from './beamer.js';
import { typstEngine } from './typst.js';
import type { SlideEngine } from './types.js';

const engines: Record<DeckEngine, SlideEngine> = { beamer: beamerEngine, typst: typstEngine };

export function getEngine(id: DeckEngine): SlideEngine {
  const engine = engines[id];
  if (!engine) throw new ProjectError('ENGINE_UNSUPPORTED', `Unsupported slide engine: ${String(id)}`);
  return engine;
}

export { beamerEngine, typstEngine };
export type { SlideEngine, SlideBuilder, SlideBuildResult, EngineTools } from './types.js';
