import { asStorageError, ProjectError } from './errors.js';
import type { ProjectManifest, ProjectSnapshot, SlideMetadata, SlideSummary } from './model.js';
import { parseManifest, parseSlideMetadata, defaultManifest } from './manifest.js';
import { isSlideNumberSettings } from './slide-numbers.js';
import { normalizeProjectPath, validateSlideId } from './path-safety.js';
import type { ProjectStore } from './project-store.js';
import { withProjectLock } from './project-lock.js';
import { videoSceneSourceHash } from './video-verification.js';
import { getEngine } from '../engines/index.js';
import type { DeckEngine, LatexCompiler } from './model.js';
import { isImportedVideoSlide } from './model.js';

const manifestPath = 'slideforge.json';


export class ProjectService {
  constructor(private readonly store: ProjectStore) {}

  async open(): Promise<ProjectSnapshot> {
    const manifest = await this.readManifest();
    const slides: SlideSummary[] = [];

    for (const id of manifest.slides) {
      const metadata = await this.readSlide(id);
      slides.push({
        id: metadata.id,
        type: metadata.type,
        title: metadata.title,
        depth: metadata.depth,
        status: 'never-built',
        pageCount: null,
        verified: metadata.type === 'video' && !isImportedVideoSlide(metadata)
          ? metadata.verified
          : null,
        ...(metadata.type === 'video'
          ? { videoSource: isImportedVideoSlide(metadata) ? 'imported' as const : 'manim' as const }
          : {}),
      });
    }
    return { manifest, slides };
  }

  async readManifest(): Promise<ProjectManifest> {
    try {
      if (!(await this.store.exists(manifestPath))) {
        throw new ProjectError('PROJECT_NOT_FOUND', 'slideforge.json was not found in the project root.');
      }
      return parseManifest(await this.store.readText(normalizeProjectPath(manifestPath)));
    } catch (error) {
      if (error instanceof ProjectError) throw error;
      throw asStorageError('Could not read the project manifest.', error);
    }
  }

  async readSlide(id: string): Promise<SlideMetadata> {
    const safeId = validateSlideId(id);
    try {
      const metadata = parseSlideMetadata(
        await this.store.readText(`slides/${safeId}/slide.json`),
        safeId,
      );
      const filenames = metadata.type === 'text'
        ? [metadata.source, metadata.override].filter((name) => name !== null)
        : metadata.type === 'interactive'
          ? [metadata.script, metadata.fallback]
          : isImportedVideoSlide(metadata)
            ? [metadata.media, metadata.poster]
            : [metadata.scene];
      for (const filename of filenames) {
        const path = isImportedVideoSlide(metadata) ? filename : `slides/${safeId}/${filename}`;
        if (!(await this.store.exists(path))) {
          throw new ProjectError('INVALID_SLIDE', `Slide ${safeId} source file is missing: ${filename}`);
        }
      }
      if (metadata.type === 'interactive') {
        const path = `slides/${safeId}/${metadata.fallback}`;
        if (await this.store.fileSize(path) > 16 * 1024 * 1024) {
          throw new ProjectError('INVALID_SLIDE', `Interactive slide ${safeId} fallback exceeds 16 MiB.`);
        }
        const signature = (await this.store.readBinary(path)).slice(0, 8);
        if (!Buffer.from(signature).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
          throw new ProjectError('INVALID_SLIDE', `Interactive slide ${safeId} fallback is not a PNG image.`);
        }
      }
      if (metadata.type === 'video' && !isImportedVideoSlide(metadata) && metadata.verified) {
        if (metadata.verifiedSourceHash === null) {
          return { ...metadata, verified: false };
        }
        const sourceHash = await videoSceneSourceHash(metadata, this.store);
        return {
          ...metadata,
          verified: metadata.verifiedSourceHash === sourceHash,
        };
      }
      return metadata;
    } catch (error) {
      if (error instanceof ProjectError) throw error;
      throw new ProjectError('SLIDE_NOT_FOUND', `Slide ${safeId} could not be read.`, { cause: error });
    }
  }

  async create(
    title: string,
    author = '',
    engineId: DeckEngine = 'beamer',
    latexCompiler?: LatexCompiler,
  ): Promise<ProjectSnapshot> {
    const manifest = defaultManifest(title, author, engineId, latexCompiler);
    const templateFiles = Object.entries(getEngine(engineId).templateFiles);
    try {
      if (
        await this.store.exists(manifestPath) ||
        await this.store.exists('template') ||
        await this.store.exists('slides')
      ) {
        throw new ProjectError('INVALID_PROJECT', 'The selected directory already contains project data.');
      }
      try {
        for (const [path, contents] of templateFiles) await this.store.writeTextAtomic(path, contents);
        await this.store.writeTextAtomic(manifestPath, JSON.stringify(manifest, null, 2));
      } catch (writeError) {
        try {
          for (const [path, contents] of templateFiles) {
            if (!(await this.store.exists(path))) continue;
            if (await this.store.readText(path) !== contents) {
              throw new Error('Template changed during project creation rollback.');
            }
            await this.store.removeFile(path);
          }
          if (await this.store.exists('template')) {
            await this.store.removeEmptyDirectory('template');
          }
        } catch (cleanupError) {
          throw new AggregateError(
            [writeError, cleanupError],
            'Project creation failed and its template cleanup was incomplete.',
          );
        }
        throw writeError;
      }
      return { manifest, slides: [] };
    } catch (error) {
      if (error instanceof ProjectError) throw error;
      throw asStorageError('Could not create the project.', error);
    }
  }

  async saveManifest(manifest: ProjectManifest): Promise<void> {
    try {
      const validated = parseManifest(JSON.stringify(manifest));
      await this.store.writeTextAtomic(manifestPath, JSON.stringify(validated, null, 2));
    } catch (error) {
      if (error instanceof ProjectError) throw error;
      throw asStorageError('Could not save slideforge.json.', error);
    }
  }

  async updatePresentationSettings(
    patch: { videoAutoplay?: unknown; slideNumbers?: unknown },
  ): Promise<ProjectSnapshot> {
    return withProjectLock(this.store, () => this.writePresentationSettings(patch));
  }

  private async writePresentationSettings(
    patch: { videoAutoplay?: unknown; slideNumbers?: unknown },
  ): Promise<ProjectSnapshot> {
    const manifest = await this.readManifest();
    const { videoAutoplay, slideNumbers } = patch ?? {};
    if (
      !patch ||
      Object.keys(patch).some((key) => key !== 'videoAutoplay' && key !== 'slideNumbers') ||
      (videoAutoplay === undefined && slideNumbers === undefined) ||
      (videoAutoplay !== undefined && typeof videoAutoplay !== 'boolean')
    ) {
      throw new ProjectError(
        'INVALID_PROJECT',
        'Presentation videoAutoplay must be a boolean.',
      );
    }
    if (slideNumbers !== undefined && !isSlideNumberSettings(slideNumbers)) {
      throw new ProjectError('INVALID_PROJECT', 'Slide number settings are invalid.');
    }
    await this.saveManifest({
      ...manifest,
      settings: {
        ...manifest.settings,
        ...(videoAutoplay === undefined ? {} : { videoAutoplay }),
        ...(slideNumbers === undefined ? {} : { slideNumbers }),
      },
    });
    return this.open();
  }
}
