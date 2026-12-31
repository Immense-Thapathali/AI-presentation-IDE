import { ProjectError } from './errors.js';
import { parseManifest, parseSlideMetadata } from './manifest.js';
import { isImportedVideoSlide } from './model.js';
import { validateSlideId } from './path-safety.js';
import type { ProjectService } from './project-service.js';
import type { ProjectStore } from './project-store.js';

const METADATA_PATH = /^(?:slideforge\.json|slides\/[^/]+\/slide\.json)$/;

/** Rejects a source write that would leave the project unloadable, before anything is written. */
export async function validateSourceWrite(
  project: ProjectService,
  store: ProjectStore,
  path: string,
  content: string,
): Promise<void> {
  // A case-insensitive file system would write the real metadata file without validation.
  if (METADATA_PATH.test(path.toLowerCase()) && !METADATA_PATH.test(path)) {
    throw new ProjectError('INVALID_PATH', 'Project metadata filenames must be lowercase.');
  }
  if (path === 'slideforge.json') {
    for (const id of parseManifest(content).slides) await project.readSlide(id);
    return;
  }
  const [, slideId, file] = /^slides\/([^/]+)\/(.+)$/.exec(path) ?? [];
  if (!slideId) return;
  validateSlideId(slideId);
  if (file !== 'slide.json') return;
  const slide = parseSlideMetadata(content, slideId);
  const sources = slide.type === 'text'
    ? [slide.source, slide.override].filter((source) => source !== null)
    : slide.type === 'interactive'
      ? [slide.script, slide.fallback]
      : isImportedVideoSlide(slide) ? [slide.media, slide.poster] : [slide.scene];
  for (const source of sources) {
    const sourcePath = isImportedVideoSlide(slide) ? source : `slides/${slideId}/${source}`;
    if (!(await store.exists(sourcePath))) {
      throw new ProjectError('INVALID_SLIDE', `Slide ${slideId} source file is missing: ${source}`);
    }
  }
}
