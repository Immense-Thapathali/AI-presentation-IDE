import { getEngine } from '../engines/index.js';
import { isSlideLayout, layoutSource } from '../engines/layouts.js';
import type { SlideEngine } from '../engines/types.js';
import { deckEngine, isImportedVideoSlide } from './model.js';
import { canonicalSlideOrder } from './model.js';
import { ProjectError } from './errors.js';
import type {
  ProjectManifest,
  SlideDepth,
  SlideMetadata,
  DeckSection,
  SectionMembership,
  SlidePatch,
  SlideSummary,
  SlideType,
  TextSlide,
  VideoSlide,
} from './model.js';
import { parseSlideMetadata } from './manifest.js';
import { normalizeProjectPath, validateSlideFilename, validateSlideId } from './path-safety.js';
import type { ProjectStore } from './project-store.js';
import { withProjectLock } from './project-lock.js';
import { ProjectService } from './project-service.js';
import { videoBuildMetadata, videoSceneSourceHash } from './video-verification.js';
import { INTERACTIVE_FALLBACK_PNG } from './interactive-fallback.js';

const DEPTHS = new Set<SlideDepth>(['core', 'deep-dive', 'appendix']);

function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
    .replace(/-$/g, '');
  return slug || 'slide';
}

function makeId(manifest: ProjectManifest, title: string, reserved: Iterable<string>): string {
  // Ids of deleted slides stay reserved so that undoing the delete cannot collide.
  const taken = [...manifest.slides, ...reserved];
  const prefix = taken.reduce((max, id) => {
    const value = Number(id.match(/^([0-9]+)-/)?.[1]);
    return Number.isInteger(value) ? Math.max(max, value) : max;
  }, 0) + 1;
  const base = `${String(prefix).padStart(3, '0')}-${slugify(title)}`;
  if (!taken.includes(base)) return base;
  let suffix = 2;
  while (taken.includes(`${base}-${suffix}`)) suffix++;
  return `${base}-${suffix}`;
}

interface DeletedSlide {
  files: Array<{ path: string; bytes: Uint8Array }>;
  manifest: ProjectManifest;
}

const MAX_RESTORABLE_SLIDES = 50;
const MAX_RESTORABLE_BYTES = 32 * 1024 * 1024;

/** Puts a deleted slide back after its closest former predecessor that is still there. */
function reinsert(current: ProjectManifest, before: ProjectManifest, id: string): ProjectManifest {
  const sections = current.sections?.map((section) => ({ ...section, slides: [...section.slides] }));
  const formerSection = before.sections?.find((section) => section.slides.includes(id));
  const target = sections?.find((section) => section.id === formerSection?.id);
  const place = (list: string[], former: readonly string[]) => {
    const previous = former
      .slice(0, former.indexOf(id))
      .reverse()
      .find((entry) => list.includes(entry));
    list.splice(previous ? list.indexOf(previous) + 1 : 0, 0, id);
  };
  const slides = [...current.slides];
  if (target && formerSection) {
    place(target.slides, formerSection.slides);
    slides.push(id);
  } else {
    place(slides, before.slides);
  }
  return {
    ...current,
    slides: sections?.length ? canonicalSlideOrder(slides, sections) : slides,
    ...(sections === undefined ? {} : { sections }),
  };
}

function createMetadata(
  id: string,
  title: string,
  type: SlideType,
  engine: SlideEngine,
  imported?: { mediaPath: string; posterPath: string },
  parameters: unknown = {},
): unknown {
  const common = {
    id,
    title,
    notes: '',
    depth: 'core' as const,
    durationSec: null,
    video: null,
  };
  if (type === 'text') {
    return { ...common, type, source: engine.sourceFilename, override: null };
  }
  if (type === 'interactive') {
    return {
      ...common,
      type,
      script: 'slide.js',
      fallback: 'fallback.png',
      parameters,
    };
  }
  if (imported) {
    return {
      ...common,
      type,
      media: imported.mediaPath,
      poster: imported.posterPath,
      caption: '',
    };
  }
  return {
    ...common,
    type,
    scene: 'scene.py',
    sceneClass: 'Scene',
    caption: '',
    verified: false,
    verifiedSourceHash: null,
  };
}

function summary(slide: SlideMetadata): SlideSummary {
  return {
    id: slide.id,
    type: slide.type,
    title: slide.title,
    depth: slide.depth,
    status: 'never-built',
    pageCount: null,
    verified: slide.type === 'video' && 'verified' in slide ? slide.verified : null,
    ...(slide.type === 'video'
      ? { videoSource: 'media' in slide ? 'imported' as const : 'manim' as const }
      : {}),
  };
}

function serialize(slide: unknown): string {
  return JSON.stringify(slide, null, 2);
}

function cleanSectionTitle(title: unknown): string {
  if (typeof title !== 'string') {
    throw new ProjectError('INVALID_SECTION', 'Section title must be text.');
  }
  const clean = title.trim();
  if (!clean || clean.length > 120) {
    throw new ProjectError(
      'INVALID_SECTION',
      'Section title must contain 1 to 120 characters.',
    );
  }
  return clean;
}

function nextSectionId(sections: readonly DeckSection[]): string {
  const highest = sections.reduce((max, section) => {
    const value = Number(section.id.match(/^section-([0-9]+)$/)?.[1]);
    return Number.isInteger(value) ? Math.max(max, value) : max;
  }, 0);
  return `section-${String(highest + 1).padStart(3, '0')}`;
}

export class SlideService {
  constructor(
    private readonly project: ProjectService,
    private readonly store: ProjectStore,
  ) {}

  /** Source files of recently deleted slides, kept in memory for undo. */
  private readonly deleted = new Map<string, DeletedSlide>();

  // Each mutator reads and rewrites project metadata, so concurrent calls take turns.
  private exclusive<A extends unknown[], R>(action: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
    return (...args) => withProjectLock(this.store, () => action.apply(this, args));
  }

  readonly create = this.exclusive(this.createUnlocked);
  readonly duplicate = this.exclusive(this.duplicateUnlocked);
  readonly patch = this.exclusive(this.patchUnlocked);
  readonly markVideoVerified = this.exclusive(this.markVideoVerifiedUnlocked);
  readonly delete = this.exclusive(this.deleteUnlocked);
  readonly restore = this.exclusive(this.restoreUnlocked);
  readonly reorder = this.exclusive(this.reorderUnlocked);
  readonly createSection = this.exclusive(this.createSectionUnlocked);
  readonly updateSection = this.exclusive(this.updateSectionUnlocked);
  readonly deleteSection = this.exclusive(this.deleteSectionUnlocked);
  readonly reorderSections = this.exclusive(this.reorderSectionsUnlocked);

  private async createUnlocked(
    type: SlideType,
    title: string,
    afterId?: string,
    layout?: unknown,
    imported?: { mediaPath: string; posterPath: string },
    sectionId?: string,
    parameters?: unknown,
  ): Promise<SlideSummary> {
    if (type !== 'text' && type !== 'video' && type !== 'interactive') {
      throw new ProjectError('INVALID_SLIDE', 'Slide type must be text, video, or interactive.');
    }
    if (typeof title !== 'string') {
      throw new ProjectError('INVALID_SLIDE', 'Slide title must be text.');
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) throw new ProjectError('INVALID_SLIDE', 'Slide title must not be empty.');
    if (layout !== undefined && (type !== 'text' || !isSlideLayout(layout))) {
      throw new ProjectError('INVALID_SLIDE', 'Choose a supported layout for a text slide.');
    }
    if (type !== 'interactive' && parameters !== undefined) {
      throw new ProjectError('INVALID_SLIDE', 'Parameter declarations are only valid for interactive slides.');
    }
    if (imported) {
      if (type !== 'video') {
        throw new ProjectError('INVALID_SLIDE', 'Imported media is only valid for a video slide.');
      }
      const { mediaPath, posterPath } = imported;
      if (
        normalizeProjectPath(mediaPath) !== mediaPath ||
        !/^assets\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:mp4|webm)$/.test(mediaPath) ||
        normalizeProjectPath(posterPath) !== posterPath ||
        !/^assets\/[A-Za-z0-9][A-Za-z0-9._-]*\.png$/.test(posterPath) ||
        !(await this.store.exists(mediaPath)) ||
        !(await this.store.exists(posterPath))
      ) {
        throw new ProjectError('INVALID_SLIDE', 'Imported video and poster must be existing project assets.');
      }
    }
    const manifest = await this.project.readManifest();
    const id = makeId(manifest, cleanTitle, this.deleted.keys());
    const engine = getEngine(deckEngine(manifest));
    if (type === 'interactive' && imported) {
      throw new ProjectError('INVALID_SLIDE', 'Imported video assets cannot be attached to an interactive slide.');
    }
    const metadata = parseSlideMetadata(
      serialize(createMetadata(id, cleanTitle, type, engine, imported, parameters)),
      id,
    );
    const directory = `slides/${id}`;
    if (await this.store.exists(directory)) {
      throw new ProjectError('SLIDE_ALREADY_EXISTS', `Slide directory already exists: ${id}`);
    }
    const sections = manifest.sections?.map((section) => ({
      ...section,
      slides: [...section.slides],
    })) ?? [];
    const membership = sectionId
      ? sections.find((section) => section.id === sectionId)
      : afterId
        ? sections.find((section) => section.slides.includes(validateSlideId(afterId)))
        : undefined;
    if (sectionId && !membership) {
      throw new ProjectError(
        'SECTION_NOT_FOUND',
        `Section ${sectionId} does not exist.`,
      );
    }
    const slides = [...manifest.slides];
    if (membership) {
      const index = afterId ? membership.slides.indexOf(afterId) : membership.slides.length - 1;
      if (afterId && index < 0) {
        throw new ProjectError(
          'INVALID_SECTION',
          `Slide ${afterId} does not belong to section ${membership.id}.`,
        );
      }
      membership.slides.splice(index + 1, 0, id);
    } else if (afterId) {
      const index = slides.indexOf(validateSlideId(afterId));
      if (index < 0) {
        throw new ProjectError('SLIDE_NOT_FOUND', `Slide ${afterId} does not exist.`);
      }
      slides.splice(index + 1, 0, id);
    } else {
      const sectioned = new Set(sections.flatMap((section) => section.slides));
      const unsectionedCount = slides.filter((slideId) => !sectioned.has(slideId)).length;
      slides.splice(unsectionedCount, 0, id);
    }
    const nextManifest: ProjectManifest = {
      ...manifest,
      slides: canonicalSlideOrder(slides, sections),
      ...(manifest.sections === undefined ? {} : { sections }),
    };

    try {
      await this.store.writeTextAtomic(`${directory}/slide.json`, serialize(metadata));
      if (metadata.type === 'interactive') {
        await this.store.writeTextAtomic(`${directory}/${metadata.script}`, '');
        await this.store.writeBinaryAtomic(
          `${directory}/${metadata.fallback}`,
          INTERACTIVE_FALLBACK_PNG,
          { createOnly: true },
        );
      } else if (type !== 'video' || !imported) {
        await this.store.writeTextAtomic(
          `${directory}/${type === 'text' ? engine.sourceFilename : 'scene.py'}`,
          isSlideLayout(layout)
            ? layoutSource(engine.id, layout, cleanTitle)
            : type === 'text' ? engine.starterSlide(cleanTitle) : '',
        );
      }
      await this.project.saveManifest(nextManifest);
      return summary(metadata);
    } catch (error) {
      throw new ProjectError(
        'STORAGE_ERROR',
        `Slide creation failed; inspect any incomplete files at ${directory} before retrying.`,
        { cause: error },
      );
    }
  }

  private async duplicateUnlocked(id: string): Promise<SlideSummary> {
    const source = await this.project.readSlide(id);
    const manifest = await this.project.readManifest();
    const newId = makeId(manifest, `${source.title} copy`, this.deleted.keys());
    const directory = `slides/${newId}`;
    const metadata: SlideMetadata = source.type === 'video' && !isImportedVideoSlide(source)
      ? { ...source, id: newId, title: `${source.title} (copy)`, verified: false }
      : { ...source, id: newId, title: `${source.title} (copy)` };
    const sourceDirectory = `slides/${source.id}`;

    if (await this.store.exists(directory)) {
      throw new ProjectError('SLIDE_ALREADY_EXISTS', `Slide directory already exists: ${newId}`);
    }

    try {
      await this.store.writeTextAtomic(`${directory}/slide.json`, serialize(metadata));
      const files = await this.store.listFiles(sourceDirectory);
      for (const relativePath of files) {
        if (relativePath === 'slide.json' || relativePath.startsWith('build/')) continue;
        const safePath = normalizeProjectPath(relativePath);
        const fullSourcePath = `${sourceDirectory}/${safePath}`;
        await this.store.writeBinaryAtomic(
          `${directory}/${safePath}`,
          await this.store.readBinary(fullSourcePath),
        );
      }
      const slides = [...manifest.slides];
      slides.splice(slides.indexOf(source.id) + 1, 0, newId);
      const sections = manifest.sections?.map((section) => ({
        ...section,
        slides: section.slides.includes(source.id)
          ? [
              ...section.slides.slice(0, section.slides.indexOf(source.id) + 1),
              newId,
              ...section.slides.slice(section.slides.indexOf(source.id) + 1),
            ]
          : [...section.slides],
      }));
      await this.project.saveManifest({
        ...manifest,
        slides: sections ? canonicalSlideOrder(slides, sections) : slides,
        ...(sections === undefined ? {} : { sections }),
      });
      return summary(metadata);
    } catch (error) {
      throw new ProjectError(
        'STORAGE_ERROR',
        `Slide duplication failed; inspect any incomplete files at ${directory} before retrying.`,
        { cause: error },
      );
    }
  }

  private async patchUnlocked(id: string, patch: SlidePatch): Promise<SlideSummary> {
    const validated = await this.preparePatch(id, patch);
    await this.store.writeTextAtomic(`slides/${validated.id}/slide.json`, serialize(validated));
    return summary(validated);
  }

  /** Validates a patch and returns the resulting metadata without writing it. */
  async preparePatch(id: string, patch: SlidePatch): Promise<SlideMetadata> {
    const slide = await this.project.readSlide(id);
    const allowedKeys = slide.type === 'text'
      ? ['title', 'notes', 'depth']
      : slide.type === 'interactive'
        ? ['title', 'notes', 'depth', 'parameters']
      : isImportedVideoSlide(slide)
        ? ['title', 'notes', 'depth', 'caption', 'autoplay', 'volume']
        : ['title', 'notes', 'depth', 'caption', 'sceneClass', 'autoplay', 'volume'];
    if (
      typeof patch !== 'object' ||
      patch === null ||
      Array.isArray(patch) ||
      Object.keys(patch).some((key) => !allowedKeys.includes(key))
    ) {
      throw new ProjectError('INVALID_SLIDE', `Patch contains fields not allowed for ${slide.type} slides.`);
    }
    const sourceChanged = slide.type === 'video' &&
      !isImportedVideoSlide(slide) &&
      (typeof (patch as { scene?: unknown }).scene === 'string' ||
        typeof (patch as { sceneClass?: unknown }).sceneClass === 'string');
    const next: SlideMetadata = sourceChanged
      ? { ...slide, ...patch, verified: false, verifiedSourceHash: null }
      : { ...slide, ...patch };
    if (typeof patch.title === 'string') {
      next.title = patch.title.trim();
      if (!next.title) throw new ProjectError('INVALID_SLIDE', 'Slide title must not be empty.');
    }
    if (patch.depth !== undefined && !DEPTHS.has(patch.depth)) {
      throw new ProjectError('INVALID_SLIDE', 'Slide depth is invalid.');
    }
    return parseSlideMetadata(serialize(next), slide.id);
  }

  private async markVideoVerifiedUnlocked(id: string, verified: boolean): Promise<SlideSummary> {
    const next = await this.prepareVerification(id, verified);
    await this.store.writeTextAtomic(`slides/${next.id}/slide.json`, serialize(next));
    return summary(next);
  }

  /** Checks that verification is allowed and returns the metadata without writing it. */
  async prepareVerification(id: string, verified: boolean): Promise<VideoSlide> {
    const slide = await this.project.readSlide(id);
    if (slide.type !== 'video' || isImportedVideoSlide(slide)) {
      throw new ProjectError('INVALID_SLIDE', 'Verification is only allowed for video slides.');
    }
    if (typeof verified !== 'boolean') {
      throw new ProjectError('INVALID_SLIDE', 'verified must be a boolean.');
    }
    const sourceHash = await videoSceneSourceHash(slide, this.store);
    if (verified) {
      const metadata = await videoBuildMetadata(slide.id, this.store);
      if (!(await this.store.exists(`slides/${slide.id}/build/scene.low.mp4`))) {
        throw new ProjectError(
          'NOT_RENDERED',
          'A low-quality render must exist before the video can be verified.',
          { details: { slideId: slide.id, quality: 'low' } },
        );
      }
      if (metadata?.lowRenderSourceHash !== sourceHash) {
        throw new ProjectError(
          'stale_render',
          'The low-quality render was built from different video source. Render low again before verifying.',
          { details: { slideId: slide.id, quality: 'low' } },
        );
      }
    }
    return {
      ...slide,
      verified,
      verifiedSourceHash: verified ? sourceHash : null,
    };
  }

  /** Call while holding the project lock, as part of the source write that needs it. */
  async resetVerificationLocked(id: string): Promise<void> {
    const slide = await this.project.readSlide(id);
    if (slide.type === 'video' && !isImportedVideoSlide(slide) &&
      slide.verifiedSourceHash !== null &&
      slide.verifiedSourceHash !== await videoSceneSourceHash(slide, this.store)) {
      await this.store.writeTextAtomic(
        `slides/${slide.id}/slide.json`,
        serialize({ ...slide, verified: false, verifiedSourceHash: null }),
      );
    }
  }

  private async deleteUnlocked(id: string): Promise<void> {
    const safeId = validateSlideId(id);
    const manifest = await this.project.readManifest();
    if (!manifest.slides.includes(safeId)) {
      throw new ProjectError('SLIDE_NOT_FOUND', `Slide ${safeId} does not exist.`);
    }
    const sections = manifest.sections?.map((section) => ({
      ...section,
      slides: section.slides.filter((entry) => entry !== safeId),
    }));
    const slides = manifest.slides.filter((entry) => entry !== safeId);
    const next: ProjectManifest = manifest.sections === undefined
      ? { ...manifest, slides }
      : {
        ...manifest,
        slides: sections?.length ? canonicalSlideOrder(slides, sections) : slides,
        sections: sections ?? [],
      };
    const snapshot = await this.snapshot(safeId);
    await this.project.saveManifest(next);
    try {
      await this.store.removeDirectory(`slides/${safeId}`);
    } catch (deleteError) {
      try {
        await this.project.saveManifest(manifest);
      } catch (rollbackError) {
        throw new AggregateError(
          [deleteError, rollbackError],
          `Slide ${safeId} deletion failed and its manifest rollback was incomplete.`,
        );
      }
      throw deleteError;
    }
    this.deleted.delete(safeId);
    if (snapshot) this.deleted.set(safeId, { files: snapshot, manifest });
    if (this.deleted.size > MAX_RESTORABLE_SLIDES) {
      this.deleted.delete(this.deleted.keys().next().value!);
    }
  }

  /** Source files of a slide without build output, or null when too large to keep. */
  private async snapshot(id: string): Promise<DeletedSlide['files'] | null> {
    const files: DeletedSlide['files'] = [];
    let total = 0;
    for (const relativePath of await this.store.listFiles(`slides/${id}`)) {
      if (relativePath.startsWith('build/')) continue;
      const path = `slides/${id}/${normalizeProjectPath(relativePath)}`;
      total += await this.store.fileSize(path);
      if (total > MAX_RESTORABLE_BYTES) return null;
      files.push({ path, bytes: await this.store.readBinary(path) });
    }
    return files;
  }

  private async restoreUnlocked(id: string): Promise<SlideSummary> {
    const safeId = validateSlideId(id);
    const entry = this.deleted.get(safeId);
    if (!entry) {
      throw new ProjectError('SLIDE_NOT_FOUND', `Deleted slide ${safeId} can no longer be restored.`);
    }
    const manifest = await this.project.readManifest();
    if (manifest.slides.includes(safeId) || (await this.store.exists(`slides/${safeId}`))) {
      throw new ProjectError('SLIDE_ALREADY_EXISTS', `Slide directory already exists: ${safeId}`);
    }
    for (const file of entry.files) {
      await this.store.writeBinaryAtomic(file.path, file.bytes, { createOnly: true });
    }
    await this.project.saveManifest(reinsert(manifest, entry.manifest, safeId));
    this.deleted.delete(safeId);
    return summary(await this.project.readSlide(safeId));
  }

  private async reorderUnlocked(
    ids: string[],
    sectionMembership?: SectionMembership[],
  ): Promise<string[]> {
    const manifest = await this.prepareReorder(ids, sectionMembership);
    await this.project.saveManifest(manifest);
    return [...manifest.slides];
  }

  /** Validates a new order and returns the resulting manifest without writing it. */
  async prepareReorder(
    ids: string[],
    sectionMembership?: SectionMembership[],
  ): Promise<ProjectManifest> {
    const manifest = await this.project.readManifest();
    if (sectionMembership?.length === 0 && !manifest.sections?.length) {
      sectionMembership = undefined;
    }
    if (
      !Array.isArray(ids) ||
      ids.length !== manifest.slides.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !manifest.slides.includes(validateSlideId(id)))
    ) {
      throw new ProjectError('INVALID_ORDER', 'Slide order must contain each existing slide exactly once.');
    }
    const existing = manifest.sections;
    if (!existing?.length && sectionMembership?.length) {
      throw new ProjectError('INVALID_SECTION', 'The project has no matching sections.');
    }
    if (sectionMembership !== undefined) {
      if (
        !existing ||
        sectionMembership.length !== existing.length ||
        new Set(sectionMembership.map((section) => section.id)).size !== existing.length ||
        sectionMembership.some(
          (section) =>
            !existing.some((candidate) => candidate.id === section.id) ||
            !Array.isArray(section.slides) ||
            section.slides.some((id) => !manifest.slides.includes(validateSlideId(id))),
        )
      ) {
        throw new ProjectError(
          'INVALID_SECTION',
          'Section membership must include every existing section and only existing slides.',
        );
      }
    }
    const sections = existing?.map((section) => {
      const update = sectionMembership?.find((candidate) => candidate.id === section.id);
      const members = update?.slides ?? section.slides;
      const ordered = ids.filter((id) => members.includes(id));
      return { ...section, slides: ordered };
    });
    const assigned = new Set(sections?.flatMap((section) => section.slides) ?? []);
    if ((sections?.reduce((count, section) => count + section.slides.length, 0) ?? 0) !== assigned.size) {
      throw new ProjectError(
        'INVALID_SECTION',
        'A slide can belong to only one section.',
      );
    }
    const slides = sections?.length ? canonicalSlideOrder(ids, sections) : [...ids];
    if (sectionMembership !== undefined && slides.some((id, index) => ids[index] !== id)) {
      throw new ProjectError(
        'INVALID_ORDER',
        'Slide order must list unsectioned slides first and then each section in order.',
      );
    }
    return {
      ...manifest,
      slides,
      ...(sections === undefined ? {} : { sections }),
    };
  }

  private async createSectionUnlocked(title: unknown): Promise<DeckSection> {
    const manifest = await this.project.readManifest();
    const sections = manifest.sections ?? [];
    const section = {
      id: nextSectionId(sections),
      title: cleanSectionTitle(title),
      collapsed: false,
      slides: [],
    };
    await this.project.saveManifest({ ...manifest, sections: [...sections, section] });
    return { ...section, slides: [] };
  }

  private async updateSectionUnlocked(
    id: string,
    patch: { title?: unknown; collapsed?: unknown },
  ): Promise<DeckSection> {
    const manifest = await this.project.readManifest();
    const sections = manifest.sections ?? [];
    const index = sections.findIndex((section) => section.id === id);
    if (index < 0) {
      throw new ProjectError('SECTION_NOT_FOUND', `Section ${id} does not exist.`);
    }
    if (
      !patch ||
      Object.keys(patch).some((key) => key !== 'title' && key !== 'collapsed') ||
      (patch.title === undefined && patch.collapsed === undefined) ||
      (patch.collapsed !== undefined && typeof patch.collapsed !== 'boolean')
    ) {
      throw new ProjectError('INVALID_SECTION', 'Section update is invalid.');
    }
    const next = {
      ...sections[index]!,
      ...(patch.title === undefined ? {} : { title: cleanSectionTitle(patch.title) }),
      ...(patch.collapsed === undefined ? {} : { collapsed: patch.collapsed }),
    };
    sections[index] = next;
    await this.project.saveManifest({ ...manifest, sections });
    return { ...next, slides: [...next.slides] };
  }

  private async deleteSectionUnlocked(id: string): Promise<void> {
    const manifest = await this.project.readManifest();
    const section = manifest.sections?.find((candidate) => candidate.id === id);
    if (!section) {
      throw new ProjectError('SECTION_NOT_FOUND', `Section ${id} does not exist.`);
    }
    if (section.slides.length) {
      throw new ProjectError(
        'SECTION_NOT_EMPTY',
        'Move every slide out of a section before deleting it.',
      );
    }
    const sections = manifest.sections!.filter((candidate) => candidate.id !== id);
    await this.project.saveManifest({ ...manifest, sections });
  }

  private async reorderSectionsUnlocked(ids: string[]): Promise<string[]> {
    const manifest = await this.project.readManifest();
    const sections = manifest.sections ?? [];
    if (
      !Array.isArray(ids) ||
      ids.length !== sections.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !sections.some((section) => section.id === id))
    ) {
      throw new ProjectError(
        'INVALID_SECTION',
        'Section order must contain each existing section exactly once.',
      );
    }
    const next = ids.map((id) => sections.find((section) => section.id === id)!);
    await this.project.saveManifest({
      ...manifest,
      sections: next,
      slides: canonicalSlideOrder(manifest.slides, next),
    });
    return [...ids];
  }
}
