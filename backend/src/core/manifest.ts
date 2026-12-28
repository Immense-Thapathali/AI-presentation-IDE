import { ProjectError } from './errors.js';
import { canonicalSlideOrder, LATEX_COMPILERS } from './model.js';
import type {
  DeckEngine,
  DeckSection,
  LatexCompiler,
  ProjectManifest,
  SlideDepth,
  SlideMetadata,
} from './model.js';
import {
  normalizeProjectPath,
  validateSlideFilename,
  validateSlideId,
} from './path-safety.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function parseJsonObject(contents: string, label: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch (cause) {
    throw new ProjectError('INVALID_PROJECT', `${label} is not valid JSON.`, { cause });
  }
  if (!isRecord(value)) {
    throw new ProjectError('INVALID_PROJECT', `${label} must contain a JSON object.`);
  }
  return value;
}

function isLatexCompiler(value: unknown): value is LatexCompiler {
  return (LATEX_COMPILERS as readonly unknown[]).includes(value);
}

function checkLatexCompiler(value: unknown, engine: unknown): asserts value is LatexCompiler | undefined {
  if (value === undefined) return;
  if (!isLatexCompiler(value)) {
    throw new ProjectError('INVALID_PROJECT', 'LaTeX compiler must be "pdflatex", "xelatex" or "lualatex".');
  }
  if (engine === 'typst') {
    throw new ProjectError('INVALID_PROJECT', 'A LaTeX compiler can only be chosen for Beamer decks.');
  }
}

export function parseManifest(contents: string): ProjectManifest {
  const value = parseJsonObject(contents, 'slideforge.json');
  if (
    !hasOnlyKeys(value, ['version', 'title', 'author', 'engine', 'latexCompiler', 'slides', 'sections', 'settings']) ||
    value.version !== 1 ||
    typeof value.title !== 'string' ||
    value.title.trim().length === 0 ||
    typeof value.author !== 'string' ||
    !Array.isArray(value.slides) ||
    !isRecord(value.settings)
  ) {
    throw new ProjectError('INVALID_PROJECT', 'slideforge.json does not match version 1.');
  }
  if (value.engine !== undefined && value.engine !== 'beamer' && value.engine !== 'typst') {
    throw new ProjectError('INVALID_PROJECT', 'slideforge.json engine must be "beamer" or "typst".');
  }
  const compiler = value.latexCompiler;
  checkLatexCompiler(compiler, value.engine);

  const ids = value.slides.map((entry) => {
    if (typeof entry !== 'string') {
      throw new ProjectError('INVALID_PROJECT', 'Project slide ids must be strings.');
    }
    try {
      return validateSlideId(entry);
    } catch (cause) {
      throw new ProjectError('INVALID_PROJECT', `Invalid project slide id: ${entry}`, { cause });
    }
  });
  if (new Set(ids).size !== ids.length) {
    throw new ProjectError('INVALID_PROJECT', 'Project slide ids must be unique.');
  }
  const sections = parseSections(value.sections, ids);
  if (
    sections.length &&
    canonicalSlideOrder(ids, sections).some((id, index) => ids[index] !== id)
  ) {
    throw new ProjectError(
      'INVALID_PROJECT',
      'Project slides must list unsectioned slides first and then each section in order.',
    );
  }

  const settings = value.settings;
  if (
    !hasOnlyKeys(settings, ['aspectRatio', 'previewVideoQuality', 'finalVideoQuality', 'videoAutoplay']) ||
    settings.aspectRatio !== '16:9' ||
    settings.previewVideoQuality !== 'low' ||
    settings.finalVideoQuality !== 'high' ||
    (settings.videoAutoplay !== undefined && typeof settings.videoAutoplay !== 'boolean')
  ) {
    throw new ProjectError('INVALID_PROJECT', 'Project settings do not match version 1.');
  }

  return {
    version: 1,
    title: value.title,
    author: value.author,
    ...(value.engine === undefined ? {} : { engine: value.engine }),
    ...(compiler === undefined ? {} : { latexCompiler: compiler }),
    slides: ids,
    ...(value.sections === undefined ? {} : { sections }),
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
      ...(settings.videoAutoplay === undefined
        ? {}
        : { videoAutoplay: settings.videoAutoplay }),
    },
  };
}

function parseSections(value: unknown, slideIds: string[]): DeckSection[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ProjectError('INVALID_PROJECT', 'Project sections must be an array.');
  }
  const seenIds = new Set<string>();
  const seenSlides = new Set<string>();
  return value.map((entry) => {
    if (
      !isRecord(entry) ||
      !hasOnlyKeys(entry, ['id', 'title', 'collapsed', 'slides']) ||
      typeof entry.id !== 'string' ||
      !/^section-[0-9]{3,}$/.test(entry.id) ||
      entry.id.length > 64 ||
      seenIds.has(entry.id) ||
      typeof entry.title !== 'string' ||
      !entry.title.trim() ||
      entry.title.length > 120 ||
      typeof entry.collapsed !== 'boolean' ||
      !Array.isArray(entry.slides)
    ) {
      throw new ProjectError('INVALID_PROJECT', 'Project section metadata is invalid.');
    }
    seenIds.add(entry.id);
    const slides = entry.slides.map((id) => {
      if (
        typeof id !== 'string' ||
        !slideIds.includes(id) ||
        seenSlides.has(id)
      ) {
        throw new ProjectError(
          'INVALID_PROJECT',
          'Section slides must exist and appear in exactly one section.',
        );
      }
      seenSlides.add(id);
      return validateSlideId(id);
    });
    return {
      id: entry.id,
      title: entry.title,
      collapsed: entry.collapsed,
      slides,
    };
  });
}

export function parseSlideMetadata(contents: string, expectedId: string): SlideMetadata {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch (cause) {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} metadata is not valid JSON.`, { cause });
  }
  if (!isRecord(value)) {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} metadata must be an object.`);
  }
  const commonKeys = [
    'id',
    'type',
    'title',
    'notes',
    'depth',
    'durationSec',
    'video',
  ];
  const allowedKeys = value.type === 'text'
    ? [...commonKeys, 'source', 'override']
    : [
      ...commonKeys,
      'scene',
      'sceneClass',
      'caption',
      'verified',
      'verifiedSourceHash',
      'media',
      'poster',
      'autoplay',
      'volume',
    ];
  if (!hasOnlyKeys(value, allowedKeys)) {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} contains unsupported fields.`);
  }

  const id = typeof value.id === 'string' ? validateSlideId(value.id) : '';
  if (
    id !== expectedId ||
    typeof value.title !== 'string' ||
    value.title.trim().length === 0 ||
    typeof value.notes !== 'string' ||
    (value.durationSec !== null &&
      (typeof value.durationSec !== 'number' ||
        !Number.isFinite(value.durationSec) ||
        value.durationSec <= 0)) ||
    value.video !== null
  ) {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} metadata is invalid.`);
  }

  if (value.depth !== 'core' && value.depth !== 'deep-dive' && value.depth !== 'appendix') {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} has an invalid depth.`);
  }
  const depth: SlideDepth = value.depth;
  const base = {
    id,
    title: value.title,
    notes: value.notes,
    depth,
    durationSec: value.durationSec,
    video: value.video,
  };
  if (
    value.type === 'video' &&
    (
      value.autoplay !== undefined &&
      value.autoplay !== null &&
      typeof value.autoplay !== 'boolean'
      ||
      value.volume !== undefined &&
      (
        typeof value.volume !== 'number' ||
        !Number.isFinite(value.volume) ||
        value.volume < 0 ||
        value.volume > 1
      )
    )
  ) {
    throw new ProjectError('INVALID_SLIDE', `Slide ${expectedId} playback settings are invalid.`);
  }
  const playback: { autoplay?: boolean | null; volume?: number } = {};
  if (value.type === 'video') {
    if (value.autoplay === null || typeof value.autoplay === 'boolean') {
      playback.autoplay = value.autoplay;
    }
    if (typeof value.volume === 'number') playback.volume = value.volume;
  }
  if (value.type === 'text') {
    if (
      typeof value.source !== 'string' ||
      typeof value.override !== 'string' && value.override !== null
    ) {
      throw new ProjectError('INVALID_SLIDE', `Text slide ${id} needs source and override fields.`);
    }
    return {
      ...base,
      type: 'text',
      source: validateSlideFilename(value.source),
      override: value.override === null ? null : validateSlideFilename(value.override),
    };
  }

  if (
    value.type === 'video' &&
    typeof value.media === 'string' &&
    typeof value.poster === 'string' &&
    typeof value.caption === 'string' &&
    !('scene' in value) &&
    !('sceneClass' in value) &&
    !('verified' in value) &&
    !('verifiedSourceHash' in value) &&
    /^assets\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:mp4|webm)$/.test(value.media) &&
    /^assets\/[A-Za-z0-9][A-Za-z0-9._-]*\.png$/.test(value.poster)
  ) {
    return {
      ...base,
      type: 'video',
      media: validateAssetFile(value.media),
      poster: validateAssetFile(value.poster),
      caption: value.caption,
      ...playback,
    };
  }

  if (
    value.type === 'video' &&
    !('media' in value) &&
    !('poster' in value) &&
    typeof value.scene === 'string' &&
    typeof value.sceneClass === 'string' &&
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.sceneClass) &&
    typeof value.caption === 'string' &&
    typeof value.verified === 'boolean' &&
    (value.verifiedSourceHash === undefined ||
      value.verifiedSourceHash === null ||
      typeof value.verifiedSourceHash === 'string' && /^[a-f0-9]{64}$/.test(value.verifiedSourceHash))
  ) {
    return {
      ...base,
      type: 'video',
      scene: validateSlideFilename(value.scene),
      sceneClass: value.sceneClass,
      caption: value.caption,
      verified: value.verified,
      verifiedSourceHash: value.verifiedSourceHash ?? null,
      ...playback,
    };
  }

  function validateAssetFile(path: string) {
    const normalized = normalizeProjectPath(path);
    if (normalized !== path || !path.startsWith('assets/')) {
      throw new ProjectError('INVALID_SLIDE', 'Imported video paths must point to a project asset.');
    }
    return normalized;
  }

  throw new ProjectError('INVALID_SLIDE', `Slide ${id} has an unsupported type or fields.`);
}

export function defaultManifest(
  title: string,
  author = '',
  engine: DeckEngine = 'beamer',
  latexCompiler?: LatexCompiler,
): ProjectManifest {
  if (typeof title !== 'string' || typeof author !== 'string') {
    throw new ProjectError('INVALID_PROJECT', 'Project title and author must be text.');
  }
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    throw new ProjectError('INVALID_PROJECT', 'Project title must not be empty.');
  }
  if (engine !== 'beamer' && engine !== 'typst') {
    throw new ProjectError('ENGINE_UNSUPPORTED', 'Deck engine must be "beamer" or "typst".');
  }
  checkLatexCompiler(latexCompiler, engine);
  return {
    version: 1,
    title: cleanTitle,
    author,
    engine,
    ...(engine === 'beamer' ? { latexCompiler: latexCompiler ?? 'pdflatex' } : {}),
    slides: [],
    settings: {
      aspectRatio: '16:9',
      previewVideoQuality: 'low',
      finalVideoQuality: 'high',
      videoAutoplay: false,
    },
  };
}
