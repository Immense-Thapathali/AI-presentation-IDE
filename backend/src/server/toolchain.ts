import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ToolStatus {
  found: boolean;
  version: string | null;
  path: string | null;
}

export interface ToolchainStatus {
  latex: ToolStatus;
  latexmk: ToolStatus;
  chktex: ToolStatus;
  python: ToolStatus;
  ruff: ToolStatus;
  pdftoppm: ToolStatus;
  manim: ToolStatus;
  ffmpeg: ToolStatus;
}

export interface BuilderModeSelection {
  mode: 'real' | 'mock';
  reason: string;
}

const TOOL_COMMANDS = {
  latex: ['pdflatex'],
  latexmk: ['latexmk'],
  chktex: ['chktex'],
  python: process.env.SLIDEFORGE_PYTHON
    ? [process.env.SLIDEFORGE_PYTHON]
    : process.platform === 'win32' ? ['python'] : ['python3', 'python'],
  ruff: process.env.SLIDEFORGE_RUFF ? [process.env.SLIDEFORGE_RUFF] : ['ruff'],
  pdftoppm: ['pdftoppm'],
  manim: ['manim'],
  ffmpeg: ['ffmpeg'],
} as const;

async function findExecutable(names: readonly string[]): Promise<string | null> {
  const locator = process.platform === 'win32' ? 'where.exe' : 'which';
  for (const name of names) {
    try {
      const { stdout } = await execFileAsync(locator, [name], {
        encoding: 'utf8',
        timeout: 2_000,
        windowsHide: true,
      });
      const result = stdout.trim().split(/\r?\n/)[0];
      if (result) return result;
    } catch (error) {
      if (error instanceof Error && 'code' in error) {
        const code = error.code;
        if (code === 1) continue;
      }
      throw error;
    }
  }
  return null;
}

async function inspectTool(
  names: readonly string[],
  versionArgs: readonly string[] = ['--version'],
): Promise<ToolStatus> {
  const executablePath = await findExecutable(names);
  if (!executablePath) return { found: false, version: null, path: null };
  try {
    const { stdout, stderr } = await execFileAsync(executablePath, [...versionArgs], {
      encoding: 'utf8',
      timeout: 3_000,
      windowsHide: true,
    });
    const version = `${stdout}\n${stderr}`.trim().split(/\r?\n/).find(Boolean) ?? null;
    return { found: true, version, path: executablePath };
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { found: false, version: null, path: null };
    }
    throw error;
  }
}

/**
 * Ruff often lives next to the configured Python interpreter inside a
 * virtualenv (for example `<venv>/bin/ruff`) instead of on PATH. Fall back
 * to that sibling location when a plain lookup fails.
 */
async function inspectRuff(python: ToolStatus): Promise<ToolStatus> {
  const direct = await inspectTool(TOOL_COMMANDS.ruff);
  if (direct.found) return direct;
  if (!python.path) return direct;
  const sibling = join(dirname(python.path), process.platform === 'win32' ? 'ruff.exe' : 'ruff');
  return inspectTool([sibling]);
}

export async function detectToolchain(): Promise<ToolchainStatus> {
  const [latex, latexmk, chktex, python, pdftoppm, manim, ffmpeg] = await Promise.all([
    inspectTool(TOOL_COMMANDS.latex),
    inspectTool(TOOL_COMMANDS.latexmk),
    inspectTool(TOOL_COMMANDS.chktex),
    inspectTool(TOOL_COMMANDS.python),
    inspectTool(TOOL_COMMANDS.pdftoppm, ['-v']),
    inspectTool(TOOL_COMMANDS.manim),
    inspectTool(TOOL_COMMANDS.ffmpeg, ['-version']),
  ]);
  const ruff = await inspectRuff(python);
  return { latex, latexmk, chktex, python, ruff, pdftoppm, manim, ffmpeg };
}

/**
 * Auto mode picks real builders only when the tools a slide type actually
 * needs are present; otherwise it falls back to mock with a clear reason.
 * Text/Beamer slides are the only real builder implemented so far (figures
 * reuse the same pdflatex/python tools); video slides still require manim,
 * which ships in a later milestone.
 */
export function selectBuilderMode(
  configured: string | undefined,
  toolchain?: ToolchainStatus,
): BuilderModeSelection {
  if (configured === 'real') {
    return {
      mode: 'real',
      reason: 'Real builder mode was explicitly requested; builds fail clearly for any slide whose required tools are missing.',
    };
  }
  if (configured === 'mock') {
    return { mode: 'mock', reason: 'Mock builder mode was explicitly requested.' };
  }
  if (configured !== undefined && configured !== 'auto') {
    throw new Error('SLIDEFORGE_BUILDER must be auto, real, or mock.');
  }
  if (!toolchain) {
    return {
      mode: 'mock',
      reason: 'Auto mode could not detect the toolchain; using mock builders.',
    };
  }
  if (toolchain.latex.found) {
    return {
      mode: 'real',
      reason: 'Auto mode detected pdflatex; real Beamer text builds are used (video slides still use mock renders until manim is available).',
    };
  }
  return {
    mode: 'mock',
    reason: 'Auto mode did not find pdflatex on PATH; using mock builders.',
  };
}
