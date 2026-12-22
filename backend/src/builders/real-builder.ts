import { createDiagnostic } from '../core/diagnostic-store.js';
import type { Diagnostic, TextSlide } from '../core/model.js';
import type { ProjectStore } from '../core/project-store.js';
import { TemplateService } from '../core/template-service.js';
import {
  createTemporaryDirectory,
  makeTemporaryDirectoryRecursive,
  readTemporaryFileIfExists,
  removeTemporaryDirectory,
  temporaryFileExists,
  writeTemporaryFileRecursive,
} from '../core/node-file-system.js';
import { PDFDocument } from 'pdf-lib';
import { FigureBuilder } from './figure-builder.js';
import { lintLatexSource, runChktex, runRuff } from './lint.js';
import { parseLatexLog } from './log-parsers.js';
import { runProcess } from './process-runner.js';

export interface RealBuilderToolchain {
  pdflatexPath: string | null;
  latexmkPath: string | null;
  chktexPath: string | null;
  pdftoppmPath: string | null;
  pythonPath: string | null;
  ruffPath: string | null;
}

export interface RealBuildMetadata {
  inputHash: string;
  builderMode: 'real';
  builtAt: string;
  pageCount: number | null;
}

export interface RealBuildOutcome {
  metadata: RealBuildMetadata;
  diagnostics: Diagnostic[];
}

export class BuildDiagnosticsError extends Error {
  constructor(message: string, readonly diagnostics: Diagnostic[]) {
    super(message);
    this.name = 'BuildDiagnosticsError';
  }
}

const COMPILE_TIMEOUT_MS = 60_000;
const THUMBNAIL_TIMEOUT_MS = 30_000;
const LINT_TIMEOUT_MS = 10_000;

function abortError(): Error {
  const error = new Error('Build was cancelled.');
  error.name = 'AbortError';
  return error;
}

export class RealBuilder {
  private readonly templates = new TemplateService();
  private readonly figures: FigureBuilder;

  constructor(private readonly store: ProjectStore) {
    this.figures = new FigureBuilder(store);
  }

  async buildText(
    slide: TextSlide,
    inputHash: string,
    toolchain: RealBuilderToolchain,
    log: (line: string) => void,
    signal: AbortSignal,
  ): Promise<RealBuildOutcome> {
    if (!toolchain.pdflatexPath) {
      throw new BuildDiagnosticsError(
        'Real builder mode requires pdflatex, which was not found on PATH.',
        [createDiagnostic('error', 'toolchain', 'pdflatex was not found; install TeX Live or switch to mock mode.', {
          slideId: slide.id,
        })],
      );
    }

    const slideDirectory = `slides/${slide.id}`;
    const sourcePath = `${slideDirectory}/${slide.source}`;
    const source = await this.store.readText(sourcePath);

    const figureReport = await this.figures.buildAll(
      slide.id,
      { pdflatexPath: toolchain.pdflatexPath, pythonPath: toolchain.pythonPath },
      log,
      signal,
    );
    if (signal.aborted) throw abortError();

    const lintDiagnostics = await this.lint(slide, source, toolchain, figureReport.availableFigures, signal);

    const wrapper = this.templates.createTextWrapper(slide);
    await this.store.writeTextAtomic(`${slideDirectory}/build/_wrapper.tex`, wrapper);

    const temporaryDirectory = await createTemporaryDirectory('slideforge-build-');
    try {
      await this.mirrorInputs(slide, slideDirectory, temporaryDirectory, figureReport.availableFigures);
      await writeTemporaryFileRecursive(`${temporaryDirectory}/wrapper.tex`, wrapper);
      const buildDirectory = `${temporaryDirectory}/out`;
      await makeTemporaryDirectoryRecursive(buildDirectory);

      log(`Compiling ${slide.id} with ${toolchain.latexmkPath ? 'latexmk' : 'pdflatex'}.`);
      const result = toolchain.latexmkPath
        ? await runProcess(toolchain.latexmkPath, [
          '-pdf',
          '-interaction=nonstopmode',
          '-file-line-error',
          '-halt-on-error',
          '-no-shell-escape',
          '-silent',
          `-output-directory=${buildDirectory}`,
          'wrapper.tex',
        ], { cwd: temporaryDirectory, timeoutMs: COMPILE_TIMEOUT_MS, signal })
        : await runProcess(toolchain.pdflatexPath, [
          '-interaction=nonstopmode',
          '-file-line-error',
          '-halt-on-error',
          '-no-shell-escape',
          `-output-directory=${buildDirectory}`,
          'wrapper.tex',
        ], { cwd: temporaryDirectory, timeoutMs: COMPILE_TIMEOUT_MS, signal });

      const pdfPath = `${buildDirectory}/wrapper.pdf`;
      const pdfExists = await temporaryFileExists(pdfPath);
      if (result.code !== 0 || !pdfExists) {
        const logContents = await readTemporaryFileIfExists(`${buildDirectory}/wrapper.log`);
        const logText = (logContents ?? Buffer.from(`${result.stdout}\n${result.stderr}`)).toString('utf8');
        const diagnostics = parseLatexLog(logText, slide.id);
        const combined = [...figureReport.diagnostics, ...lintDiagnostics, ...diagnostics];
        throw new BuildDiagnosticsError(
          diagnostics[0]?.message ??
            (result.timedOut
              ? `LaTeX compilation for ${slide.id} timed out.`
              : `LaTeX compilation failed for ${slide.id}.`),
          combined,
        );
      }

      const pdfBytes = await readTemporaryFileIfExists(pdfPath);
      if (!pdfBytes) {
        throw new BuildDiagnosticsError(`LaTeX produced no PDF for ${slide.id}.`, [
          ...figureReport.diagnostics,
          ...lintDiagnostics,
        ]);
      }
      const document = await PDFDocument.load(pdfBytes, { updateMetadata: false });
      const pageCount = document.getPageCount();
      await this.store.writeBinaryAtomic(`${slideDirectory}/build/slide.pdf`, pdfBytes);

      if (toolchain.pdftoppmPath) {
        await this.writeThumbnails(toolchain.pdftoppmPath, pdfPath, buildDirectory, slideDirectory, signal);
      }

      return {
        metadata: {
          inputHash,
          builderMode: 'real',
          builtAt: new Date().toISOString(),
          pageCount,
        },
        diagnostics: [...figureReport.diagnostics, ...lintDiagnostics],
      };
    } finally {
      await removeTemporaryDirectory(temporaryDirectory);
    }
  }

  private async lint(
    slide: TextSlide,
    source: string,
    toolchain: RealBuilderToolchain,
    availableFigures: ReadonlySet<string>,
    signal: AbortSignal,
  ): Promise<Diagnostic[]> {
    const slideDirectory = `slides/${slide.id}`;
    const sourcePath = `${slideDirectory}/${slide.source}`;
    const availableInputs = new Set(
      (await this.store.listFiles(slideDirectory)).filter((path) => !path.startsWith('build/')),
    );

    const diagnostics = [
      ...lintLatexSource(source, slide.id, sourcePath, { availableFigures, availableInputs }),
    ];

    if (slide.override) {
      const overridePath = `${slideDirectory}/${slide.override}`;
      const overrideSource = await this.store.readText(overridePath);
      diagnostics.push(...lintLatexSource(overrideSource, slide.id, overridePath, {
        availableFigures,
        availableInputs,
      }));
    }

    if (toolchain.chktexPath && !signal.aborted) {
      const temporaryDirectory = await createTemporaryDirectory('slideforge-lint-');
      try {
        const temporaryFile = `${temporaryDirectory}/${slide.source}`;
        await writeTemporaryFileRecursive(temporaryFile, source);
        diagnostics.push(
          ...await runChktex(toolchain.chktexPath, temporaryFile, slide.id, sourcePath, LINT_TIMEOUT_MS),
        );
      } finally {
        await removeTemporaryDirectory(temporaryDirectory);
      }
    }

    if (toolchain.ruffPath && !signal.aborted) {
      const figuresDirectory = `${slideDirectory}/figures`;
      if (await this.store.exists(figuresDirectory)) {
        for (const relativePath of await this.store.listFiles(figuresDirectory)) {
          if (!relativePath.endsWith('.py')) continue;
          const figureSourcePath = `${figuresDirectory}/${relativePath}`;
          const temporaryDirectory = await createTemporaryDirectory('slideforge-lint-');
          try {
            const temporaryFile = `${temporaryDirectory}/${relativePath}`;
            await writeTemporaryFileRecursive(temporaryFile, await this.store.readText(figureSourcePath));
            diagnostics.push(
              ...await runRuff(toolchain.ruffPath, temporaryFile, slide.id, figureSourcePath, LINT_TIMEOUT_MS),
            );
          } finally {
            await removeTemporaryDirectory(temporaryDirectory);
          }
        }
      }
    }

    return diagnostics;
  }

  private async mirrorInputs(
    slide: TextSlide,
    slideDirectory: string,
    temporaryDirectory: string,
    availableFigures: ReadonlySet<string>,
  ): Promise<void> {
    for (const relativePath of await this.store.listFiles('template')) {
      const path = `template/${relativePath}`;
      await writeTemporaryFileRecursive(`${temporaryDirectory}/${path}`, await this.store.readText(path));
    }
    for (const relativePath of await this.store.listFiles(slideDirectory)) {
      if (relativePath === 'build' || relativePath.startsWith('build/')) continue;
      if (relativePath.startsWith('figures/')) continue;
      const path = `${slideDirectory}/${relativePath}`;
      await writeTemporaryFileRecursive(`${temporaryDirectory}/${path}`, await this.store.readBinary(path));
    }
    for (const name of availableFigures) {
      for (const extension of ['pdf', 'png']) {
        const path = `${slideDirectory}/build/figures/${name}.${extension}`;
        if (await this.store.exists(path)) {
          await writeTemporaryFileRecursive(`${temporaryDirectory}/${path}`, await this.store.readBinary(path));
        }
      }
    }
  }

  private async writeThumbnails(
    pdftoppmPath: string,
    pdfPath: string,
    buildDirectory: string,
    slideDirectory: string,
    signal: AbortSignal,
  ): Promise<void> {
    const prefix = `${buildDirectory}/page`;
    const result = await runProcess(
      pdftoppmPath,
      ['-png', '-r', '110', pdfPath, prefix],
      { cwd: buildDirectory, timeoutMs: THUMBNAIL_TIMEOUT_MS, signal },
    );
    if (result.code !== 0) return;

    let pageIndex = 1;
    while (true) {
      const candidates = [
        `${prefix}-${String(pageIndex)}.png`,
        `${prefix}-${String(pageIndex).padStart(2, '0')}.png`,
        pageIndex === 1 ? `${prefix}.png` : null,
      ].filter((candidate): candidate is string => candidate !== null);
      const found = await Promise.all(candidates.map((candidate) => temporaryFileExists(candidate)));
      const foundIndex = found.findIndex(Boolean);
      if (foundIndex === -1) break;
      const bytes = await readTemporaryFileIfExists(candidates[foundIndex] as string);
      if (bytes) {
        await this.store.writeBinaryAtomic(
          `${slideDirectory}/build/thumbnails/page-${String(pageIndex)}.png`,
          bytes,
        );
      }
      pageIndex += 1;
    }
  }
}
