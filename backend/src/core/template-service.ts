import type { TextSlide } from './model.js';
import { beamerEngine } from '../engines/beamer.js';

/** Kept for callers that predate engines; Beamer wrappers now live in src/engines/beamer.ts. */
export class TemplateService {
  createTextWrapper(slide: TextSlide): string {
    return beamerEngine.createWrapper(slide).contents;
  }
}
