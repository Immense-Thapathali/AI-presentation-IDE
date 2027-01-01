import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { NodeProjectStore } from '../core/node-project-store.mjs';
import { ProjectError } from '../core/errors.js';
import { ProjectService } from '../core/project-service.js';
import { SlideService } from '../core/slide-service.js';
import { BuildService } from '../core/build-service.js';
import { requireRealBuilderTools } from '../builders/real-builder.js';
import { directoryTrustKey, isNewOrEmptyDirectory, isProjectTrusted, trustProject } from '../core/project-trust.js';
import { recordLocalProject } from '../core/build-scheduling.js';
import { DiagnosticStore } from '../core/diagnostic-store.js';
import { JobQueue } from '../core/job-queue.js';
import { deckEngine, isImportedVideoSlide, latexCompiler } from '../core/model.js';
import type { DeckEngine, LatexCompiler } from '../core/model.js';
import { getEngine } from '../engines/index.js';
import type { Job } from '../core/model.js';
import { EventHub } from '../server/event-hub.js';
import { detectToolchain, selectBuilderMode, type ToolchainStatus, type ToolStatus } from '../server/toolchain.js';
import { normalizeProjectPath, validateSlideId } from '../core/path-safety.js';
import type { ProjectStore } from '../core/project-store.js';
import type { SlidePatch } from '../core/model.js';
import { CheckpointService } from '../core/checkpoints.js';
import { searchFilesSchema, searchProjectFiles } from '../core/project-search.js';
import { isSearchExcludedName, isSearchExcludedPath as reservedPath } from '../core/project-search-text.js';
import { withProjectLock } from '../core/project-lock.js';
import { validateSourceWrite } from '../core/source-write.js';
import * as schemas from './schemas.js';
import { runTerminalCommand } from './terminal.js';
import {
  previewSummary,
  renderTextPreview,
  renderVideoPreview,
} from './preview.js';
import {
  interactivePreviewAvailable,
  renderInteractivePreview,
} from './interactive-preview.js';

export interface McpContext {
  server: McpServer;
  queue: JobQueue;
  close(): Promise<void>;
}

interface ToolContext {
  rootPath: string;
  rootRealPath: string;
  store: ProjectStore;
  project: ProjectService;
  slides: SlideService;
  builds: BuildService;
  queue: JobQueue;
  toolchain: ToolchainStatus;
  builderMode: 'real' | 'mock';
  builderModeReason: string;
}

function textResult(structuredContent: unknown, summary: string, isError = false): CallToolResult {
  return {
    structuredContent: structuredContent as Record<string, unknown>,
    isError,
    content: [{ type: 'text' as const, text: summary }],
  };
}

function errorCode(error: unknown): string {
  if (error instanceof ProjectError) return error.code;
  if (error instanceof Error) {
    if (error.name === 'SyntaxError') return 'INVALID_REQUEST';
    return 'INTERNAL_ERROR';
  }
  return 'INTERNAL_ERROR';
}

function safeError(error: unknown): string {
  if (error instanceof ProjectError) return error.message;
  if (error instanceof Error) return error.message.replace(/[/\\][^\n]*?/g, '<project>');
  return 'The operation could not be completed.';
}

/** Drops everything from an absolute path to the end of its line; tool errors may quote install locations. */
function withoutPaths(text: string | null): string | null {
  return text?.replace(/(?:(?<![A-Za-z])[A-Za-z]:[\\/]|\\\\|(?<![\w.:/])\/(?!\/))[^\n'"]*/g, '<path>') ?? null;
}

function publicTool(tool: ToolStatus) {
  return { found: tool.found, state: tool.state, version: withoutPaths(tool.version), error: withoutPaths(tool.error) };
}

function diagnoseToolchain(toolchain: ToolchainStatus, engine: DeckEngine | null, compiler: LatexCompiler | null) {
  const unreported: ToolStatus = { found: false, state: 'missing', version: null, path: null, error: 'Status was not reported.' };
  const compilers = toolchain.latexCompilers ?? { pdflatex: toolchain.latex };
  const tools = Object.fromEntries(Object.entries({
    pdflatex: compilers.pdflatex ?? unreported,
    xelatex: compilers.xelatex ?? unreported,
    lualatex: compilers.lualatex ?? unreported,
    python: toolchain.python,
    manim: toolchain.manim,
    ffmpeg: toolchain.ffmpeg,
    typst: toolchain.typst,
  }).map(([name, tool]) => {
    const { state, version, error } = publicTool(tool);
    return [name, { state, version, error }];
  })) as Record<string, { state: ToolStatus['state']; version: string | null; error: string | null }>;
  // Real builds of any deck need the first four; pdflatex also compiles TikZ figures.
  const required = new Set(['pdflatex', 'python', 'manim', 'ffmpeg']);
  if (compiler) required.add(compiler);
  if (engine === 'typst') required.add('typst');
  const fixes = [...required].filter((name) => tools[name]?.state !== 'ready').map((name) => {
    const fix = name === 'ffmpeg'
      ? 'Run npm ci to restore the bundled ffmpeg-static package'
      : 'Run npm run toolchain:setup';
    return `${name} is ${tools[name]?.state}. ${fix}, then restart the MCP server.`;
  });
  return { tools, ready: fixes.length === 0, fixes };
}

class PathMutationQueue {
  private readonly tails = new Map<string, Promise<void>>();

  async run<T>(path: string, action: () => Promise<T>): Promise<T> {
    const key = path.toLowerCase();
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolvePromise) => {
      release = resolvePromise;
    });
    const tail = previous.then(() => current);
    this.tails.set(key, tail);
    await previous;
    try {
      return await action();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}

const MAX_ASSET_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_ASSET_BYTES = 64 * 1024 * 1024;

function validUtf8(bytes: Buffer): string | null {
  const text = bytes.toString('utf8');
  return text.includes('\0') || !Buffer.from(text, 'utf8').equals(bytes) ? null : text;
}

function validateAsset(path: string, mimeType: string, content: Buffer): void {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const expected = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    mp4: 'video/mp4',
    webm: 'video/webm',
  }[extension];
  if (expected !== mimeType) {
    throw new ProjectError('ASSET_INVALID', 'The asset MIME type must match its file extension.');
  }
  const video = mimeType === 'video/mp4' || mimeType === 'video/webm';
  if (content.byteLength === 0 || content.byteLength > (video ? MAX_VIDEO_ASSET_BYTES : MAX_ASSET_BYTES)) {
    throw new ProjectError(
      'ASSET_TOO_LARGE',
      `Assets must be between 1 byte and ${video ? 64 : 8} MB.`,
    );
  }

  if (mimeType === 'image/png') {
    if (!content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      throw new ProjectError('ASSET_INVALID', 'The file does not contain a valid PNG signature.');
    }
    return;
  }
  if (mimeType === 'image/jpeg') {
    if (content[0] !== 0xff || content[1] !== 0xd8 || content[2] !== 0xff) {
      throw new ProjectError('ASSET_INVALID', 'The file does not contain a valid JPEG signature.');
    }
    return;
  }
  if (mimeType === 'image/webp') {
    if (
      content.toString('ascii', 0, 4) !== 'RIFF' ||
      content.toString('ascii', 8, 12) !== 'WEBP'
    ) {
      throw new ProjectError('ASSET_INVALID', 'The file does not contain a valid WebP signature.');
    }
    return;
  }
  if (mimeType === 'video/mp4') {
    if (
      content.byteLength < 12 ||
      content.toString('ascii', 4, 8) !== 'ftyp'
    ) {
      throw new ProjectError('ASSET_INVALID', 'The file does not contain a valid MP4 container.');
    }
    return;
  }
  if (mimeType === 'video/webm') {
    if (!content.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
      throw new ProjectError('ASSET_INVALID', 'The file does not contain a valid WebM container.');
    }
    return;
  }

  const svg = validUtf8(content);
  if (
    svg === null ||
    !/<svg(?:\s|>)/i.test(svg) ||
    !/<\/svg\s*>/i.test(svg) ||
    /<!DOCTYPE|<!ENTITY|<script\b|<foreignObject\b|<iframe\b|<object\b|<embed\b|on[a-z]+\s*=|javascript\s*:|@import|url\(\s*["']?(?!#)/i.test(svg) ||
    /\b(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|data:)/i.test(svg)
  ) {
    throw new ProjectError('ASSET_INVALID', 'SVG assets must be well-formed, self-contained diagrams without active content.');
  }
}

async function waitForJob(queue: JobQueue, job: Job, waitSeconds: number): Promise<Job> {
  if (waitSeconds <= 0) return queue.get(job.id) ?? job;
  const deadline = Date.now() + waitSeconds * 1_000;
  while (Date.now() < deadline) {
    const current = queue.get(job.id);
    if (current && ['succeeded', 'failed', 'cancelled'].includes(current.status)) return current;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
  }
  return queue.get(job.id) ?? job;
}

export async function createMcpContext(
  projectPath: string,
  server: McpServer,
  options: {
    detectTools?: () => Promise<ToolchainStatus>;
    builderMode?: 'real' | 'mock';
    terminal?: { enabled?: boolean; bashPath?: string };
  } = {},
): Promise<McpContext> {
  const absolute = resolve(projectPath);
  const store = await NodeProjectStore.open(absolute) as unknown as ProjectStore;
  const rootRealPath = absolute;
  const project = new ProjectService(store);
  const slides = new SlideService(project, store);
  const queue = new JobQueue(() => undefined);
  const diagnostics = new DiagnosticStore();
  const toolchain = await (options.detectTools ?? detectToolchain)();
  const selection = options.builderMode
    ? selectBuilderMode(options.builderMode)
    : selectBuilderMode(process.env.SLIDEFORGE_BUILDER);
  const builderMode = selection.mode;
  const events = new EventHub();
  const builds = new BuildService(
    project,
    store,
    queue,
    diagnostics,
    rootRealPath,
    builderMode,
    (event, data) => events.emit(event as never, data),
    async () => requireRealBuilderTools(toolchain),
  );
  try {
    await project.readManifest();
  } catch (error) {
    // An empty root is allowed so an agent can scaffold a deck with create_deck.
    if (!(error instanceof ProjectError && error.code === 'PROJECT_NOT_FOUND')) throw error;
  }
  const context: ToolContext = {
    rootPath: absolute,
    rootRealPath,
    store,
    project,
    slides,
    builds,
    queue,
    toolchain,
    builderMode,
    builderModeReason: selection.reason,
  };
  const checkpoints = new CheckpointService(store);
  const pathMutations = new PathMutationQueue();

  // Runs inside the project lock, so the returned hash is of exactly this write,
  // including a verification reset that rewrites a saved slide.json.
  const finishWrite = async (path: string, verificationId: string | undefined): Promise<string> => {
    if (verificationId) await context.slides.resetVerificationLocked(verificationId).catch(() => undefined);
    return createHash('sha256').update(await context.store.readText(path), 'utf8').digest('hex');
  };
  // Rejects content that could not be loaded, before any checkpoint or write.
  // Returns the slide id when verification needs re-checking after the write.
  const validateWrite = async (path: string, content: string): Promise<string | undefined> => {
    await validateSourceWrite(context.project, context.store, path, content);
    const [, slideId, file] = /^slides\/([^/]+)\/(.+)$/.exec(path) ?? [];
    if (!slideId) return undefined;
    if (file === 'slide.json') return slideId;
    if (!(await context.store.exists(`slides/${slideId}/slide.json`))) return undefined;
    // A slide that cannot be loaded, such as one missing this very file, must stay repairable.
    const slide = await context.project.readSlide(slideId).catch(() => null);
    return slide?.type === 'video' && !isImportedVideoSlide(slide) &&
      file === slide.scene ? slideId : undefined;
  };

  const register = <Args extends z.ZodObject<z.ZodRawShape>>(
    name: string,
    description: string,
    inputSchema: Args,
    handler: (args: z.infer<Args>) => Promise<unknown>,
  ) => {
    server.tool(name, description, inputSchema.shape, async (args: Record<string, unknown>) => {
      try {
        const value = await handler(inputSchema.parse(args) as z.infer<Args>);
        const summary = typeof value === 'object' && value !== null && 'summary' in value
          ? String((value as { summary?: unknown }).summary ?? `${name} completed.`)
          : `${name} completed.`;
        if (typeof value === 'object' && value !== null && 'images' in value) {
          const result = value as {
            images: Array<{ data: string; mimeType: string }>;
            summary?: string;
          };
          const structured = structuredWithoutSummary(value) as Record<string, unknown>;
          delete structured.images;
          return {
            structuredContent: structured,
            isError: false,
            content: [
              ...result.images.map((image) => ({
                type: 'image' as const,
                data: image.data,
                mimeType: image.mimeType,
              })),
              { type: 'text' as const, text: summary },
            ],
          };
        }
        const structured = typeof value === 'object' && value !== null && 'summary' in value
          ? structuredWithoutSummary(value)
          : value;
        return textResult(structured as Record<string, unknown>, summary);
      } catch (error) {
        const code = errorCode(error);
        const message = safeError(error);
        return textResult({ error: { code, message, details: error instanceof ProjectError ? error.details ?? {} : {} } }, `${code}: ${message}`, true);
      }
    });
  };

  const structuredWithoutSummary = (value: unknown): unknown => {
    const copy = { ...(value as Record<string, unknown>) };
    delete copy.summary;
    return copy;
  };

  register('project_health', 'Return project and toolchain health for the fixed MCP project root. Use before editing or building to verify the project, slide count, builder mode, toolchain versions and server version. It never returns absolute paths. Common errors: PROJECT_NOT_FOUND or INVALID_PROJECT.', schemas.emptySchema, async () => {
    const snapshot = await context.builds.projectSnapshot();
    const { latexCompilers, ...singleTools } = context.toolchain;
    const sanitize = (tools: Record<string, ToolStatus>) =>
      Object.fromEntries(Object.entries(tools).map(([key, tool]) => [key, publicTool(tool)]));
    const sanitizedTools = {
      ...sanitize(singleTools),
      ...(latexCompilers ? { latexCompilers: sanitize(latexCompilers) } : {}),
    };
    const engine = deckEngine(snapshot.manifest);
    return {
      projectName: snapshot.manifest.title,
      engine,
      latexCompiler: engine === 'beamer' ? latexCompiler(snapshot.manifest) : null,
      slideCount: snapshot.slides.length,
      builderMode: context.builderMode,
      builderModeReason: context.builderModeReason,
      toolchain: sanitizedTools,
      serverVersion: '1.0.5',
      capabilities: {
        textPreview: context.builderMode === 'real',
        videoPreview: context.builderMode === 'real' && context.toolchain.ffmpeg.state === 'ready',
        sourceDiagnostics: context.builderMode === 'real',
      },
      summary: `Project ${snapshot.manifest.title} has ${snapshot.slides.length} slides.`,
    };
  });

  register('preflight_deck', 'Check presentation and export readiness without starting builds. Reports project trust, builder/toolchain readiness, per-slide build status, and explicit fallback limitations for interactive slides. Does not execute slide code.', schemas.preflightDeckSchema, async () => {
    const snapshot = await context.builds.projectSnapshot();
    const engine = deckEngine(snapshot.manifest);
    const compiler = engine === 'beamer' ? latexCompiler(snapshot.manifest) : null;
    const interactiveReady = await interactivePreviewAvailable();
    const trusted = await isProjectTrusted(
      await directoryTrustKey(context.rootRealPath),
    );
    const toolchain = diagnoseToolchain(context.toolchain, engine, compiler);
    const realBuildReady =
      context.builderMode === 'real' && trusted && toolchain.ready;
    const slides = snapshot.slides.map((slide) => {
      const needsBuild =
        slide.type !== 'interactive' &&
        !(slide.type === 'video' && slide.videoSource === 'imported');
      const outputReady = !needsBuild || slide.status === 'ready';
      const limitation =
        slide.type === 'interactive'
          ? interactiveReady
            ? 'MCP renders this slide in isolated Chromium; PDF uses fallback.png.'
            : 'MCP preview needs an installed isolated Chromium runtime; PDF uses fallback.png.'
          : slide.type === 'video' && slide.videoSource === 'imported'
            ? 'Uses imported media for presentation and a poster placeholder in PDF export.'
            : null;
      return {
        id: slide.id,
        title: slide.title,
        type: slide.type,
        status: slide.status,
        needsBuild,
        readyForPresentation: outputReady,
        limitation,
      };
    });
    const warnings = [];
    if (context.builderMode === 'mock') {
      warnings.push('Mock builder output is not a real presentation build.');
    } else {
      if (!trusted) {
        warnings.push('Real builds are disabled until this project is explicitly trusted.');
      }
      if (!toolchain.ready) warnings.push(...toolchain.fixes);
    }
    if (!interactiveReady && slides.some((slide) => slide.type === 'interactive')) {
      warnings.push('Interactive MCP preview is unavailable until a sandbox-capable Chromium runtime is installed.');
    }
    for (const slide of slides) {
      if (slide.needsBuild && !slide.readyForPresentation) {
        warnings.push(
          `Slide ${slide.id} is ${slide.status}; build or repair its output before presenting.`,
        );
      }
    }
    return {
      engine,
      latexCompiler: compiler,
      builderMode: context.builderMode,
      projectTrusted: trusted,
      realBuildReady,
      presentationReady:
        slides.length > 0 && slides.every((slide) => slide.readyForPresentation),
      exportPdfAvailable: slides.length > 0,
      interactivePreviewAvailable: interactiveReady,
      toolchain: { ready: toolchain.ready, tools: toolchain.tools, fixes: toolchain.fixes },
      slides,
      warnings,
      summary: warnings.length
        ? `Deck has ${warnings.length} readiness warning(s).`
        : 'Deck is ready for presentation and export.',
    };
  });

  register('toolchain_doctor', 'Check whether real builds can run for the current deck. Returns state, version and error for pdflatex, xelatex, lualatex, python, manim, ffmpeg and typst, plus ready and suggested fixes for the deck engine and LaTeX compiler. It never returns absolute paths. Works in an empty root (checks the shared tools).', schemas.emptySchema, async () => {
    let manifest = null;
    try {
      manifest = await context.project.readManifest();
    } catch (error) {
      if (!(error instanceof ProjectError && error.code === 'PROJECT_NOT_FOUND')) throw error;
    }
    const engine = manifest ? deckEngine(manifest) : null;
    const compiler = manifest && engine === 'beamer' ? latexCompiler(manifest) : null;
    const report = diagnoseToolchain(context.toolchain, engine, compiler);
    return {
      engine,
      latexCompiler: compiler,
      builderMode: context.builderMode,
      ...report,
      summary: report.ready ? 'The toolchain is ready for real builds.' : report.fixes.join(' '),
    };
  });

  register('list_slides', 'List all slides in presentation order. Use to choose a slide id or inspect current status and verification state. Common errors: PROJECT_NOT_FOUND or INVALID_PROJECT.', schemas.emptySchema, async () => {
    const snapshot = await context.builds.projectSnapshot();
    return { slides: snapshot.slides, summary: `Listed ${snapshot.slides.length} slides.` };
  });

  register('get_slide', 'Read one slide summary and metadata. Use before patching or building a specific slide. Returns slide metadata and status. Errors: SLIDE_NOT_FOUND or INVALID_SLIDE.', schemas.slideIdSchema, async ({ slideId }) => {
    const id = validateSlideId(slideId);
    const [metadata, snapshot] = await Promise.all([
      context.project.readSlide(id),
      context.builds.projectSnapshot(),
    ]);
    return {
      slide: metadata,
      status: snapshot.slides.find((entry) => entry.id === id) ?? null,
      summary: `Read slide ${id}.`,
    };
  });

  register('list_files', 'List the project source tree without .git, node_modules, .slideforge or generated build directories. Use depth and limit to cap traversal. Returns relative paths, sizes and types. Errors: INVALID_PATH or STORAGE_ERROR.', schemas.listFilesSchema, async ({ depth = 6, limit = 2_000 }) => {
    const entries: Array<{ name: string; path: string; type: 'file' | 'directory'; size: number }> = [];
    const paths = await context.store.listFiles('', undefined, isSearchExcludedName);
    const directories = new Set<string>();
    for (const filePath of paths) {
      if (reservedPath(filePath)) continue;
      const segments = filePath.split('/');
      if (segments.length > depth) continue;
      for (let index = 1; index < segments.length; index += 1) {
        directories.add(segments.slice(0, index).join('/'));
      }
      if (entries.length >= limit) break;
      entries.push({
        name: segments.at(-1) ?? filePath,
        path: filePath,
        type: 'file',
        size: await context.store.fileSize(filePath),
      });
    }
    for (const directory of [...directories].sort()) {
      if (directory.split('/').length > depth) continue;
      if (entries.length >= limit) break;
      entries.push({
        name: directory.split('/').at(-1) ?? directory,
        path: directory,
        type: 'directory',
        size: 0,
      });
    }
    entries.sort((left, right) => left.path.localeCompare(right.path));
    return { entries, truncated: entries.length >= limit, summary: `Listed ${entries.length} project entries.` };
  });

  register('read_file', 'Read a UTF-8 project text file up to 1 MB. Use for source inspection before editing. Refuses binary files and generated, VCS or dependency directories. Errors: INVALID_PATH, BINARY_FILE or FILE_TOO_LARGE.', schemas.fileReadSchema, async ({ path }) => {
    const safe = normalizeProjectPath(path);
    if (reservedPath(safe)) throw new ProjectError('INVALID_PATH', 'This project area is not accessible through file tools.');
    if (safe.includes('\0')) throw new ProjectError('INVALID_PATH', 'Path contains invalid characters.');
    const buffer = Buffer.from(await context.store.readBinary(safe));
    if (buffer.length > 1024 * 1024) throw new ProjectError('FILE_TOO_LARGE', 'File exceeds the 1 MB read limit.');
    if (buffer.includes(0)) throw new ProjectError('BINARY_FILE', 'Binary files cannot be read as UTF-8 text.');
    const content = buffer.toString('utf8');
    if (content.includes('\uFFFD')) throw new ProjectError('BINARY_FILE', 'The file is not valid UTF-8 text.');
    return {
      path: safe,
      content,
      hash: createHash('sha256').update(buffer).digest('hex'),
      summary: `Read ${safe}.`,
    };
  });

  register('write_file', 'Atomically write UTF-8 content to a project source file. Pass expectedHash from read_file or a prior write to prevent stale overwrites. Refuses build/, .slideforge/, .git/, and node_modules/. Returns the new hash or CONFLICT with the current hash. Errors: CONFLICT, INVALID_PATH or WRITE_FORBIDDEN.', schemas.fileWriteSchema, async ({ path, content, expectedHash }) => {
    const safe = normalizeProjectPath(path);
    if (reservedPath(safe)) throw new ProjectError('WRITE_FORBIDDEN', 'This project area cannot be written through file tools.');
    return pathMutations.run(safe, async () => {
    const { hash, checkpoint } = await withProjectLock(context.store, async () => {
      const exists = await context.store.exists(safe);
      if (exists) {
        const current = await context.store.readText(safe);
        const currentHash = createHash('sha256').update(current, 'utf8').digest('hex');
        if (expectedHash && expectedHash !== currentHash) {
          throw new ProjectError('CONFLICT', 'The file changed since it was read.', { details: { currentHash, path: safe } });
        }
      } else if (expectedHash) {
        throw new ProjectError('CONFLICT', 'The file changed since it was read.', { details: { currentHash: null, path: safe } });
      }
      const verificationId = await validateWrite(safe, content);
      const checkpointPaths = [safe];
      const slideFileMatch = /^slides\/([^/]+)\/(.+)$/.exec(safe);
      if (slideFileMatch && await context.store.exists(`slides/${slideFileMatch[1]}/slide.json`)) {
        checkpointPaths.push(`slides/${slideFileMatch[1]}/slide.json`);
      }
      const checkpoint = await checkpoints.create('write_file', checkpointPaths);
      await context.store.writeTextAtomic(safe, content);
      return { hash: await finishWrite(safe, verificationId), checkpoint };
    });
    return { path: safe, written: true, hash, checkpointId: checkpoint.id, summary: `Wrote ${safe}.` };
    });
  });

  register('edit_file', 'Replace one exact text occurrence in a UTF-8 project file. expectedHash is required and must match the current SHA-256; missing or repeated oldText is rejected. A checkpoint is saved before writing. Errors: CONFLICT, EDIT_NOT_FOUND, EDIT_AMBIGUOUS, INVALID_PATH or WRITE_FORBIDDEN.', schemas.editFileSchema, async ({ path, expectedHash, oldText, newText }) => {
    const safe = normalizeProjectPath(path);
    if (reservedPath(safe)) throw new ProjectError('WRITE_FORBIDDEN', 'This project area cannot be edited through file tools.');
    return pathMutations.run(safe, async () => {
    const { hash, checkpoint } = await withProjectLock(context.store, async () => {
    if (!(await context.store.exists(safe))) {
      throw new ProjectError('CONFLICT', 'The file changed since it was read.', { details: { currentHash: null, path: safe } });
    }
    if (await context.store.fileSize(safe) > 1024 * 1024) {
      throw new ProjectError('FILE_TOO_LARGE', 'File exceeds the 1 MB edit limit.');
    }
    const bytes = Buffer.from(await context.store.readBinary(safe));
    const current = validUtf8(bytes);
    if (current === null) throw new ProjectError('BINARY_FILE', 'Binary files cannot be edited as UTF-8 text.');
    const currentHash = createHash('sha256').update(bytes).digest('hex');
    if (expectedHash !== currentHash) {
      throw new ProjectError('CONFLICT', 'The file changed since it was read.', { details: { currentHash, path: safe } });
    }
    const firstMatch = current.indexOf(oldText);
    if (firstMatch < 0) throw new ProjectError('EDIT_NOT_FOUND', 'The exact oldText was not found in the file.');
    if (current.indexOf(oldText, firstMatch + oldText.length) >= 0) {
      throw new ProjectError('EDIT_AMBIGUOUS', 'The exact oldText occurs more than once; provide a unique fragment.');
    }
    const content = `${current.slice(0, firstMatch)}${newText}${current.slice(firstMatch + oldText.length)}`;
    if (Buffer.byteLength(content, 'utf8') > 1024 * 1024) {
      throw new ProjectError('FILE_TOO_LARGE', 'Edited content exceeds the 1 MB file limit.');
    }
    const verificationId = await validateWrite(safe, content);
    const checkpointPaths = [safe];
    const slideFileMatch = /^slides\/([^/]+)\/(.+)$/.exec(safe);
    if (slideFileMatch && await context.store.exists(`slides/${slideFileMatch[1]}/slide.json`)) {
      checkpointPaths.push(`slides/${slideFileMatch[1]}/slide.json`);
    }
    const checkpoint = await checkpoints.create('edit_file', checkpointPaths);
    await context.store.writeTextAtomic(safe, content);
    return { hash: await finishWrite(safe, verificationId), checkpoint };
    });
    return { path: safe, edited: true, hash, checkpointId: checkpoint.id, summary: `Edited ${safe}.` };
    });
  });

  register('add_asset', 'Import a new bounded PNG, JPEG, WebP, self-contained SVG, MP4 or WebM asset into the project. Content must be base64, its MIME type must match the extension, and existing files are never overwritten. Maximum decoded size: 8 MB for images or 64 MB for video. Errors: ASSET_INVALID, ASSET_TOO_LARGE, ASSET_EXISTS or INVALID_PATH.', schemas.addAssetSchema, async ({ path, mimeType, contentBase64 }) => {
    const safe = normalizeProjectPath(path);
    if (reservedPath(safe)) throw new ProjectError('WRITE_FORBIDDEN', 'This project area cannot be written through file tools.');
    const bytes = Buffer.from(contentBase64, 'base64');
    if (!bytes.length || bytes.toString('base64') !== contentBase64) {
      throw new ProjectError('ASSET_INVALID', 'Asset content must be canonical base64.');
    }
    validateAsset(safe, mimeType, bytes);
    return pathMutations.run(safe, async () => {
    if (await context.store.exists(safe)) {
      throw new ProjectError('ASSET_EXISTS', 'An asset already exists at the requested project path.');
    }
    const checkpoint = await checkpoints.create('add_asset', [safe]);
    await context.store.writeBinaryAtomic(safe, bytes);
    return {
      path: safe,
      mimeType,
      size: bytes.byteLength,
      hash: createHash('sha256').update(bytes).digest('hex'),
      checkpointId: checkpoint.id,
      summary: `Added asset ${safe}.`,
    };
    });
  });

  register('search_files', 'Search project text files for a literal query. Generated, VCS, dependency and internal files are excluded; files above 256 KB are skipped. Scans at most 2,000 files and 2 MB, and returns at most 100 line matches.', searchFilesSchema, async (options) => {
    const result = await searchProjectFiles(context.store, options);
    const { matches } = result;
    return {
      ...result,
      summary: `Found ${matches.length} match${matches.length === 1 ? '' : 'es'} in project text.`,
    };
  });

  register('list_checkpoints', 'List recent bounded authoring checkpoints. Only checkpoint metadata is exposed; file contents are not returned. Errors: INVALID_CHECKPOINT or STORAGE_ERROR.', schemas.listCheckpointsSchema, async ({ limit = 50 }) => {
    const checkpointsList = await checkpoints.list(limit);
    return {
      checkpoints: checkpointsList,
      summary: `Listed ${checkpointsList.length} checkpoints.`,
    };
  });

  register('restore_checkpoint', 'Restore a project checkpoint after explicitly setting confirm to true. The current affected files are checkpointed first so the restore itself can be reversed. Errors: CHECKPOINT_NOT_FOUND, INVALID_CHECKPOINT or INVALID_PATH.', schemas.restoreCheckpointSchema, async ({ checkpointId }) => {
    const result = await checkpoints.restore(checkpointId);
    return {
      checkpoint: result.restored,
      safetyCheckpointId: result.safetyCheckpoint,
      restored: true,
      summary: `Restored checkpoint ${checkpointId}.`,
    };
  });

  register('create_slide', 'Create a text, video, or interactive slide and insert it after an optional slide id. Interactive slides include a JavaScript source, fallback PNG, and validated parameter declarations. Optionally seed a text slide with a layout, or create an imported video slide from existing mediaPath and posterPath assets. Returns the new slide summary. Errors: INVALID_SLIDE or SLIDE_ALREADY_EXISTS.', schemas.slideCreateSchema, async (args) => {
    if ((args.mediaPath === undefined) !== (args.posterPath === undefined)) {
      throw new ProjectError(
        'INVALID_SLIDE',
        'Imported videos require both mediaPath and posterPath.',
      );
    }
    const imported = args.mediaPath && args.posterPath
      ? { mediaPath: args.mediaPath, posterPath: args.posterPath }
      : undefined;
    const slide = await context.slides.create(
      args.type,
      args.title,
      args.afterId,
      args.layout,
      imported,
      args.sectionId,
      args.parameters,
    );
    return { slide, summary: `Created slide ${slide.id}.` };
  });

  register('update_slide', 'Patch editable slide fields: title, notes, depth, caption and sceneClass. Use after reading the slide; sceneClass changes automatically reset video verification. Returns the updated summary. Errors: INVALID_SLIDE or SLIDE_NOT_FOUND.', schemas.slideUpdateSchema, async ({ slideId, ...patch }) => {
    const id = validateSlideId(slideId);
    const clean = patch as SlidePatch;
    await context.slides.preparePatch(id, clean);
    const checkpoint = await checkpoints.create('update_slide', [`slides/${id}/slide.json`]);
    const slide = await context.slides.patch(id, clean);
    return { slide, checkpointId: checkpoint.id, summary: `Updated slide ${slide.id}.` };
  });

  register('duplicate_slide', 'Duplicate a slide and reset verification for duplicated video slides. Use to copy an existing slide. Errors: SLIDE_NOT_FOUND or SLIDE_ALREADY_EXISTS.', schemas.slideIdSchema, async ({ slideId }) => {
    const slide = await context.slides.duplicate(validateSlideId(slideId));
    return { slide, summary: `Duplicated slide as ${slide.id}.` };
  });

  register('reorder_slides', 'Replace slide order with an exact list of every existing slide id. Optional section memberships atomically move slides between sections. Errors: INVALID_ORDER or INVALID_SECTION.', schemas.reorderSchema, async ({ ids, sections }) => {
    await context.slides.prepareReorder(ids, sections);
    await checkpoints.create('reorder_slides', ['slideforge.json']);
    const slides = await context.slides.reorder(ids, sections);
    return { ids: slides, summary: `Reordered ${slides.length} slides.` };
  });

  register('create_section', 'Create an empty presentation section. It is appended after existing sections and never creates another deck.', schemas.sectionCreateSchema, async ({ title }) => {
    const checkpoint = await checkpoints.create('create_section', ['slideforge.json']);
    const section = await context.slides.createSection(title);
    return { section, checkpointId: checkpoint.id, summary: `Created section ${section.title}.` };
  });

  register('update_section', 'Rename a section or update its collapsed navigator state.', schemas.sectionUpdateSchema, async ({ sectionId, ...patch }) => {
    const checkpoint = await checkpoints.create('update_section', ['slideforge.json']);
    const section = await context.slides.updateSection(sectionId, patch);
    return { section, checkpointId: checkpoint.id, summary: `Updated section ${section.title}.` };
  });

  register('delete_section', 'Delete an empty section. Non-empty sections are rejected so slides are never deleted accidentally.', schemas.sectionDeleteSchema, async ({ sectionId, confirm }) => {
    if (!confirm) throw new ProjectError('INVALID_SECTION', 'confirm must be true to delete a section.');
    const checkpoint = await checkpoints.create('delete_section', ['slideforge.json']);
    await context.slides.deleteSection(sectionId);
    return { checkpointId: checkpoint.id, summary: `Deleted section ${sectionId}.` };
  });

  register('reorder_sections', 'Replace section order with each existing section id exactly once.', schemas.sectionOrderSchema, async ({ ids }) => {
    const checkpoint = await checkpoints.create('reorder_sections', ['slideforge.json']);
    const ordered = await context.slides.reorderSections(ids);
    return { ids: ordered, checkpointId: checkpoint.id, summary: `Reordered ${ids.length} sections.` };
  });

  register('update_project_settings', 'Persist presentation settings such as the global video autoplay preference.', schemas.projectSettingsSchema, async ({ videoAutoplay }) => {
    const checkpoint = await checkpoints.create('update_project_settings', ['slideforge.json']);
    const project = await context.project.updatePresentationSettings({ videoAutoplay });
    return {
      manifest: project.manifest,
      checkpointId: checkpoint.id,
      summary: `Updated presentation autoplay=${videoAutoplay}.`,
    };
  });

  register('delete_slide', 'Delete a slide only when confirm is true. Use for explicit destructive removal. Returns deleted=true. Errors: INVALID_REQUEST or SLIDE_NOT_FOUND.', schemas.deleteSchema, async ({ slideId, confirm }) => {
    if (!confirm) throw new ProjectError('INVALID_REQUEST', 'Set confirm to true to delete the slide.');
    const id = validateSlideId(slideId);
    if (!(await context.project.readManifest()).slides.includes(id)) {
      throw new ProjectError('SLIDE_NOT_FOUND', `Slide ${id} does not exist.`);
    }
    const checkpoint = await checkpoints.create(
      'delete_slide',
      ['slideforge.json'],
      [`slides/${id}`],
    );
    await context.queue.cancelSlideJobs(id, context.rootRealPath);
    await context.slides.delete(id);
    context.builds.removeSlide(id);
    return { deleted: true, slideId: id, checkpointId: checkpoint.id, summary: `Deleted slide ${id}.` };
  });

  register('mark_video_verified', 'Mark a video slide verified only when a low-quality render was built from the current named scene file and class. Use only after human or agent review. Returns the slide summary. Errors: INVALID_SLIDE, NOT_RENDERED or stale_render.', schemas.markVerifiedSchema, async ({ slideId, verified }) => {
    const id = validateSlideId(slideId);
    await context.slides.prepareVerification(id, verified);
    const checkpoint = await checkpoints.create('mark_video_verified', [`slides/${id}/slide.json`]);
    const slide = await context.slides.markVideoVerified(id, verified);
    await context.builds.refreshStatuses();
    return { slide, checkpointId: checkpoint.id, summary: `Video slide ${slide.id} verified=${verified}.` };
  });

  register('create_deck', 'Create a new deck in the fixed, empty MCP project root with a deck-wide template and starter files for the chosen engine (beamer or typst). The engine is permanent: decks never mix engines and are never converted. Beamer decks may set latexCompiler (pdflatex, the default, xelatex or lualatex). Then use create_slide, write_file/edit_file, build_slide, render_preview, get_diagnostics and export_pdf. Errors: INVALID_PROJECT when the root already contains a project, ENGINE_UNSUPPORTED.', schemas.createDeckSchema, async ({ title, engine, latexCompiler: compiler, author = '' }) => {
    const fresh = await isNewOrEmptyDirectory(context.rootRealPath);
    const snapshot = await context.project.create(title, author, engine, compiler);
    if (fresh) {
      await trustProject(await directoryTrustKey(context.rootRealPath));
      await recordLocalProject(context.rootRealPath);
    }
    const templateFiles = Object.keys(getEngine(engine).templateFiles);
    return {
      manifest: snapshot.manifest,
      templateFiles,
      slideSourceFile: getEngine(engine).sourceFilename,
      summary: `Created ${getEngine(engine).label} deck "${snapshot.manifest.title}" with ${templateFiles.join(', ')}.`,
    };
  });

  register('export_pdf', 'Export the deck as one PDF handout. Text slides are built (cache-aware) inside the deck template and concatenated, so pages match single-slide builds; video slides are skipped or replaced by a poster/caption placeholder page. Returns a job; waitSeconds 0-60 optionally waits, then reports the output path and page count. Errors: EXPORT_EMPTY, INVALID_REQUEST, TOOLCHAIN_NOT_READY.', schemas.exportPdfSchema, async ({ depthFilter = 'full', videoSlides = 'placeholder', waitSeconds = 0 }) => {
    const job = await context.builds.exportPdf({ depthFilter, videoSlides });
    const final = await waitForJob(context.queue, job, waitSeconds);
    let output: { path: string; pageCount: number; bytes: number } | null = null;
    if (final.status === 'succeeded') {
      const meta = JSON.parse(await context.store.readText('build/export/meta.json')) as { pageCount: number };
      output = { path: 'build/export/handout.pdf', pageCount: meta.pageCount, bytes: (await context.builds.latestExport()).byteLength };
    }
    return {
      job: final,
      output,
      summary: output
        ? `Exported ${output.pageCount}-page PDF to ${output.path}.`
        : `Export job ${final.id} is ${final.status}.`,
    };
  });

  register('build_slide', 'Build one slide using mock or real mode. Returns a job immediately; waitSeconds 0-60 optionally waits for completion. Use after source edits. Errors: SLIDE_NOT_FOUND or INVALID_SLIDE.', schemas.buildSlideSchema, async ({ slideId, force = false, waitSeconds = 0 }) => {
    const job = await context.builds.buildSlide(validateSlideId(slideId), force);
    const final = await waitForJob(context.queue, job, waitSeconds);
    return { job: final, summary: `Build job ${final.id} is ${final.status}.` };
  });

  register('build_all', 'Build every slide using mock or real mode. Returns a job immediately; waitSeconds 0-60 optionally waits for completion. Errors: STORAGE_ERROR or BUILDER_NOT_IMPLEMENTED.', schemas.buildAllSchema, async ({ force = false, waitSeconds = 0 }) => {
    const job = await context.builds.buildAll(force);
    const final = await waitForJob(context.queue, job, waitSeconds);
    return { job: final, summary: `Build-all job ${final.id} is ${final.status}.` };
  });

  register('render_video', 'Render low or high quality for a video slide. High quality is rejected until current source verification. Returns a job immediately; waitSeconds 0-60 optionally waits. Errors: not_verified, INVALID_SLIDE or NOT_RENDERED.', schemas.renderVideoSchema, async ({ slideId, quality, waitSeconds = 0 }) => {
    const job = await context.builds.renderVideo(validateSlideId(slideId), quality);
    const final = await waitForJob(context.queue, job, waitSeconds);
    return { job: final, summary: `Video render job ${final.id} is ${final.status}.` };
  });

  register('render_preview', 'Render existing real build output as MCP image content. Text previews select one PDF page; video previews return 1-3 representative frames. Interactive Canvas and WebGL slides run in a script-only opaque iframe with a network-blocking CSP; WebGL uses the locally bundled Three.js modules. Preview results include validated parameter values and bounded JavaScript errors. Mock output, stale/missing builds and failed builds are rejected. Input limit: 32 MB PDF or 64 MB video; PDF stages are limited to 10 seconds each, FFmpeg operations to 15 seconds, and interactive rendering to 5 seconds.', schemas.renderPreviewSchema, async ({ slideId, page = 1, frameCount = 3, parameters }) => {
    const id = validateSlideId(slideId);
    const slide = await context.project.readSlide(id);
    let images;
    let outputVersion: string;
    let builtAt: string | null = null;
    let quality: string | null = null;
    let previewParameters: Record<string, number | boolean | string> | undefined;
    let javascriptErrors: string[] | undefined;
    let usedFallback: boolean | undefined;
    if (slide.type === 'interactive') {
      const source = await context.store.readText(`slides/${id}/${slide.script}`);
      const fallback = await context.store.readBinary(`slides/${id}/${slide.fallback}`);
      const preview = await renderInteractivePreview(
        source,
        slide.parameters,
        parameters,
        fallback,
        slide.renderer ?? 'canvas',
      );
      images = [preview.frame];
      previewParameters = preview.parameters;
      javascriptErrors = preview.errors;
      usedFallback = preview.usedFallback;
      outputVersion = createHash('sha256')
        .update(source, 'utf8')
        .update(JSON.stringify(preview.parameters), 'utf8')
        .digest('hex');
    } else {
      if (parameters) {
        throw new ProjectError(
          'INVALID_REQUEST',
          'Parameter values are supported only for interactive slide previews.',
        );
      }
      const artifact = await context.builds.previewArtifact(id);
      outputVersion = artifact.inputHash;
      builtAt = artifact.builtAt;
      quality = artifact.slide.type === 'video' ? artifact.quality : null;
      if (artifact.slide.type === 'text') {
        if (!artifact.output) throw new ProjectError('OUTPUT_MISSING', 'The built PDF output is unavailable.');
        images = [await renderTextPreview(artifact.output, page)];
      } else {
        if (!artifact.videoPath) throw new ProjectError('OUTPUT_MISSING', 'The built video output is unavailable.');
        images = await renderVideoPreview(
          artifact.videoPath,
          context.toolchain.ffmpeg.path,
          frameCount,
        );
      }
    }
    const firstImage = images[0];
    if (!firstImage) throw new ProjectError('PREVIEW_FAILED', 'No preview image was produced.');
    return {
      slideId: id,
      type: slide.type,
      outputVersion,
      builtAt,
      quality,
      page: slide.type === 'text' ? page : null,
      dimensions: { width: firstImage.width, height: firstImage.height },
      frames: images.map(({ timestamp, width, height }) => ({ timestamp, width, height })),
      images: images.map(({ data, mimeType }) => ({ data, mimeType })),
      ...(previewParameters ? { parameters: previewParameters } : {}),
      ...(javascriptErrors ? { javascriptErrors } : {}),
      ...(usedFallback === undefined ? {} : { usedFallback }),
      summary: javascriptErrors?.length
        ? `${previewSummary(slide, page, images.length)} Used fallback.png. JavaScript error: ${javascriptErrors[0]}`
        : previewSummary(slide, page, images.length),
    };
  });

  register('get_diagnostics', 'Get structured project or slide diagnostics with severity, source file, line/column and a short source excerpt when available. Mock mode explicitly reports that source validation is unsupported. Use get_job for bounded raw logs. Errors: SLIDE_NOT_FOUND or INVALID_SLIDE.', schemas.diagnosticsSchema, async ({ slideId }) => {
    const id = slideId ? validateSlideId(slideId) : undefined;
    if (id) await context.project.readSlide(id);
    const diagnostics = context.builds.diagnosticsFor(id);
    return {
      diagnostics,
      validationAvailable: context.builderMode === 'real',
      summary: `Found ${diagnostics.length} diagnostics.`,
    };
  });

  register('get_job', 'Get job status, progress and the last 50 log lines. Use to inspect or finish a build started without waiting. Errors: JOB_NOT_FOUND.', schemas.jobIdSchema, async ({ jobId }) => {
    const job = context.queue.get(jobId);
    if (!job) throw new ProjectError('JOB_NOT_FOUND', 'The requested job does not exist.');
    return { job, logs: context.queue.logsFor(jobId, 50), summary: `Job ${jobId} is ${job.status}.` };
  });

  register('list_jobs', 'List all jobs, newest first, with status and progress. Use to find recent builds or renders. No required inputs.', schemas.emptySchema, async () => {
    const jobs = context.queue.list();
    return { jobs, summary: `Listed ${jobs.length} jobs.` };
  });

  register('cancel_job', 'Cancel a queued or running job. Use to stop unwanted work. Returns the cancellation state. Errors: JOB_NOT_FOUND.', schemas.jobIdSchema, async ({ jobId }) => {
    const job = context.queue.cancel(jobId);
    if (!job) throw new ProjectError('JOB_NOT_FOUND', 'The requested job does not exist.');
    return { job, summary: `Job ${jobId} is ${job.status}.` };
  });

  if (options.terminal?.enabled) {
    register(
      'terminal_run',
      'Run one non-interactive Bash command from a project-root working directory. Commands run with the MCP server user permissions and can access files outside the project; this is not a sandbox. Enable only for trusted MCP clients. Each call starts a fresh process, with a 60-second maximum and bounded output.',
      schemas.terminalRunSchema,
      async ({ command, cwd, timeoutMs }) => {
        const result = await runTerminalCommand(
          context.rootPath,
          command,
          cwd,
          timeoutMs,
          options.terminal?.bashPath,
        );
        return {
          ...result,
          summary: `Bash command completed in ${result.cwd}.`,
        };
      },
    );
  }

  return {
    server,
    queue,
    close: async () => {
      await context.queue.close();
      await server.close();
    },
  };
}
