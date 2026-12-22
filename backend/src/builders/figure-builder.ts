import { join } from 'node:path';
import { createDiagnostic } from '../core/diagnostic-store.js';
import { hashInputs } from '../core/hash-service.js';
import type { Diagnostic } from '../core/model.js';
import type { ProjectStore } from '../core/project-store.js';
import {
  createTemporaryDirectory,
  readTemporaryFileIfExists,
  removeTemporaryDirectory,
  temporaryFileExists,
  writeTemporaryFileRecursive,
} from '../core/node-file-system.js';
import { parseLatexLog, parsePythonTraceback } from './log-parsers.js';
import { runProcess } from './process-runner.js';

export interface FigureToolchain {
  pdflatexPath: string | null;
  pythonPath: string | null;
}

export interface FigureBuildReport {
  /** Figure base names (without extension) that produced an output file, for lint's \includegraphics check. */
  availableFigures: Set<string>;
  diagnostics: Diagnostic[];
}

interface FigureCacheEntry {
  hash: string;
  output: string;
}

const FIGURE_TIMEOUT_MS = 30_000;
const STANDALONE_PREAMBLE = [
  '\\documentclass[tikz]{standalone}',
  '\\usepackage{pgfplots}',
  '\\pgfplotsset{compat=1.18}',
  '\\begin{document}',
].join('\n');
const STANDALONE_SUFFIX = '\n\\end{document}\n';

/**
 * Builds TikZ/pgfplots (`.tex`) and matplotlib (`.py`) figures that live in
 * `slides/<id>/figures/`, caching each output by source hash so unchanged
 * figures are not rebuilt, and writes outputs to `slides/<id>/build/figures/`.
 */
export class FigureBuilder {
  constructor(private readonly store: ProjectStore) {}

  async buildAll(
    slideId: string,
    toolchain: FigureToolchain,
    log: (line: string) => void,
    signal: AbortSignal,
  ): Promise<FigureBuildReport> {
    const figuresDirectory = `slides/${slideId}/figures`;
    const availableFigures = new Set<string>();
    const diagnostics: Diagnostic[] = [];
    if (!(await this.store.exists(figuresDirectory))) {
      return { availableFigures, diagnostics };
    }

    const buildOutputDirectory = `slides/${slideId}/build/figures`;
    const cache = await this.readCache(buildOutputDirectory);
    const updatedCache: Record<string, FigureCacheEntry> = {};

    for (const relativePath of await this.store.listFiles(figuresDirectory)) {
      if (signal.aborted) throw abortError();
      const extension = relativePath.endsWith('.tex')
        ? 'tex'
        : relativePath.endsWith('.py') ? 'py' : null;
      if (!extension) continue;

      const name = relativePath.slice(0, -(extension.length + 1));
      const sourcePath = `${figuresDirectory}/${relativePath}`;
      const source = await this.store.readText(sourcePath);
      const hash = await hashInputs({ [sourcePath]: source });
      const outputExtension = extension === 'tex' ? 'pdf' : 'png';
      const outputPath = `${buildOutputDirectory}/${name}.${outputExtension}`;
      const cached = cache[name];

      if (cached && cached.hash === hash && cached.output === outputPath && await this.store.exists(outputPath)) {
        availableFigures.add(name);
        updatedCache[name] = cached;
        continue;
      }

      log(`Building figure ${relativePath} for ${slideId}.`);
      if (extension === 'tex') {
        const result = await this.buildTikzFigure(toolchain, sourcePath, source, name, signal);
        if (result.ok) {
          await this.store.writeBinaryAtomic(outputPath, result.pdf);
          availableFigures.add(name);
          updatedCache[name] = { hash, output: outputPath };
        } else {
          diagnostics.push(...result.diagnostics);
        }
      } else {
        const result = await this.buildMatplotlibFigure(toolchain, sourcePath, source, name, signal);
        if (result.ok) {
          await this.store.writeBinaryAtomic(outputPath, result.png);
          availableFigures.add(name);
          updatedCache[name] = { hash, output: outputPath };
        } else {
          diagnostics.push(...result.diagnostics);
        }
      }
    }

    await this.store.writeTextAtomic(
      `${buildOutputDirectory}/.cache.json`,
      JSON.stringify(updatedCache, null, 2),
    );
    return { availableFigures, diagnostics };
  }

  private async readCache(buildOutputDirectory: string): Promise<Record<string, FigureCacheEntry>> {
    const cachePath = `${buildOutputDirectory}/.cache.json`;
    if (!(await this.store.exists(cachePath))) return {};
    try {
      const value: unknown = JSON.parse(await this.store.readText(cachePath));
      if (typeof value !== 'object' || value === null) return {};
      return value as Record<string, FigureCacheEntry>;
    } catch {
      return {};
    }
  }

  private async buildTikzFigure(
    toolchain: FigureToolchain,
    sourcePath: string,
    source: string,
    name: string,
    signal: AbortSignal,
  ): Promise<{ ok: true; pdf: Uint8Array } | { ok: false; diagnostics: Diagnostic[] }> {
    if (!toolchain.pdflatexPath) {
      return {
        ok: false,
        diagnostics: [missingToolDiagnostic('latex', 'pdflatex', sourcePath)],
      };
    }
    const temporaryDirectory = await createTemporaryDirectory('slideforge-figure-');
    try {
      const document = `${STANDALONE_PREAMBLE}\n${source}${STANDALONE_SUFFIX}`;
      await writeTemporaryFileRecursive(join(temporaryDirectory, 'figure.tex'), document);
      const result = await runProcess(
        toolchain.pdflatexPath,
        [
          '-interaction=nonstopmode',
          '-file-line-error',
          '-halt-on-error',
          '-no-shell-escape',
          `-output-directory=${temporaryDirectory}`,
          'figure.tex',
        ],
        { cwd: temporaryDirectory, timeoutMs: FIGURE_TIMEOUT_MS, signal },
      );
      const pdfPath = join(temporaryDirectory, 'figure.pdf');
      if (result.code === 0 && await temporaryFileExists(pdfPath)) {
        const pdf = await readTemporaryFileIfExists(pdfPath);
        if (pdf) return { ok: true, pdf };
      }
      const log = await readTemporaryFileIfExists(join(temporaryDirectory, 'figure.log'));
      const diagnostics = parseLatexLog((log ?? Buffer.from(result.stdout + result.stderr)).toString('utf8'), name);
      return {
        ok: false,
        diagnostics: diagnostics.length > 0
          ? diagnostics.map((diagnostic) => ({ ...diagnostic, file: sourcePath }))
          : [missingToolDiagnostic('latex', `figure "${name}" failed to compile`, sourcePath)],
      };
    } finally {
      await removeTemporaryDirectory(temporaryDirectory);
    }
  }

  private async buildMatplotlibFigure(
    toolchain: FigureToolchain,
    sourcePath: string,
    source: string,
    name: string,
    signal: AbortSignal,
  ): Promise<{ ok: true; png: Uint8Array } | { ok: false; diagnostics: Diagnostic[] }> {
    if (!toolchain.pythonPath) {
      return {
        ok: false,
        diagnostics: [missingToolDiagnostic('python', 'python', sourcePath)],
      };
    }
    const temporaryDirectory = await createTemporaryDirectory('slideforge-figure-');
    try {
      const scriptPath = join(temporaryDirectory, `${name}.py`);
      const outputPath = join(temporaryDirectory, `${name}.png`);
      await writeTemporaryFileRecursive(scriptPath, source);
      const result = await runProcess(
        toolchain.pythonPath,
        [scriptPath],
        {
          cwd: temporaryDirectory,
          timeoutMs: FIGURE_TIMEOUT_MS,
          signal,
          env: { ...process.env, MPLBACKEND: 'Agg', FIG_OUT: outputPath },
        },
      );
      if (result.code === 0 && await temporaryFileExists(outputPath)) {
        const png = await readTemporaryFileIfExists(outputPath);
        if (png) return { ok: true, png };
      }
      const diagnostics = parsePythonTraceback(`${result.stdout}\n${result.stderr}`, name)
        .map((diagnostic) => ({ ...diagnostic, file: diagnostic.file ?? sourcePath }));
      return {
        ok: false,
        diagnostics: diagnostics.length > 0
          ? diagnostics
          : [missingToolDiagnostic('python', `figure "${name}" failed to render`, sourcePath)],
      };
    } finally {
      await removeTemporaryDirectory(temporaryDirectory);
    }
  }
}

function missingToolDiagnostic(source: 'latex' | 'python', message: string, file: string): Diagnostic {
  return createDiagnostic(
    'error',
    source,
    `Figure build failed: ${message} was not available or failed.`,
    { file },
  );
}

function abortError(): Error {
  const error = new Error('Build was cancelled.');
  error.name = 'AbortError';
  return error;
}
