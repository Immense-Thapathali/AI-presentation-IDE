import { basename, extname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
} from 'fastify';
import { NodeProjectStore } from '../core/node-project-store.mjs';
import { ProjectError } from '../core/errors.js';
import { BuildService, type ExportOptions } from '../core/build-service.js';
import { requireRealBuilderTools, type RealBuilderTools } from '../builders/real-builder.js';
import {
  directoryTrustKey,
  isNewOrEmptyDirectory,
  isProjectTrusted,
  packageTrustKey,
  trustProject,
} from '../core/project-trust.js';
import { recordLocalProject } from '../core/build-scheduling.js';
import { DiagnosticStore } from '../core/diagnostic-store.js';
import { JobQueue } from '../core/job-queue.js';
import { isSearchExcludedPath } from '../core/project-search-text.js';
import { withProjectLock } from '../core/project-lock.js';
import { validateSourceWrite } from '../core/source-write.js';
import type { ProjectStore } from '../core/project-store.js';
import { ProjectService } from '../core/project-service.js';
import { SlideService } from '../core/slide-service.js';
import { isImportedVideoSlide, LATEX_COMPILERS } from '../core/model.js';
import type { DeckEngine, JobQuality, LatexCompiler, SlidePatch, SlideType } from '../core/model.js';
import type { SectionMembership } from '../core/model.js';
import { normalizeProjectPath, validateSlideId } from '../core/path-safety.js';
import {
  importAsset,
  isBinaryAssetPath,
  MAX_ASSET_UPLOAD_BYTES,
} from '../core/asset-import.js';
import { searchFilesSchema, searchProjectFiles } from '../core/project-search.js';
import { EventHub, type EventName } from './event-hub.js';
import { HttpError, recordBody, requestError } from './http-error.js';
import { aiProviderFromEnv } from '../ai/index.js';
import type { AiProvider } from '../ai/provider.js';
import { registerAiRoutes } from '../ai/routes.js';
import { DocumentSessions, isPosPath, type DocumentState } from '../documents/session.js';
import { PosError } from '../documents/pos.js';
import {
  detectToolchain,
  selectBuilderMode,
  type BuilderModeSelection,
  type ToolchainStatus,
} from './toolchain.js';

interface ProjectContext {
  rootPath: string;
  document: DocumentState;
  store: ProjectStore;
  project: ProjectService;
  slides: SlideService;
  builds: BuildService;
}

export interface ServerOptions {
  /** Overrides the provider chosen from the environment. */
  aiProvider?: AiProvider;
  projectPath?: string;
  builderMode?: string;
  detectTools?: () => Promise<ToolchainStatus>;
  events?: EventHub;
  logger?: boolean;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isLoopbackHost(host: string | undefined): boolean {
  const match = /^(\[[^\]]*\]|[^:]*)(?::\d{1,5})?$/.exec(host ?? '');
  return LOOPBACK_HOSTS.has(match?.[1]?.toLowerCase() ?? '');
}

function isLoopbackOrigin(origin: string): boolean {
  const match = /^https?:\/\/([^/]+)$/i.exec(origin);
  return match !== null && isLoopbackHost(match[1]);
}

interface FileNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: FileNode[];
}

function errorResponse(reply: FastifyReply, statusCode: number, code: string, message: string, details = {}) {
  return reply.code(statusCode).send({ error: { code, message, details } });
}

function projectErrorStatus(error: ProjectError): number {
  switch (error.code) {
    case 'PROJECT_NOT_FOUND':
    case 'SLIDE_NOT_FOUND':
    case 'EXPORT_NOT_FOUND':
    case 'CHECKPOINT_NOT_FOUND':
    case 'SECTION_NOT_FOUND':
      return 404;
    case 'PROJECT_UNTRUSTED':
      return 403;
    case 'EXPORT_EMPTY':
      return 422;
    case 'SLIDE_ALREADY_EXISTS':
    case 'ASSET_EXISTS':
    case 'VIDEO_NOT_VERIFIED':
    case 'SECTION_NOT_EMPTY':
      return 409;
    case 'ASSET_TOO_LARGE':
      return 413;
    case 'NOT_RENDERED':
    case 'WRITE_FORBIDDEN':
    case 'BINARY_FILE':
      return error.code === 'NOT_RENDERED' ? 409 : 400;
    case 'stale_render':
    case 'not_verified':
    case 'SOURCE_MAP_UNAVAILABLE':
    case 'OUTPUT_STALE':
    case 'OUTPUT_MISSING':
    case 'OUTPUT_FAILED':
    case 'BUILD_IN_PROGRESS':
      return 409;
    case 'CONFLICT':
      return 409;
    case 'JOB_NOT_FOUND':
      return 404;
    case 'BUILDER_NOT_IMPLEMENTED':
      return 501;
    case 'TOOLCHAIN_NOT_READY':
      return 503;
    case 'STORAGE_ERROR':
      return 500;
    default:
      return 400;
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function makeFileTree(context: ProjectContext, paths: string[]): FileNode {
  const root: FileNode = {
    name: basename(context.document.package?.path ?? context.rootPath),
    path: '',
    type: 'directory',
    children: [],
  };
  const directories = new Map<string, FileNode>([['', root]]);

  for (const path of paths) {
    const parts = path.split('/');
    let parentPath = '';
    for (const [index, name] of parts.entries()) {
      const currentPath = parentPath ? `${parentPath}/${name}` : name;
      const isFile = index === parts.length - 1;
      if (isFile) {
        directories.get(parentPath)?.children?.push({
          name,
          path: currentPath,
          type: 'file',
        });
      } else {
        let directory = directories.get(currentPath);
        if (!directory) {
          directory = {
            name,
            path: currentPath,
            type: 'directory',
            children: [],
          };
          directories.get(parentPath)?.children?.push(directory);
          directories.set(currentPath, directory);
        }
        parentPath = currentPath;
      }
    }
  }

  const sort = (node: FileNode): void => {
    node.children?.sort((left, right) =>
      left.type === right.type
        ? left.name.localeCompare(right.name)
        : left.type === 'directory' ? -1 : 1,
    );
    for (const child of node.children ?? []) sort(child);
  };
  sort(root);
  return root;
}

function contentType(path: string): string {
  switch (extname(path).toLowerCase()) {
    case '.pdf': return 'application/pdf';
    case '.json': return 'application/json; charset=utf-8';
    case '.png': return 'image/png';
    case '.mp4': return 'video/mp4';
    case '.webm': return 'video/webm';
    default: return 'application/octet-stream';
  }
}

function matchesIfNoneMatch(value: string | undefined, etag: string): boolean {
  if (!value) return false;
  return value.split(',').some((candidate) => {
    const trimmed = candidate.trim();
    return trimmed === '*' || trimmed === etag || trimmed === `W/${etag}`;
  });
}

function parseByteRange(value: string, length: number): [number, number] | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || length === 0 || (!match[1] && !match[2])) return null;

  let start: number;
  let end: number;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(0, length - suffixLength);
    end = length - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : length - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= length) return null;
    if (end < start) return null;
    end = Math.min(end, length - 1);
  }

  return start <= end ? [start, end] : null;
}

function emit(events: EventHub, event: EventName, data: unknown): void {
  events.emit(event, data);
}

async function documentTrustKey(document: DocumentState): Promise<string> {
  return document.package
    ? packageTrustKey(document.package.archiveHash)
    : directoryTrustKey(document.workspace);
}

async function createContext(
  rootPath: string,
  queue: JobQueue,
  builderMode: 'real' | 'mock',
  events: EventHub,
  createIfMissing = false,
  getRealBuilderTools?: () => Promise<RealBuilderTools>,
  document?: DocumentState,
): Promise<ProjectContext> {
  const absolutePath = resolve(rootPath);
  const nodeStore = await NodeProjectStore.open(absolutePath, { createIfMissing });
  const store: ProjectStore = nodeStore;
  const project = new ProjectService(store);
  const slides = new SlideService(project, store);
  const diagnostics = new DiagnosticStore();
  const builds = new BuildService(
    project,
    store,
    queue,
    diagnostics,
    absolutePath,
    builderMode,
    (event, data) => emit(events, event, data),
    getRealBuilderTools,
    document && (async () => isProjectTrusted(await documentTrustKey(document))),
    // A package is extracted to a fresh temporary folder, so it is never "created here".
    { fromPackage: Boolean(document?.package) },
  );
  return {
    rootPath: absolutePath,
    document: document ?? { workspace: absolutePath, package: null },
    store,
    project,
    slides,
    builds,
  };
}

export async function createServer(options: ServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? true, bodyLimit: 2 * 1024 * 1024 });
  const events = options.events ?? new EventHub();
  const detect = options.detectTools ?? detectToolchain;
  let toolchainPromise: Promise<ToolchainStatus> | null = null;
  const getToolchain = (): Promise<ToolchainStatus> => {
    toolchainPromise ??= detect();
    return toolchainPromise;
  };
  const getBuilderSelection = async (): Promise<BuilderModeSelection> =>
    {
      try {
        return selectBuilderMode(options.builderMode ?? process.env.SLIDEFORGE_BUILDER ?? 'auto');
      } catch (error) {
        throw new HttpError({
          statusCode: 500,
          code: 'INVALID_CONFIGURATION',
          message: error instanceof Error ? error.message : 'Invalid builder configuration.',
        });
      }
    };
  const getRealBuilderTools = async (): Promise<RealBuilderTools> => {
    return requireRealBuilderTools(await getToolchain());
  };
  const queue = new JobQueue((event, data) => emit(events, event, data));
  const documents = new DocumentSessions();
  const closeEventStreams = new Set<() => void>();
  let context: ProjectContext | null = null;
  if (options.projectPath) await activateProject(options.projectPath, false, false);
  // Blocks DNS rebinding (foreign Host) and cross-site writes (foreign Origin).
  // CLI and Electron main-process requests may omit Origin.
  app.addHook('onRequest', async (request) => {
    const { host, origin } = request.headers;
    if (
      !isLoopbackHost(host) ||
      (!SAFE_METHODS.has(request.method) && origin !== undefined && !isLoopbackOrigin(origin))
    ) {
      throw new HttpError({
        statusCode: 403,
        code: 'FORBIDDEN_ORIGIN',
        message: 'Requests are only accepted from this computer.',
      });
    }
  });
  app.addHook('preClose', async () => {
    for (const close of closeEventStreams) close();
  });
  app.addHook('onClose', async () => {
    await queue.close();
    await documents.close();
  });

  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof HttpError) {
      return errorResponse(
        reply,
        error.options.statusCode,
        error.options.code,
        error.options.message,
        error.options.details,
      );
    }
    if (error instanceof ProjectError) {
      return errorResponse(reply, projectErrorStatus(error), error.code, error.message, error.details);
    }
    if (error instanceof PosError) {
      const status = error.code === 'POS_CONFLICT' ? 409 : error.code === 'POS_LIMIT' ? 413 : 400;
      return errorResponse(reply, status, error.code, error.message);
    }
    if (isNodeError(error) && error.code === 'ENOENT') {
      return errorResponse(reply, 404, 'FILE_NOT_FOUND', 'The requested project file was not found.');
    }
    const validation = (error as FastifyError).validation;
    if (validation) {
      return errorResponse(reply, 400, 'INVALID_REQUEST', 'Request did not match the expected shape.');
    }
    if (
      'statusCode' in error &&
      typeof error.statusCode === 'number' &&
      error.statusCode >= 400 &&
      error.statusCode < 500
    ) {
      const code = error.statusCode === 413 ? 'REQUEST_TOO_LARGE' : 'INVALID_REQUEST';
      const message = error.statusCode === 413
        ? 'Request body exceeds the configured size limit.'
        : 'Request is malformed or invalid.';
      return errorResponse(reply, error.statusCode, code, message);
    }
    request.log.error(error);
    return errorResponse(reply, 500, 'INTERNAL_ERROR', 'The request could not be completed.');
  });

  app.setNotFoundHandler((_request, reply) =>
    errorResponse(reply, 404, 'NOT_FOUND', 'The requested API route was not found.'),
  );

  function requireProject(): ProjectContext {
    if (!context) {
      throw new HttpError({
        statusCode: 409,
        code: 'PROJECT_NOT_OPEN',
        message: 'No project is currently open.',
      });
    }
    return context;
  }

  async function activateProject(path: string, createIfMissing: boolean, notify = true) {
    const document = await documents.open(path);
    try {
      const opened = await createContext(
        document.workspace,
        queue,
        (await getBuilderSelection()).mode,
        events,
        createIfMissing,
        getRealBuilderTools,
        document,
      );
      const snapshot = await opened.builds.projectSnapshot();
      context = opened;
      if (notify) emit(events, 'project.reloaded', { project: snapshot });
      return snapshot;
    } catch (error) {
      await documents.discard(document.workspace);
      throw error;
    }
  }

  app.get('/api/health', async (_request, reply) => {
    const tools = await getToolchain();
    const selection = await getBuilderSelection();
    return reply.send({
      builderMode: selection.mode,
      builderModeReason: selection.reason,
      tools,
    });
  });

  app.get('/api/project', async (_request, reply) =>
    reply.send(await requireProject().builds.projectSnapshot()),
  );

  app.post('/api/project/open', async (request, reply) => {
    const body = recordBody(request.body, ['path'], ['path']);
    if (typeof body.path !== 'string' || body.path.trim() === '') requestError('Project path must be a non-empty string.');
    const path = body.path;
    return reply.send(await documents.serialize(() => activateProject(path, false)));
  });

  app.get('/api/project/package', async (_request, reply) =>
    reply.send(await documents.serialize(() => documents.status(requireProject().document))),
  );

  app.post('/api/project/package', async (request, reply) => {
    const body = recordBody(request.body, ['path'], []);
    const path = body.path;
    if (path !== undefined && (typeof path !== 'string' || !path.trim())) {
      requestError('Package path must be a non-empty string.');
    }
    return reply.send(await documents.serialize(async () => {
      const { document } = requireProject();
      // Saving writes this project's own contents, so approval carries over to the package.
      const trusted = await isProjectTrusted(await documentTrustKey(document));
      const status = await documents.save(document, path);
      if (trusted) await trustProject(await documentTrustKey(document));
      return status;
    }));
  });

  app.post('/api/project/create', async (request, reply) => {
    const body = recordBody(request.body, ['path', 'title', 'engine', 'latexCompiler'], ['path', 'title']);
    if (
      typeof body.path !== 'string' || body.path.trim() === '' ||
      typeof body.title !== 'string' || body.title.trim() === ''
    ) {
      requestError('Project path and title must be non-empty strings.');
    }
    if (body.engine !== undefined && body.engine !== 'beamer' && body.engine !== 'typst') {
      requestError('Deck engine must be "beamer" or "typst".');
    }
    if (body.latexCompiler !== undefined && !(LATEX_COMPILERS as readonly unknown[]).includes(body.latexCompiler)) {
      requestError('LaTeX compiler must be "pdflatex", "xelatex" or "lualatex".');
    }
    const { path, title } = body;
    const engine = (body.engine ?? 'beamer') as DeckEngine;
    const compiler = body.latexCompiler as LatexCompiler | undefined;
    if (engine === 'typst' && compiler !== undefined) {
      throw new ProjectError('INVALID_PROJECT', 'A LaTeX compiler can only be chosen for Beamer decks.');
    }
    if (isPosPath(path)) requestError('Create a project directory first, then use Save As to create a .pos package.');
    const snapshot = await documents.serialize(async () => {
      const fresh = await isNewOrEmptyDirectory(resolve(path));
      const opened = await createContext(
        path,
        queue,
        (await getBuilderSelection()).mode,
        events,
        true,
        getRealBuilderTools,
      );
      await opened.project.create(title, '', engine, compiler);
      if (fresh) {
        await trustProject(await directoryTrustKey(opened.rootPath));
        await recordLocalProject(opened.rootPath);
      }
      const project = await opened.builds.projectSnapshot();
      context = opened;
      emit(events, 'project.reloaded', { project });
      return project;
    });
    return reply.code(201).send(snapshot);
  });

  app.get('/api/files/tree', async (_request, reply) => {
    const opened = requireProject();
    const paths = await opened.store.listFiles('', undefined, (name) => ['.git', '.slideforge'].includes(name.toLowerCase()));
    return reply.send({ tree: makeFileTree(opened, paths) });
  });

  app.get('/api/files/search', async (request, reply) => {
    const opened = requireProject();
    const { query, directory, caseSensitive, limit } = request.query as Record<string, unknown>;
    const options = searchFilesSchema.safeParse({
      query,
      directory,
      caseSensitive: caseSensitive === 'true' ? true : caseSensitive === 'false' ? false : caseSensitive,
      limit: typeof limit === 'string' && /^\d+$/.test(limit) ? Number(limit) : limit,
    });
    if (!options.success) requestError('Invalid project search parameters.');
    const { matches, truncated } = await searchProjectFiles(opened.store, options.data);
    return reply.send({ matches, truncated });
  });

  app.get<{ Querystring: { path?: string } }>('/api/files', async (request, reply) => {
    const opened = requireProject();
    if (typeof request.query.path !== 'string' || request.query.path.length === 0) {
      requestError('A project-relative path query parameter is required.');
    }
    const path = normalizeProjectPath(request.query.path);
    if (isBinaryAssetPath(path)) throw new ProjectError('BINARY_FILE', 'Assets cannot be read as source text.');
    const content = await opened.store.readText(path);
    const expectedHash = createHash('sha256').update(content, 'utf8').digest('hex');
    return reply.send({ path, content, expectedHash });
  });

  /** Hash-guarded source write shared by PUT /api/files and accepted AI edits. */
  async function writeProjectFile(
    opened: ProjectContext,
    requestedPath: string,
    content: string,
    expected: string | null | undefined,
  ) {
    const path = normalizeProjectPath(requestedPath);
    if (isBinaryAssetPath(path)) throw new ProjectError('BINARY_FILE', 'Assets cannot be written as source text.');
    if (isSearchExcludedPath(path)) {
      throw new ProjectError('WRITE_FORBIDDEN', 'Generated build and cache files cannot be written through the file API.');
    }
    // Check, write and hash together, so the returned hash is of this save.
    const expectedHash = await withProjectLock(opened.store, async () => {
      if (await opened.store.exists(path)) {
        const currentHash = createHash('sha256').update(await opened.store.readText(path), 'utf8').digest('hex');
        if (
          expected === null ||
          (typeof expected === 'string' && expected !== currentHash)
        ) {
          throw new ProjectError(
            'CONFLICT',
            'The file changed since it was read.',
            { details: { path, currentHash } },
          );
        }
      } else if (typeof expected === 'string') {
        throw new ProjectError(
          'CONFLICT',
          'The file changed since it was read.',
          { details: { path, currentHash: null } },
        );
      }
      await validateSourceWrite(opened.project, opened.store, path, content);
      await opened.store.writeTextAtomic(path, content);
      const slideFileMatch = /^slides\/([^/]+)\/(.+)$/.exec(path);
      if (slideFileMatch && await opened.store.exists(`slides/${slideFileMatch[1]}/slide.json`)) {
        // The write already happened, so an otherwise broken slide must not turn it into an error.
        const slide = await opened.project.readSlide(slideFileMatch[1] ?? '').catch(() => null);
        if (
          slide?.type === 'video' &&
          !isImportedVideoSlide(slide) &&
          (slideFileMatch[2] === 'slide.json' || slideFileMatch[2] === slide.scene)
        ) {
          await opened.slides.resetVerificationLocked(slide.id);
        }
      }
      // Hash what is stored: resetting verification rewrites a saved slide.json.
      return createHash('sha256').update(await opened.store.readText(path), 'utf8').digest('hex');
    });
    await sourceChanged(opened, path);
    return { path, written: true, expectedHash };
  }

  async function sourceChanged(opened: ProjectContext, path: string) {
    await opened.builds.refreshStatuses();
    if (path === 'slideforge.json' || /^slides\/[^/]+\/slide\.json$/.test(path)) {
      emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    }
    emit(events, 'file.changed', { path, origin: 'app' });
  }

  app.put('/api/files', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['path', 'content', 'expectedHash'], ['path', 'content']);
    if (typeof body.path !== 'string' || typeof body.content !== 'string') {
      requestError('File path and content must be strings.');
    }
    if (
      body.expectedHash !== undefined &&
      body.expectedHash !== null &&
      typeof body.expectedHash !== 'string'
    ) {
      requestError('expectedHash must be a string.');
    }
    return reply.send(await writeProjectFile(opened, body.path, body.content, body.expectedHash));
  });

  registerAiRoutes(app, {
    provider: options.aiProvider ?? aiProviderFromEnv(),
    requireProject,
    writeFile: writeProjectFile,
    fileChanged: sourceChanged,
    streams: closeEventStreams,
  });

  app.patch('/api/project/settings', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['videoAutoplay', 'slideNumbers'], []);
    const project = await opened.project.updatePresentationSettings(body);
    const current = await opened.builds.projectSnapshot();
    emit(events, 'project.reloaded', { project: current });
    return reply.send({ ...project, slides: current.slides });
  });

  await app.register(async (assets) => {
    assets.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => {
      done(null, body);
    });
    assets.post<{ Querystring: { filename?: string } }>('/api/assets', {
      bodyLimit: MAX_ASSET_UPLOAD_BYTES,
    }, async (request, reply) => {
      const opened = requireProject();
      if (typeof request.query.filename !== 'string' || !Buffer.isBuffer(request.body)) {
        requestError('An upload requires a filename and an application/octet-stream body.');
      }
      const mimeType = request.headers['x-asset-mime-type'];
      if (mimeType !== undefined && typeof mimeType !== 'string') {
        requestError('X-Asset-Mime-Type must be a single MIME type.');
      }
      const asset = await importAsset(opened.store, request.query.filename, request.body, mimeType);
      emit(events, 'file.changed', { path: asset.path, origin: 'app' });
      await opened.builds.refreshStatuses();
      return reply.code(201).send(asset);
    });
  });

  app.post('/api/slides', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(
      request.body,
      ['type', 'title', 'afterId', 'layout', 'mediaPath', 'posterPath', 'sectionId', 'parameters'],
      ['type', 'title'],
    );
    if (
      (body.type !== 'text' && body.type !== 'video' && body.type !== 'interactive') ||
      typeof body.title !== 'string' ||
      (body.afterId !== undefined && body.afterId !== null && typeof body.afterId !== 'string') ||
      (body.mediaPath !== undefined && typeof body.mediaPath !== 'string') ||
      (body.posterPath !== undefined && typeof body.posterPath !== 'string') ||
      (body.sectionId !== undefined && typeof body.sectionId !== 'string') ||
      (body.parameters !== undefined && body.type !== 'interactive') ||
      ((body.mediaPath === undefined) !== (body.posterPath === undefined))
    ) {
      requestError('Slide type, title, or insertion point is invalid.');
    }
    const imported = typeof body.mediaPath === 'string' && typeof body.posterPath === 'string'
      ? { mediaPath: body.mediaPath, posterPath: body.posterPath }
      : undefined;
    const slide = await opened.slides.create(
      body.type as SlideType,
      body.title,
      body.afterId ?? undefined,
      body.layout,
      imported,
      body.sectionId,
      body.parameters,
    );
    emit(events, 'slide.status', { slideId: slide.id, status: slide.status });
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.code(201).send(slide);
  });

  app.post<{ Params: { id: string } }>('/api/slides/:id/duplicate', async (request, reply) => {
    const opened = requireProject();
    const slide = await opened.slides.duplicate(request.params.id);
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.code(201).send(slide);
  });

  app.post<{ Params: { id: string } }>('/api/slides/:id/restore', async (request, reply) => {
    const opened = requireProject();
    const slide = await opened.slides.restore(request.params.id);
    await opened.builds.refreshStatuses();
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.code(201).send(slide);
  });

  app.get<{ Params: { id: string } }>('/api/slides/:id/media', async (request, reply) => {
    const opened = requireProject();
    const slide = await opened.project.readSlide(validateSlideId(request.params.id));
    if (!isImportedVideoSlide(slide)) {
      throw new ProjectError('OUTPUT_MISSING', 'This slide has no imported video asset.');
    }
    const bytes = Buffer.from(await opened.store.readBinary(slide.media));
    const type = contentType(slide.media);
    const etag = `"${createHash('sha256').update(bytes).digest('hex')}"`;
    const range = request.headers.range;
    reply
      .type(type)
      .header('Accept-Ranges', 'bytes')
      .header('Cache-Control', 'private, no-cache')
      .header('ETag', etag)
      .header('X-Content-Type-Options', 'nosniff');
    if (range === undefined && matchesIfNoneMatch(request.headers['if-none-match'], etag)) {
      return reply.code(304).send();
    }
    if (range !== undefined) {
      const bounds = parseByteRange(range, bytes.length);
      if (!bounds) {
        return reply.code(416).header('Content-Range', `bytes */${bytes.length}`).send();
      }
      const [start, end] = bounds;
      const body = bytes.subarray(start, end + 1);
      return reply
        .code(206)
        .header('Content-Range', `bytes ${start}-${end}/${bytes.length}`)
        .header('Content-Length', body.length)
        .send(body);
    }
    return reply.header('Content-Length', bytes.length).send(bytes);
  });

  app.get<{ Params: { id: string } }>('/api/slides/:id/poster', async (request, reply) => {
    const opened = requireProject();
    const slide = await opened.project.readSlide(validateSlideId(request.params.id));
    if (!isImportedVideoSlide(slide)) {
      throw new ProjectError('OUTPUT_MISSING', 'This slide has no imported video poster.');
    }
    const bytes = Buffer.from(await opened.store.readBinary(slide.poster));
    return reply
      .type('image/png')
      .header('Cache-Control', 'private, no-cache')
      .header('X-Content-Type-Options', 'nosniff')
      .send(bytes);
  });

  app.get<{ Params: { id: string } }>('/api/slides/:id/fallback', async (request, reply) => {
    const opened = requireProject();
    const slide = await opened.project.readSlide(validateSlideId(request.params.id));
    if (slide.type !== 'interactive') {
      throw new ProjectError('OUTPUT_MISSING', 'This slide has no interactive fallback image.');
    }
    const bytes = Buffer.from(await opened.store.readBinary(`slides/${slide.id}/${slide.fallback}`));
    return reply
      .type('image/png')
      .header('Cache-Control', 'private, no-cache')
      .header('X-Content-Type-Options', 'nosniff')
      .send(bytes);
  });

  app.patch<{ Params: { id: string } }>('/api/slides/:id', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(
      request.body,
      ['title', 'notes', 'depth', 'caption', 'sceneClass', 'autoplay', 'volume', 'parameters'],
      [],
    );
    if (Object.keys(body).length === 0) requestError('Slide patch must include at least one field.');
    const slide = await opened.slides.patch(request.params.id, body as SlidePatch);
    await opened.builds.refreshStatuses();
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.send(slide);
  });

  app.delete<{ Params: { id: string } }>('/api/slides/:id', async (request, reply) => {
    const opened = requireProject();
    // Cancelling also stops deck-wide jobs, so make sure there is something to delete first.
    if (!(await opened.project.readManifest()).slides.includes(validateSlideId(request.params.id))) {
      throw new ProjectError('SLIDE_NOT_FOUND', `Slide ${request.params.id} does not exist.`);
    }
    await queue.cancelSlideJobs(request.params.id, opened.rootPath);
    await opened.slides.delete(request.params.id);
    opened.builds.removeSlide(request.params.id);
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.code(204).send();
  });

  app.put('/api/slides/order', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['ids', 'sections'], ['ids']);
    if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== 'string')) {
      requestError('Slide order must be an array of slide ids.');
    }
    if (
      body.sections !== undefined &&
      (!Array.isArray(body.sections) ||
        body.sections.some(
          (section) =>
            typeof section !== 'object' ||
            section === null ||
            Array.isArray(section) ||
            Object.keys(section).some((key) => key !== 'id' && key !== 'slides') ||
            typeof (section as Record<string, unknown>).id !== 'string' ||
            !Array.isArray((section as Record<string, unknown>).slides) ||
            ((section as Record<string, unknown>).slides as unknown[]).some(
              (slideId) => typeof slideId !== 'string',
            ),
        ))
    ) {
      requestError('Section memberships must contain section ids and slide ids.');
    }
    const ids = body.ids as string[];
    await opened.slides.reorder(
      ids,
      body.sections as SectionMembership[] | undefined,
    );
    const project = await opened.builds.projectSnapshot();
    emit(events, 'project.reloaded', { project });
    return reply.send({ slides: project.slides });
  });

  app.post('/api/sections', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['title'], ['title']);
    const section = await opened.slides.createSection(body.title);
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.code(201).send(section);
  });

  app.put('/api/sections/order', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['ids'], ['ids']);
    if (
      !Array.isArray(body.ids) ||
      body.ids.some((id) => typeof id !== 'string')
    ) {
      requestError('Section order must contain section ids.');
    }
    const ids = await opened.slides.reorderSections(body.ids as string[]);
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.send(ids);
  });

  app.patch<{ Params: { id: string } }>('/api/sections/:id', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['title', 'collapsed'], []);
    const section = await opened.slides.updateSection(request.params.id, body);
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.send(section);
  });

  app.delete<{ Params: { id: string } }>('/api/sections/:id', async (request, reply) => {
    const opened = requireProject();
    await opened.slides.deleteSection(request.params.id);
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.code(204).send();
  });

  app.get<{ Params: { id: string }; Querystring: Record<string, unknown> }>(
    '/api/slides/:id/source-location',
    async (request, reply) => {
      const number = (name: 'page' | 'x' | 'y') => {
        const value = request.query[name];
        const parsed = typeof value === 'string' && value !== '' ? Number(value) : NaN;
        if (!Number.isFinite(parsed)) requestError(`${name} must be a number.`);
        return parsed;
      };
      const query = { page: number('page'), x: number('x'), y: number('y') };
      if (!Number.isInteger(query.page) || query.page < 1) requestError('page must be a positive integer.');
      return reply.send(
        await requireProject().builds.sourceLocation(validateSlideId(request.params.id), query),
      );
    },
  );

  app.get('/api/diagnostics', async (request, reply) => {
    const opened = requireProject();
    const slideId = (request.query as { slideId?: string }).slideId;
    if (slideId !== undefined) await opened.project.readSlide(validateSlideId(slideId));
    return reply.send({ diagnostics: opened.builds.diagnosticsFor(slideId) });
  });

  app.get('/api/builds/estimate', async (_request, reply) =>
    reply.send(await requireProject().builds.estimate()),
  );

  app.post('/api/builds', async (request, reply) => {
    const body = recordBody(request.body, ['scope', 'slideId', 'force'], ['scope']);
    const force = body.force ?? false;
    if (typeof force !== 'boolean') requestError('Build force must be a boolean.');

    let job;
    if (body.scope === 'slide') {
      if (typeof body.slideId !== 'string') requestError('A slide id is required for a slide build.');
      job = await requireProject().builds.buildSlide(validateSlideId(body.slideId), force);
    } else if (body.scope === 'all') {
      if (body.slideId !== undefined && body.slideId !== null) {
        requestError('slideId must be null or omitted when building all slides.');
      }
      job = await requireProject().builds.buildAll(force);
    } else {
      requestError('Build scope must be slide or all.');
    }
    return reply.code(202).send(job);
  });

  app.post<{ Params: { id: string } }>('/api/videos/:id/render', async (request, reply) => {
    const body = recordBody(request.body, ['quality'], ['quality']);
    if (body.quality !== 'low' && body.quality !== 'high') {
      requestError('Video quality must be low or high.');
    }
    const job = await requireProject().builds.renderVideo(
      validateSlideId(request.params.id),
      body.quality as JobQuality,
    );
    return reply.code(202).send(job);
  });

  app.post<{ Params: { id: string } }>('/api/videos/:id/verify', async (request, reply) => {
    const opened = requireProject();
    const body = recordBody(request.body, ['verified'], ['verified']);
    if (typeof body.verified !== 'boolean') {
      requestError('verified must be a boolean.');
    }
    const slide = await opened.slides.markVideoVerified(
      validateSlideId(request.params.id),
      body.verified,
    );
    await opened.builds.refreshStatuses();
    emit(events, 'slide.status', { slideId: slide.id, status: slide.status });
    emit(events, 'project.reloaded', { project: await opened.builds.projectSnapshot() });
    return reply.send(await opened.builds.projectSnapshot().then((snapshot) =>
      snapshot.slides.find((entry) => entry.id === slide.id) ?? slide,
    ));
  });

  app.get('/api/jobs', async (_request, reply) =>
    reply.send({ jobs: queue.list() }),
  );

  app.get<{ Params: { id: string } }>('/api/jobs/:id', async (request, reply) => {
    const job = queue.get(request.params.id);
    if (!job) throw new ProjectError('JOB_NOT_FOUND', `Job ${request.params.id} does not exist.`);
    return reply.send(job);
  });

  app.post<{ Params: { id: string } }>('/api/jobs/:id/cancel', async (request, reply) => {
    const job = queue.cancel(request.params.id);
    if (!job) throw new ProjectError('JOB_NOT_FOUND', `Job ${request.params.id} does not exist.`);
    return reply.send(job);
  });

  app.get<{ Params: { slideId: string; '*': string } }>(
    '/artifacts/:slideId/build/*',
    async (request, reply) => {
      const opened = requireProject();
      const slideId = validateSlideId(request.params.slideId);
      await opened.project.readSlide(slideId);
      const filePath = normalizeProjectPath(request.params['*']);
      const path = `slides/${slideId}/build/${filePath}`;
      const type = contentType(filePath);
      const isVideo = type === 'video/mp4';
      const range = request.headers.range;
      const metadataPath = `slides/${slideId}/build/meta.json`;
      let data: Buffer | undefined;
      let etag: string;
      if (filePath !== 'meta.json' && await opened.store.exists(metadataPath)) {
        const metadata = await opened.store.readBinary(metadataPath);
        etag = `"${createHash('sha256').update(filePath).update('\0').update(metadata).digest('hex')}"`;
      } else {
        data = Buffer.from(await opened.store.readBinary(path));
        etag = `"${createHash('sha256').update(data).digest('hex')}"`;
      }
      reply
        .header('Cache-Control', 'private, no-cache')
        .header('ETag', etag);

      if (range === undefined && matchesIfNoneMatch(request.headers['if-none-match'], etag)) {
        return reply.code(304).send();
      }
      data ??= Buffer.from(await opened.store.readBinary(path));

      if (isVideo) reply.header('Accept-Ranges', 'bytes');

      if (isVideo && range !== undefined) {
        const bounds = parseByteRange(range, data.length);
        if (!bounds) {
          return reply.code(416).header('Content-Range', `bytes */${data.length}`).send();
        }
        const [start, end] = bounds;
        const body = data.subarray(start, end + 1);
        return reply
          .code(206)
          .type(type)
          .header('Content-Range', `bytes ${start}-${end}/${data.length}`)
          .header('Content-Length', body.length)
          .send(body);
      }

      return reply.type(type).header('Content-Length', data.length).send(data);
    },
  );

  app.post('/api/export/pdf', async (request, reply) => {
    const body = recordBody(
      request.body,
      ['depthFilter', 'videoSlides', 'slideIds', 'slideNumbers', 'paper', 'orientation'],
      ['depthFilter', 'videoSlides'],
    );
    const job = await requireProject().builds.exportPdf(body as unknown as ExportOptions);
    return reply.code(202).send(job);
  });

  app.get('/api/export/latest.pdf', async (_request, reply) => {
    const pdf = Buffer.from(await requireProject().builds.latestExport());
    return reply
      .type('application/pdf')
      .header('Cache-Control', 'private, no-cache')
      .header('Content-Disposition', 'attachment; filename="handout.pdf"')
      .send(pdf);
  });

  app.get('/api/events', async (request, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write(': connected\n\n');

    const unsubscribe = events.subscribe((message) => {
      if (!reply.raw.destroyed && reply.raw.writable) {
        reply.raw.write(`event: ${message.event}\ndata: ${JSON.stringify(message.data)}\n\n`);
      }
    });
    const heartbeat = setInterval(() => {
      if (!reply.raw.destroyed && reply.raw.writable) reply.raw.write(': keep-alive\n\n');
    }, 15_000);
    heartbeat.unref();
    let disconnected = false;
    const close = (): void => {
      cleanup();
      reply.raw.end();
    };
    const cleanup = (): void => {
      if (disconnected) return;
      disconnected = true;
      clearInterval(heartbeat);
      unsubscribe();
      closeEventStreams.delete(close);
    };
    closeEventStreams.add(close);
    reply.raw.on('close', cleanup);
    reply.raw.socket?.on('close', cleanup);
    request.raw.on('aborted', cleanup);
    request.raw.on('close', cleanup);
  });

  return app;
}
