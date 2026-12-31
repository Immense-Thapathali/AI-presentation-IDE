import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { accessPath, listDirectories, readRegularFile, readRegularTextFile } from '../core/node-file-system.js';
import { TYPST_REQUIRED_PACKAGES, TYPST_VERSION } from '../engines/typst-pins.js';
import type { LatexCompiler } from '../core/model.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const platform = `${process.platform}-${process.arch}`;
// A cold Manim import has been measured at over 15 seconds on Windows.
const MANIM_PROBE_TIMEOUT_MS = 60_000;
const platformKey = new Map([
  ['win32-x64', 'windows-x64'],
  ['linux-x64', 'linux-x64'],
  ['darwin-arm64', 'macos-arm64'],
  ['darwin-x64', 'macos-x64'],
]).get(platform);
const TOOLCHAIN_HELP = platformKey
  ? `Run npm run toolchain:setup to install the managed ${platformKey} toolchain.`
  : `No managed toolchain is available for ${platform}.`;

export type ToolState = 'ready' | 'missing' | 'broken';

export interface ToolStatus {
  found: boolean;
  state: ToolState;
  version: string | null;
  path: string | null;
  error: string | null;
}

export interface ToolchainStatus {
  latex: ToolStatus;
  python: ToolStatus;
  manim: ToolStatus;
  ffmpeg: ToolStatus;
  typst: ToolStatus;
  latexCompilers: Record<LatexCompiler, ToolStatus>;
}

export interface BuilderModeSelection {
  mode: 'real' | 'mock';
  reason: string;
}

interface InstalledManifest {
  schemaVersion: number;
  toolchainVersion: string;
  platform: string;
  root: string;
  paths: {
    python: string;
    manim: string;
    pdflatex: string;
    latex: string;
    dvisvgm: string;
    texBin: string;
    ffmpeg: string;
    /** Absent in manifests written before compiler selection; derived from texBin. */
    xelatex?: string;
    lualatex?: string;
  };
  versions?: {
    python?: string;
    manim?: string;
    pyav?: string;
    matplotlib?: string;
    manimPango?: string;
  };
}

type ProbeResult = { status: ToolStatus; stdout: string };

export async function detectToolchain(): Promise<ToolchainStatus> {
  const ffmpeg = await detectBundledFfmpeg();
  const root = await findManagedToolchainRoot();
  if (!root) {
    const message = `${TOOLCHAIN_HELP} System-installed Python and LaTeX are not used.`;
    return {
      python: missingTool(message),
      manim: missingTool(message),
      latex: missingTool(message),
      latexCompilers: sameForAllCompilers(missingTool(message)),
      ffmpeg,
      typst: missingTool(`${TOOLCHAIN_HELP} Typst decks need the pinned Typst ${TYPST_VERSION} and vendored packages.`),
    };
  }

  const typst = await detectTypst(root);
  const manifestResult = await readManifest(root);
  if (manifestResult.error || !manifestResult.manifest) {
    const message = manifestResult.error
      ? `Managed toolchain manifest is broken: ${manifestResult.error}. ${TOOLCHAIN_HELP}`
      : `Managed toolchain manifest is missing. ${TOOLCHAIN_HELP}`;
    return {
      python: manifestResult.error ? brokenTool(null, message) : missingTool(message),
      manim: manifestResult.error ? brokenTool(null, message) : missingTool(message),
      latex: manifestResult.error ? brokenTool(null, message) : missingTool(message),
      latexCompilers: sameForAllCompilers(manifestResult.error ? brokenTool(null, message) : missingTool(message)),
      ffmpeg,
      typst,
    };
  }

  const manifest = manifestResult.manifest;
  if (
    manifest.schemaVersion !== 1 ||
    manifest.platform !== platform ||
    typeof manifest.toolchainVersion !== 'string' || !manifest.toolchainVersion ||
    (!process.env.SLIDEFORGE_TOOLCHAIN_HOME && manifest.toolchainVersion !== path.basename(root)) ||
    path.resolve(manifest.root) !== root
  ) {
    const message = `Managed toolchain manifest does not match its installation path or platform. ${TOOLCHAIN_HELP}`;
    return {
      python: brokenTool(null, message),
      manim: brokenTool(null, message),
      latex: brokenTool(null, message),
      latexCompilers: sameForAllCompilers(brokenTool(null, message)),
      ffmpeg,
      typst,
    };
  }

  const managedEnv = {
    ...process.env,
    PATH: [
      path.dirname(manifest.paths.python),
      manifest.paths.texBin,
      ...(ffmpeg.path ? [path.dirname(ffmpeg.path)] : []),
      process.env.PATH,
    ].filter(Boolean).join(path.delimiter),
    openin_any: 'p',
    openout_any: 'p',
  };
  const compilerPath = (name: 'xelatex' | 'lualatex'): string => manifest.paths[name] ??
    path.join(manifest.paths.texBin, process.platform === 'win32' ? `${name}.exe` : name);
  const [pythonProbe, latexProbe, manimProbe, xelatexProbe, lualatexProbe] = await Promise.all([
    probe(manifest.paths.python, ['--version'], managedEnv),
    probe(manifest.paths.pdflatex, ['--version'], managedEnv),
    probe(manifest.paths.manim, ['--version'], managedEnv, MANIM_PROBE_TIMEOUT_MS),
    probe(compilerPath('xelatex'), ['--version'], managedEnv),
    probe(compilerPath('lualatex'), ['--version'], managedEnv),
  ]);

  const python = enforceVersion(pythonProbe, manifest.versions?.python, 'managed Python');
  let latex = enforceVersion(latexProbe, undefined, 'pdflatex');
  let manim = enforceVersion(manimProbe, manifest.versions?.manim, 'Manim');

  if (latex.state === 'ready') {
    const latexSupport = await Promise.all([
      probe(manifest.paths.latex, ['--version'], managedEnv),
      probe(manifest.paths.dvisvgm, ['--version'], managedEnv),
    ]);
    const missing = latexSupport.find((result) => result.status.state !== 'ready');
    if (missing) {
      latex = brokenTool(
        manifest.paths.pdflatex,
        `pdflatex is available, but the TeX/Manim support executable failed: ${missing.status.error ?? 'unknown error'}`,
        latexProbe.stdout,
      );
    }
  }

  if (manim.state === 'ready' && python.state === 'ready') {
    try {
      const modules = await execFileAsync(manifest.paths.python, [
        '-c',
        'from importlib.metadata import version; import av, cairo, manimpango, matplotlib; import json; print(json.dumps({"av": av.__version__, "manimpango": version("ManimPango"), "matplotlib": matplotlib.__version__, "cairo": cairo.version}))',
      ], { encoding: 'utf8', timeout: MANIM_PROBE_TIMEOUT_MS, windowsHide: true, env: managedEnv });
      const versions = JSON.parse(modules.stdout.trim()) as {
        av: string;
        manimpango: string;
        matplotlib: string;
        cairo: string;
      };
      if (versions.av !== manifest.versions?.pyav ||
          versions.manimpango !== manifest.versions?.manimPango ||
          versions.matplotlib !== manifest.versions?.matplotlib) {
        throw new Error(
          `Native Python module version mismatch: PyAV ${versions.av}, ManimPango ${versions.manimpango}, Matplotlib ${versions.matplotlib}.`,
        );
      }
    } catch (error) {
      manim = brokenTool(
        manifest.paths.manim,
        `Manim native Python modules are not ready: ${errorMessage(error)}`,
        manimProbe.stdout,
      );
    }
  } else if (python.state !== 'ready' && manim.state === 'ready') {
    manim = brokenTool(manifest.paths.manim, 'Manim cannot run because its managed Python is not ready.');
  }

  const latexCompilers = { pdflatex: latex, xelatex: xelatexProbe.status, lualatex: lualatexProbe.status };
  return { latex, latexCompilers, python, manim, ffmpeg, typst };
}

function sameForAllCompilers(status: ToolStatus): Record<LatexCompiler, ToolStatus> {
  return { pdflatex: { ...status }, xelatex: { ...status }, lualatex: { ...status } };
}

/** Version recorded by the installed managed toolchain, without probing any executable. */
export async function managedToolchainVersion(): Promise<string | null> {
  try {
    const root = await findManagedToolchainRoot();
    if (!root) return null;
    const version = (await readManifest(root)).manifest?.toolchainVersion;
    return typeof version === 'string' && version ? version : null;
  } catch {
    return null;
  }
}

interface TypstManifest {
  schemaVersion: number;
  version: string;
  executable: string;
  packagePath: string;
  lockSha256: string;
}

interface TypstLock {
  compiler: string;
  packages: Array<{ namespace: string; name: string; version: string; files: Array<{ path: string; sha256: string }> }>;
}

/** Typst health: pinned compiler version plus SHA-256 verification of every vendored package file. */
async function detectTypst(root: string): Promise<ToolStatus> {
  const typstRoot = path.join(root, 'typst');
  const executable = path.join(typstRoot, 'bin', process.platform === 'win32' ? 'typst.exe' : 'typst');
  const packagePath = path.join(typstRoot, 'packages');
  const help = `Run npm run toolchain:setup (or npm run toolchain:typst) to install Typst ${TYPST_VERSION}.`;
  let manifest: TypstManifest;
  let lockText: string;
  try {
    manifest = JSON.parse(await readRegularTextFile(path.join(typstRoot, 'manifest.json'))) as TypstManifest;
    lockText = await readRegularTextFile(path.join(typstRoot, 'packages.lock.json'));
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return missingTool(`Typst is not installed. ${help}`);
    return brokenTool(null, `Typst install manifest is unreadable: ${errorMessage(error)}. ${help}`);
  }
  if (
    manifest.schemaVersion !== 1 ||
    manifest.version !== TYPST_VERSION ||
    path.resolve(manifest.executable ?? '') !== executable ||
    path.resolve(manifest.packagePath ?? '') !== packagePath ||
    createHash('sha256').update(lockText).digest('hex') !== manifest.lockSha256
  ) {
    return brokenTool(executable, `Typst install does not match the pinned ${TYPST_VERSION} layout. ${help}`);
  }
  const result = enforceVersion(await probe(executable, ['--version'], process.env), TYPST_VERSION, 'Typst');
  if (result.state !== 'ready') return result;
  try {
    const lock = JSON.parse(lockText) as TypstLock;
    if (lock.compiler !== TYPST_VERSION) throw new Error(`lock targets Typst ${lock.compiler}`);
    for (const required of TYPST_REQUIRED_PACKAGES) {
      if (!lock.packages.some((item) => item.name === required.name && item.version === required.version)) {
        throw new Error(`@preview/${required.name}:${required.version} is not vendored`);
      }
    }
    for (const item of lock.packages) {
      for (const file of item.files) {
        const target = path.resolve(packagePath, item.namespace, item.name, item.version, file.path);
        if (!isWithinRoot(packagePath, target)) throw new Error(`unsafe package path ${file.path}`);
        const digest = createHash('sha256').update(await readRegularFile(target)).digest('hex');
        if (digest !== file.sha256) throw new Error(`${item.name}/${file.path} failed its SHA-256 check`);
      }
    }
    const packages = lock.packages.map((item) => `${item.name} ${item.version}`).join(', ');
    return { ...result, version: `${result.version ?? `typst ${TYPST_VERSION}`}; packages: ${packages}` };
  } catch (error) {
    return brokenTool(executable, `Typst packages are not healthy: ${errorMessage(error)}. ${help}`, result.version);
  }
}

export function typstPackagePath(executable: string): string {
  return path.join(path.dirname(path.dirname(executable)), 'packages');
}

async function findManagedToolchainRoot(): Promise<string | null> {
  if (!platformKey) return null;
  const override = process.env.SLIDEFORGE_TOOLCHAIN_HOME;
  if (override) return path.resolve(override);

  const data = process.platform === 'win32' ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support')
    : process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  for (const name of ['Kernova Slides', 'SlideForge']) {
    const base = path.resolve(data, name, 'toolchains', platformKey);
    let entries;
    try {
      entries = await listDirectories(base);
    } catch (error) {
      if (isNodeError(error) && error.code === 'ENOENT') continue;
      throw error;
    }

    const candidates = entries
      .map((entry) => path.join(base, entry))
      .sort((left, right) => right.localeCompare(left));
    for (const candidate of candidates) {
      const result = await readManifest(candidate);
      if (
        result.manifest?.platform === platform &&
        result.manifest.toolchainVersion === path.basename(candidate) &&
        path.resolve(result.manifest.root) === candidate
      ) {
        return candidate;
      }
    }
  }
  return null;
}

async function readManifest(root: string): Promise<{ manifest?: InstalledManifest; error?: string }> {
  try {
    const contents = await readRegularTextFile(path.join(root, 'manifest.json'));
    const value: unknown = JSON.parse(contents);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return { error: 'manifest must contain a JSON object' };
    }
    const manifest = value as Partial<InstalledManifest>;
    const paths = manifest.paths;
    if (
      !paths ||
      typeof paths.python !== 'string' ||
      typeof paths.manim !== 'string' ||
      typeof paths.pdflatex !== 'string' ||
      typeof paths.latex !== 'string' ||
      typeof paths.dvisvgm !== 'string' ||
      typeof paths.texBin !== 'string' ||
      typeof paths.ffmpeg !== 'string'
    ) {
      return { error: 'manifest does not list the required executable paths' };
    }
    if (typeof manifest.root !== 'string' || typeof manifest.platform !== 'string') {
      return { error: 'manifest is missing its root or platform' };
    }
    const canonicalRoot = path.resolve(root);
    const executablePaths = [
      paths.python,
      paths.manim,
      paths.pdflatex,
      paths.latex,
      paths.dvisvgm,
      paths.texBin,
    ];
    for (const optional of [paths.xelatex, paths.lualatex]) {
      if (optional === undefined) continue;
      if (typeof optional !== 'string') return { error: 'manifest lists an invalid LaTeX compiler path' };
      executablePaths.push(optional);
    }
    if (executablePaths.some((item) => !isWithinRoot(canonicalRoot, item))) {
      return { error: 'manifest contains a path outside its installation folder' };
    }
    return { manifest: manifest as InstalledManifest };
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return {};
    return { error: errorMessage(error) };
  }
}

async function probe(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs = 5_000,
): Promise<ProbeResult> {
  try {
    await accessPath(executable);
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return { status: missingTool(`Executable is missing: ${executable}`), stdout: '' };
    }
    return { status: brokenTool(executable, errorMessage(error)), stdout: '' };
  }

  try {
    const result = await execFileAsync(executable, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
      env,
    });
    const version = `${result.stdout}\n${result.stderr}`.trim().split(/\r?\n/).find(Boolean) ?? null;
    return {
      status: { found: true, state: 'ready', version, path: executable, error: null },
      stdout: `${result.stdout}\n${result.stderr}`,
    };
  } catch (error) {
    return {
      status: brokenTool(executable, errorMessage(error)),
      stdout: '',
    };
  }
}

function enforceVersion(result: ProbeResult, expected: string | undefined, name: string): ToolStatus {
  if (result.status.state !== 'ready' || !expected) return result.status;
  const normalized = expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!new RegExp(`\\bv?${normalized}(?:\\b|$)`).test(result.status.version ?? '')) {
    return brokenTool(
      result.status.path,
      `${name} version mismatch; expected ${expected}, received ${result.status.version ?? 'no version output'}.`,
      result.stdout,
    );
  }
  return result.status;
}

async function detectBundledFfmpeg(): Promise<ToolStatus> {
  let executable: string | null;
  try {
    const result: unknown = require('ffmpeg-static');
    executable = typeof result === 'string' ? result : null;
  } catch (error) {
    return missingTool(`The bundled ffmpeg-static package is unavailable: ${errorMessage(error)}`);
  }
  if (!executable) return missingTool('The bundled ffmpeg-static package did not provide an executable path.');
  return (await probe(executable, ['-version'], process.env)).status;
}

function isWithinRoot(root: string, candidate: string): boolean {
  if (!path.isAbsolute(candidate)) return false;
  const relative = path.relative(root, path.resolve(candidate));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function missingTool(error: string): ToolStatus {
  return { found: false, state: 'missing', version: null, path: null, error };
}

function brokenTool(executable: string | null, error: string, version: string | null = null): ToolStatus {
  return { found: Boolean(executable), state: 'broken', version, path: executable, error };
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function selectBuilderMode(configured: string | undefined): BuilderModeSelection {
  if (configured === 'real') {
    return {
      mode: 'real',
      reason: 'Real builder mode was explicitly requested; it executes project Python and LaTeX sources locally.',
    };
  }
  if (configured === 'mock') {
    return { mode: 'mock', reason: 'Mock builder mode was explicitly requested.' };
  }
  if (configured !== undefined && configured !== 'auto') {
    throw new Error('SLIDEFORGE_BUILDER must be auto, real, or mock.');
  }
  return {
    mode: 'mock',
    reason: 'Auto mode uses mock; set SLIDEFORGE_BUILDER=real to execute trusted local project sources.',
  };
}
