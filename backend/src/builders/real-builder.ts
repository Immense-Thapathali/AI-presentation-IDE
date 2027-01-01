import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { relativizeSyncTex } from '../core/synctex.js';
import { PDFDocument } from 'pdf-lib';
import { basename, delimiter, extname, join, parse, relative, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { ProjectError } from '../core/errors.js';
import type { JobExecutionContext } from '../core/job-queue.js';
import type { JobQuality, LatexCompiler, TextSlide, VideoSlide } from '../core/model.js';
import { latexCompilerNotReady } from '../engines/beamer.js';
import type { ProjectStore } from '../core/project-store.js';
import {
  createTemporaryDirectory,
  ensureTemporaryDirectory,
  findTemporaryFiles,
  readTemporaryFile,
  removeTemporaryDirectory,
  resolveRealPath,
  writeTemporaryFile,
} from '../core/node-file-system.js';
import type { SlideEngine } from '../engines/types.js';
import { typstPackagePath } from '../server/toolchain.js';

const LATEX_TIMEOUT_MS = 120_000;
const FIGURE_TIMEOUT_MS = 120_000;
const MANIM_TIMEOUT_MS = 300_000;
const FFMPEG_TIMEOUT_MS = 120_000;

export interface RealBuilderTools {
  python: string;
  manim: string;
  /** pdflatex; also compiles TikZ figures for every deck. */
  latex: string;
  latexCompilers: Record<LatexCompiler, string | null>;
  latexCompilerErrors: Partial<Record<LatexCompiler, string>>;
  ffmpeg: string;
  /** Null when Typst is not installed or unhealthy; only Typst decks require it. */
  typst: string | null;
  typstError?: string | null;
}

interface ToolStatusLike {
  state: 'ready' | 'missing' | 'broken';
  path: string | null;
  error: string | null;
}

export function requireRealBuilderTools(tools: {
  python: ToolStatusLike;
  manim: ToolStatusLike;
  latex: ToolStatusLike;
  ffmpeg: ToolStatusLike;
  typst?: ToolStatusLike;
  latexCompilers?: Partial<Record<LatexCompiler, ToolStatusLike>>;
}): RealBuilderTools {
  const required = [
    ['Python', tools.python],
    ['Manim', tools.manim],
    ['LaTeX', tools.latex],
    ['FFmpeg', tools.ffmpeg],
  ] as const;
  const unavailable = required.find(([, tool]) => tool.state !== 'ready' || !tool.path);
  if (unavailable) {
    throw new ProjectError(
      'TOOLCHAIN_NOT_READY',
      `${unavailable[0]} is not ready: ${unavailable[1].error ?? 'no executable path was reported'}`,
    );
  }
  const latexCompilers: Record<LatexCompiler, string | null> = {
    pdflatex: requiredPath(tools.latex),
    xelatex: null,
    lualatex: null,
  };
  const latexCompilerErrors: Partial<Record<LatexCompiler, string>> = {};
  for (const compiler of ['xelatex', 'lualatex'] as const) {
    const tool = tools.latexCompilers?.[compiler];
    if (tool?.state === 'ready' && tool.path) latexCompilers[compiler] = tool.path;
    else latexCompilerErrors[compiler] = tool?.error ?? `${compiler} status was not reported.`;
  }
  return {
    python: requiredPath(tools.python),
    manim: requiredPath(tools.manim),
    latex: requiredPath(tools.latex),
    latexCompilers,
    latexCompilerErrors,
    ffmpeg: requiredPath(tools.ffmpeg),
    typst: tools.typst?.state === 'ready' && tools.typst.path ? tools.typst.path : null,
    typstError: tools.typst?.state === 'ready' ? null : tools.typst?.error ?? 'Typst status was not reported.',
  };
}

export interface RealBuildMetadata {
  inputHash: string;
  builderMode: 'real';
  builtAt: string;
  pageCount: number | null;
  quality?: JobQuality;
  /** Ties slide.synctex.gz to this build. */
  synctexHash?: string;
}

export class RealBuilder {
  constructor(
    private readonly store: ProjectStore,
    private readonly tools: RealBuilderTools,
  ) {}

  async buildText(
    slide: TextSlide,
    inputHash: string,
    context: JobExecutionContext,
    engine: SlideEngine,
    latexCompiler: LatexCompiler = 'pdflatex',
    hidePageNumbers = false,
  ): Promise<RealBuildMetadata> {
    if (engine.id === 'beamer' && !this.tools.latexCompilers[latexCompiler]) {
      throw latexCompilerNotReady(latexCompiler, this.tools.latexCompilerErrors[latexCompiler]);
    }
    if (engine.id === 'typst' && !this.tools.typst) {
      throw new ProjectError('TOOLCHAIN_NOT_READY', `Typst is not ready: ${this.tools.typstError ?? 'not installed'}`);
    }
    const workspace = await createTemporaryDirectory(`slideforge-real-${engine.id}-`);
    const slideDirectory = `slides/${slide.id}`;
    const workspaceSlide = join(workspace, ...slideDirectory.split('/'));
    const outputDirectory = join(workspaceSlide, 'build');

    try {
      await this.copyInputs(workspace, slideDirectory, true);
      await this.prepareFigures(workspace, slideDirectory, outputDirectory, context);
      const wrapper = engine.createWrapper(slide, { hidePageNumbers });
      const wrapperPath = join(outputDirectory, wrapper.filename);
      await writeTemporaryFile(wrapperPath, Buffer.from(wrapper.contents, 'utf8'));
      context.log('stdout', `Compiling ${engine.label} source for ${slide.id} with ${engine.id === 'typst' ? 'typst' : latexCompiler}.`);
      context.setProgress(0.35);
      const pdfPath = await engine.compile({
        slide,
        workspace,
        wrapperPath,
        outputDirectory,
        latexCompiler,
        tools: {
          latexCompilers: this.tools.latexCompilers,
          typst: this.tools.typst,
          typstPackagePath: this.tools.typst ? typstPackagePath(this.tools.typst) : null,
        },
        run: (executable, args, label, env) => runProcess(
          executable,
          args,
          workspace,
          { ...this.environment(workspace), ...env },
          context,
          LATEX_TIMEOUT_MS,
          label,
        ),
      });
      const pdfBytes = await readTemporaryFile(pdfPath);
      const pdf = await PDFDocument.load(pdfBytes);
      if (pdf.getPageCount() < 1) throw new Error(`${engine.label} produced an empty PDF for ${slide.id}.`);
      await this.persistGeneratedFigures(slide.id, join(outputDirectory, 'figures'));
      const metadata: RealBuildMetadata = {
        inputHash,
        builderMode: 'real',
        builtAt: new Date().toISOString(),
        pageCount: pdf.getPageCount(),
      };
      await this.store.writeBinaryAtomic(`slides/${slide.id}/build/slide.pdf`, pdfBytes);
      if (engine.sourceMapFilename) {
        try {
          const sourceMap = relativizeSyncTex(
            await readTemporaryFile(join(outputDirectory, engine.sourceMapFilename)),
            [workspace, await resolveRealPath(workspace)],
          );
          await this.store.writeBinaryAtomic(`slides/${slide.id}/build/slide.synctex.gz`, sourceMap);
          metadata.synctexHash = createHash('sha256').update(sourceMap).digest('hex');
        } catch (error) {
          // The PDF is good; only click-to-source is lost.
          context.log('stderr', `No source map for ${slide.id}: ${error instanceof Error ? error.message : 'unreadable'}`);
        }
      }
      context.setProgress(1);
      return metadata;
    } finally {
      await removeTemporaryDirectory(workspace);
    }
  }

  async buildVideo(
    slide: VideoSlide,
    quality: JobQuality,
    inputHash: string,
    context: JobExecutionContext,
  ): Promise<RealBuildMetadata> {
    const workspace = await createTemporaryDirectory('slideforge-real-manim-');
    const slideDirectory = `slides/${slide.id}`;
    const workspaceSlide = join(workspace, ...slideDirectory.split('/'));
    const scenePath = join(workspaceSlide, slide.scene);
    const mediaDirectory = join(workspace, 'media');

    try {
      await this.copyInputs(workspace, slideDirectory, false);
      context.log('stdout', `Rendering ${slide.sceneClass} at ${quality} quality.`);
      context.setProgress(0.1);
      await runProcess(
        this.tools.manim,
        [
          quality === 'high' ? '-qk' : '-ql',
          '--disable_caching',
          '--media_dir',
          relativeToolPath(workspace, mediaDirectory),
          relativeToolPath(workspace, scenePath),
          slide.sceneClass,
        ],
        workspace,
        this.environment(workspace),
        context,
        MANIM_TIMEOUT_MS,
        'Manim',
      );
      const videos = await findTemporaryFiles(mediaDirectory, '.mp4');
      if (videos.length !== 1) {
        throw new Error(`Expected Manim to produce one MP4 for ${slide.id}, found ${videos.length}.`);
      }
      context.setProgress(0.8);
      const posterPath = join(workspace, 'poster.png');
      const dimensions = quality === 'high' ? 1280 : 640;
      await runProcess(
        this.tools.ffmpeg,
        [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          videos[0]!,
          '-frames:v',
          '1',
          '-vf',
          `scale=${dimensions}:-2,thumbnail=120`,
          posterPath,
        ],
        workspace,
        this.environment(workspace),
        context,
        FFMPEG_TIMEOUT_MS,
        'FFmpeg poster generation',
      );
      const videoContents = await readTemporaryFile(videos[0]!);
      const posterContents = await readTemporaryFile(posterPath);
      if (!videoContents.length || !posterContents.length) {
        throw new Error(`Real video build for ${slide.id} produced an empty artifact.`);
      }
      await this.store.writeBinaryAtomic(
        `slides/${slide.id}/build/scene.${quality}.mp4`,
        videoContents,
      );
      await this.store.writeBinaryAtomic(
        `slides/${slide.id}/build/poster.png`,
        posterContents,
      );
      context.setProgress(1);
      return {
        inputHash,
        builderMode: 'real',
        builtAt: new Date().toISOString(),
        pageCount: null,
        quality,
      };
    } finally {
      await removeTemporaryDirectory(workspace);
    }
  }

  private async prepareFigures(
    workspace: string,
    slideDirectory: string,
    outputDirectory: string,
    context: JobExecutionContext,
  ): Promise<void> {
    const figuresDirectory = `${slideDirectory}/figures`;
    const outputFigures = join(outputDirectory, 'figures');
    await ensureTemporaryDirectory(outputFigures);
    if (!(await this.store.exists(figuresDirectory))) return;
    const files = await this.store.listFiles(figuresDirectory);
    let generated = 0;

    for (const relativePath of files) {
      if (context.signal.aborted) throw abortError();
      const sourcePath = `${figuresDirectory}/${relativePath}`;
      const extension = extname(relativePath).toLowerCase();
      const figureName = parse(relativePath).name;
      if (extension === '.py') {
        const outputPath = join(outputFigures, `${figureName}.png`);
        await runProcess(
          this.tools.python,
          ['-I', join(workspace, ...sourcePath.split('/'))],
          workspace,
          { ...this.environment(workspace), FIG_OUT: outputPath },
          context,
          FIGURE_TIMEOUT_MS,
          `Figure ${basename(relativePath)}`,
        );
        generated += 1;
      } else if (extension === '.tex') {
        const source = await this.store.readText(sourcePath);
        const wrapper = [
          '\\documentclass[tikz,border=2pt]{standalone}',
          '\\usepackage{tikz}',
          '\\usepackage{pgfplots}',
          '\\usepackage{xcolor}',
          '\\usepackage{amsmath}',
          '\\pgfplotsset{compat=1.18}',
          '\\begin{document}',
          source,
          '\\end{document}',
          '',
        ].join('\n');
        const wrapperPath = join(outputFigures, `${figureName}.tex`);
        await writeTemporaryFile(wrapperPath, Buffer.from(wrapper, 'utf8'));
        await runProcess(
          this.tools.latex,
          [
            '-no-shell-escape',
            '-interaction=nonstopmode',
            '-halt-on-error',
            '-file-line-error',
            `-output-directory=${relativeToolPath(workspace, outputFigures)}`,
            relativeToolPath(workspace, wrapperPath),
          ],
          workspace,
          this.environment(workspace),
          context,
          LATEX_TIMEOUT_MS,
          `TeX figure ${basename(relativePath)}`,
        );
        generated += 1;
      } else if (['.pdf', '.png', '.jpg', '.jpeg'].includes(extension)) {
        await writeTemporaryFile(
          join(outputFigures, basename(relativePath)),
          await this.store.readBinary(sourcePath),
        );
      }
    }

    if (generated > 0) {
      context.setProgress(0.25);
      context.log('stdout', `Prepared ${generated} source figure(s) for ${slideDirectory}.`);
    }
  }

  private async copyInputs(
    workspace: string,
    slideDirectory: string,
    includeTemplate: boolean,
  ): Promise<void> {
    const directories = includeTemplate
      ? ['template', slideDirectory]
      : [slideDirectory];
    if (includeTemplate && await this.store.exists('assets')) directories.push('assets');
    for (const directory of directories) {
      for (const relativePath of await this.store.listFiles(directory)) {
        if (directory === slideDirectory && relativePath.startsWith('build/')) continue;
        const sourcePath = `${directory}/${relativePath}`;
        await writeTemporaryFile(
          join(workspace, ...sourcePath.split('/')),
          await this.store.readBinary(sourcePath),
        );
      }
    }
  }

  private async persistGeneratedFigures(slideId: string, outputDirectory: string): Promise<void> {
    const outputs = [
      ...await findTemporaryFiles(outputDirectory, '.pdf'),
      ...await findTemporaryFiles(outputDirectory, '.png'),
      ...await findTemporaryFiles(outputDirectory, '.jpg'),
      ...await findTemporaryFiles(outputDirectory, '.jpeg'),
    ];
    for (const output of outputs) {
      await this.store.writeBinaryAtomic(
        `slides/${slideId}/build/figures/${basename(output)}`,
        await readTemporaryFile(output),
      );
    }
  }

  private environment(workspace: string): NodeJS.ProcessEnv {
    const texDirectory = this.tools.latex.replace(/[\\/][^\\/]+$/, '');
    const pythonDirectory = this.tools.python.replace(/[\\/][^\\/]+$/, '');
    const ffmpegDirectory = this.tools.ffmpeg.replace(/[\\/][^\\/]+$/, '');
    const systemRoot = process.env.SystemRoot ?? process.env.WINDIR;
    const userData = join(workspace, 'user-data');
    const environment: NodeJS.ProcessEnv = {};
    for (const name of [
      'SystemRoot',
      'WINDIR',
      'ComSpec',
      'TEMP',
      'TMP',
      'USERPROFILE',
      'HOMEDRIVE',
      'HOMEPATH',
      'APPDATA',
      'LOCALAPPDATA',
      'PROGRAMDATA',
      'ALLUSERSPROFILE',
      'SystemDrive',
      'OS',
      'PROCESSOR_ARCHITECTURE',
      'PROCESSOR_LEVEL',
      'PROCESSOR_REVISION',
      'NUMBER_OF_PROCESSORS',
    ]) {
      if (process.env[name]) environment[name] = process.env[name];
    }
    return {
      ...environment,
      SystemRoot: systemRoot,
      WINDIR: systemRoot,
      PATH: [
        pythonDirectory,
        texDirectory,
        ffmpegDirectory,
        ...(systemRoot ? [join(systemRoot, 'System32'), systemRoot] : []),
      ].join(delimiter),
      HOME: workspace,
      APPDATA: join(userData, 'AppData', 'Roaming'),
      LOCALAPPDATA: join(userData, 'AppData', 'Local'),
      TEMP: process.env.TEMP ?? workspace,
      TMP: process.env.TMP ?? workspace,
      MPLCONFIGDIR: join(userData, 'matplotlib'),
      MANIM_CONFIG_DIR: join(userData, 'manim'),
      PYTHONNOUSERSITE: '1',
      openin_any: 'p',
      openout_any: 'p',
    };
  }
}

async function runProcess(
  executable: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  context: JobExecutionContext,
  timeoutMs: number,
  label: string,
): Promise<void> {
  if (context.signal.aborted) throw abortError();

  await new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Own process group, so termination also reaches grandchildren.
      detached: process.platform !== 'win32',
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const capture = (stream: Readable, name: 'stdout' | 'stderr'): void => {
      let pending = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        if (name === 'stdout') stdout = `${stdout}${chunk}`.slice(-32_768);
        else stderr = `${stderr}${chunk}`.slice(-32_768);
        pending += chunk;
        const lines = pending.split(/\r?\n/);
        pending = lines.pop() ?? '';
        for (const line of lines) if (line) context.log(name, line);
        pending = pending.slice(-16_384);
      });
      stream.on('end', () => {
        if (pending) context.log(name, pending);
      });
    };
    capture(child.stdout, 'stdout');
    capture(child.stderr, 'stderr');

    let killFallback: NodeJS.Timeout | undefined;
    const terminate = (): void => {
      if (process.platform === 'win32' && child.pid !== undefined) {
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
        killer.once('error', () => child.kill());
        killFallback = setTimeout(() => child.kill(), 2_000);
        killFallback.unref();
      } else if (child.pid !== undefined) {
        const group = -child.pid;
        const signalGroup = (signal: NodeJS.Signals): void => {
          try {
            process.kill(group, signal);
          } catch {
            // The group has already exited.
          }
        };
        signalGroup('SIGTERM');
        // Not cleared on close: a grandchild can ignore SIGTERM and outlive the leader.
        setTimeout(() => signalGroup('SIGKILL'), 2_000).unref();
      }
    };
    const onAbort = (): void => terminate();
    const timeout = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);
    timeout.unref();
    context.signal.addEventListener('abort', onAbort, { once: true });

    child.once('error', (error) => {
      clearTimeout(timeout);
      if (killFallback) clearTimeout(killFallback);
      context.signal.removeEventListener('abort', onAbort);
      reject(error);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timeout);
      if (killFallback) clearTimeout(killFallback);
      context.signal.removeEventListener('abort', onAbort);
      if (context.signal.aborted) reject(abortError());
      else if (timedOut) reject(new Error(`${label} exceeded its ${timeoutMs / 1000}s timeout.`));
      else if (code !== 0) {
        const details = (stderr || stdout).trim();
        reject(new Error(
          `${label} exited with ${code === null ? signal ?? 'no status' : `code ${code}`}.${details ? `\n${details}` : ''}`,
        ));
      } else {
        resolve();
      }
    });
  });
}

function abortError(): Error {
  const error = new Error('Build was cancelled.');
  error.name = 'AbortError';
  return error;
}

function relativeToolPath(root: string, target: string): string {
  return relative(root, target).split(sep).join('/');
}

function requiredPath(tool: ToolStatusLike): string {
  if (tool.state !== 'ready' || !tool.path) {
    throw new ProjectError('TOOLCHAIN_NOT_READY', tool.error ?? 'A required tool is not ready.');
  }
  return tool.path;
}
