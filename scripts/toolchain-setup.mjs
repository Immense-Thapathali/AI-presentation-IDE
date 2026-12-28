#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { key, toolchainRoot, versions, windows } from './toolchain-platform.mjs';
import { installTypst } from './typst-setup.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const offline = process.argv.includes('--offline');
const require = createRequire(import.meta.url);
const startedAt = Date.now();
const manifestPath = path.join(toolchainRoot, 'manifest.json');
const downloadRoot = path.join(toolchainRoot, 'downloads');
const exe = windows ? '.exe' : '';
const uvPath = path.join(toolchainRoot, 'bootstrap', `uv${exe}`);
const texRoot = path.join(toolchainRoot, 'texlive');
const tinyTexPath = path.join(texRoot, 'TinyTeX');
const texBin = path.join(tinyTexPath, 'bin', versions.texBin);
const pythonInstallRoot = path.join(toolchainRoot, 'python');
const pythonProjectRoot = path.join(repositoryRoot, 'toolchain', 'python');
const venvRoot = path.join(toolchainRoot, 'venv');
const uvCacheRoot = path.join(toolchainRoot, 'uv-cache');

let repairingHealthyInstall = false;
if (await isAccessible(manifestPath)) {
  try {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (manifest.toolchainVersion === versions.toolchainVersion) {
      await verifyInstalledToolchain(manifest);
      // Installs made before compiler selection lack XeLaTeX/LuaLaTeX; upgrade them when online.
      const lacksCompilers = !manifest.paths?.xelatex || !manifest.paths?.lualatex;
      if (!lacksCompilers || offline) {
        console.log(`Toolchain ${versions.toolchainVersion} is already installed and verified.`);
        if (lacksCompilers) console.log('Run setup again without --offline to add XeLaTeX and LuaLaTeX.');
        await installTypst({ offline });
        console.log(`Install root: ${toolchainRoot}`);
        process.exit(0);
      }
      repairingHealthyInstall = true;
      console.log('Adding XeLaTeX and LuaLaTeX support to the existing toolchain.');
    }
  } catch (error) {
    console.warn(`Existing toolchain is incomplete: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (offline) throw new Error('The toolchain is missing or broken; setup needs network access to repair it.');

if (!windows) await checkPrerequisites();
await mkdir(toolchainRoot, { recursive: true });
const stagingRoot = await mkdtemp(path.join(windows ? os.tmpdir() : toolchainRoot, 'kernova-slides-toolchain-'));
const directDownloads = [];

try {
  await mkdir(downloadRoot, { recursive: true });
  await mkdir(path.dirname(uvPath), { recursive: true });
  await mkdir(path.dirname(texRoot), { recursive: true });

  const uvArchive = await downloadVerified(
    versions.uv.url,
    path.join(downloadRoot, `uv-${key}.${windows ? 'zip' : 'tar.gz'}`),
    versions.uv.sha256,
    'uv',
    directDownloads,
  );
  const uvExtractRoot = path.join(stagingRoot, 'uv');
  await mkdir(uvExtractRoot);
  await run(`tar${exe}`, ['-xf', uvArchive, '-C', uvExtractRoot, ...(windows ? [] : ['--strip-components=1'])]);
  const extractedUv = path.join(uvExtractRoot, `uv${exe}`);
  await access(extractedUv);
  await copyFileReplacing(extractedUv, uvPath);
  await run(uvPath, ['--version']);

  const pdflatexPath = path.join(texBin, `pdflatex${exe}`);
  if (!(await isAccessible(pdflatexPath))) {
    const tinyTexArchive = await downloadVerified(
      versions.tinyTeX.url,
      path.join(downloadRoot, `tinytex-${key}.${windows ? 'exe' : 'tar.xz'}`),
      versions.tinyTeX.sha256,
      'TinyTeX',
      directDownloads,
    );
    const tinyTexExtractRoot = path.join(stagingRoot, 'tinytex');
    await mkdir(tinyTexExtractRoot);
    if (windows) await run(tinyTexArchive, ['-y'], { cwd: tinyTexExtractRoot });
    else await run('tar', ['-xf', tinyTexArchive, '-C', tinyTexExtractRoot]);
    const extractedTinyTex = path.join(tinyTexExtractRoot, process.platform === 'linux' ? '.TinyTeX' : 'TinyTeX');
    await access(extractedTinyTex);
    await rm(path.dirname(tinyTexPath), { recursive: true, force: true });
    await mkdir(path.dirname(tinyTexPath), { recursive: true });
    await rename(extractedTinyTex, tinyTexPath);
  }
  const texEnvironment = {
    ...process.env,
    PATH: [texBin, process.env.PATH].filter(Boolean).join(path.delimiter),
  };
  const texPackageManager = path.join(texBin, windows ? 'tlmgr.bat' : 'tlmgr');
  for (const args of [['update', '--self'], ['install', ...versions.texLivePackages]]) {
    if (windows) {
      await run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `call "${texPackageManager}" ${args.join(' ')}`], {
        env: texEnvironment,
        windowsVerbatimArguments: true,
      });
    } else {
      await run(texPackageManager, args, { env: texEnvironment });
    }
  }

  await mkdir(pythonInstallRoot, { recursive: true });
  await mkdir(uvCacheRoot, { recursive: true });
  const uvEnvironment = {
    ...process.env,
    UV_CACHE_DIR: uvCacheRoot,
    UV_PYTHON_INSTALL_DIR: pythonInstallRoot,
    UV_PYTHON_PREFERENCE: 'only-managed',
    UV_PROJECT_ENVIRONMENT: venvRoot,
    UV_NO_MANAGED_PYTHON_DOWNLOADS: '0',
  };
  await run(uvPath, ['python', 'install', versions.python.version, ...(windows ? [] : ['--no-bin'])], { env: uvEnvironment });
  await run(uvPath, [
    'sync',
    '--project', pythonProjectRoot,
    '--locked',
    '--python', versions.python.version,
    '--python-preference', 'only-managed',
  ], { env: uvEnvironment });

  const ffmpegPath = require('ffmpeg-static');
  if (typeof ffmpegPath !== 'string') throw new Error('The npm-bundled FFmpeg executable is unavailable.');
  const ffmpegPackagePath = path.join(path.dirname(ffmpegPath), 'package.json');
  const ffmpegPackage = JSON.parse(await readFile(ffmpegPackagePath, 'utf8'));
  if (ffmpegPackage.version !== versions.ffmpegStatic.version) {
    throw new Error(`Expected ffmpeg-static ${versions.ffmpegStatic.version}, found ${ffmpegPackage.version}.`);
  }
  const ffmpegSha256 = await hashFile(ffmpegPath);
  const tools = getInstalledPaths(ffmpegPath);
  await verifyInstalledToolchain({
    toolchainVersion: versions.toolchainVersion,
    platform: versions.platform,
    root: toolchainRoot,
    paths: tools,
    versions: {
      python: versions.python.version,
      manim: versions.manim.version,
      pyav: versions.pyav.version,
      pypdf: versions.pypdf.version,
      matplotlib: versions.matplotlib.version,
      manimPango: versions.manimPango.version,
      tinyTeX: versions.tinyTeX.version,
      uv: versions.uv.version,
      ffmpegStatic: ffmpegPackage.version,
    },
  });
  const uvSha256 = await hashFile(uvPath);
  const tinyTexSha256 = versions.tinyTeX.sha256;
  const installManifest = {
    schemaVersion: 1,
    toolchainVersion: versions.toolchainVersion,
    platform: versions.platform,
    installedAt: new Date().toISOString(),
    root: toolchainRoot,
    paths: tools,
    versions: {
      python: (await run( tools.python, ['--version'])).stdout.trim().replace(/^Python\s+/i, ''),
      manim: versions.manim.version,
      pyav: versions.pyav.version,
      pypdf: versions.pypdf.version,
      matplotlib: versions.matplotlib.version,
      manimPango: versions.manimPango.version,
      tinyTeX: versions.tinyTeX.version,
      uv: versions.uv.version,
      ffmpeg: ffmpegPackage.version,
    },
    sha256: {
      uv: uvSha256,
      tinyTeX: tinyTexSha256,
      ffmpeg: ffmpegSha256,
      uvArchive: versions.uv.sha256,
      tinyTeXArchive: versions.tinyTeX.sha256,
    },
  };
  const temporaryManifest = `${manifestPath}.${process.pid}.tmp`;
  await writeFile(temporaryManifest, `${JSON.stringify(installManifest, null, 2)}\n`, 'utf8');
  await rm(manifestPath, { force: true });
  await rename(temporaryManifest, manifestPath);
  await installTypst();
  const installedBytes = await directorySize(toolchainRoot);
  const ffmpegBytes = (await stat(ffmpegPath)).size;
  const uvCacheBytes = await directorySize(uvCacheRoot);
  const durationSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`Toolchain installed: ${toolchainRoot}`);
  console.log(`Pinned components: Python ${installManifest.versions.python}, Manim ${versions.manim.version}, TinyTeX ${versions.tinyTeX.version}, ffmpeg-static ${ffmpegPackage.version}.`);
  console.log(`Downloaded release archives: ${formatBytes(directDownloads.reduce((sum, item) => sum + item.bytes, 0))}.`);
  console.log(`uv cache footprint (wheels/runtime downloads): ${formatBytes(uvCacheBytes)}.`);
  console.log(`Installed toolchain footprint: ${formatBytes(installedBytes)} (includes app-independent files and uv cache).`);
  console.log(`Installed footprint including npm-bundled FFmpeg: ${formatBytes(installedBytes + ffmpegBytes)}.`);
  console.log(`Setup time: ${durationSec}s.`);
} catch (error) {
  // A failed compiler upgrade must not disable a toolchain that was working.
  if (!repairingHealthyInstall) await rm(manifestPath, { force: true });
  throw error;
} finally {
  await rm(stagingRoot, { recursive: true, force: true });
}

async function checkPrerequisites() {
  const linux = process.platform === 'linux';
  if (linux && !process.report.getReport().header.glibcVersionRuntime) {
    throw new Error('The Linux x64 toolchain requires a glibc distribution such as Ubuntu 24.04.');
  }
  if (key === 'macos-arm64' && Number.parseInt(os.release(), 10) < 23) {
    throw new Error('The managed PyAV wheel on Apple silicon requires macOS 14 or newer.');
  }
  const instructions = linux
    ? 'On Debian/Ubuntu: sudo apt install build-essential pkg-config libcairo2-dev libpango1.0-dev tar xz-utils perl'
    : 'Install Xcode Command Line Tools (xcode-select --install), then brew install cairo pkg-config';
  try {
    await run('cc', ['--version']);
    await run('tar', ['--version']);
    await run('perl', ['-v']);
    if (linux) await run('xz', ['--version']);
    if (key === 'macos-x64') await run('c++', ['--version']);
    await run('pkg-config', ['--print-errors', '--exists', 'cairo', ...(linux ? ['pangocairo'] : [])]);
  } catch (cause) {
    throw new Error(`Missing native toolchain prerequisites. ${instructions}`, { cause });
  }
}

function getInstalledPaths(ffmpegPath) {
  const bin = path.join(venvRoot, windows ? 'Scripts' : 'bin');
  return {
    uv: uvPath,
    python: path.join(bin, `python${exe}`),
    manim: path.join(bin, `manim${exe}`),
    pdflatex: path.join(texBin, `pdflatex${exe}`),
    latex: path.join(texBin, `latex${exe}`),
    xelatex: path.join(texBin, `xelatex${exe}`),
    lualatex: path.join(texBin, `lualatex${exe}`),
    dvisvgm: path.join(texBin, `dvisvgm${exe}`),
    texBin,
    ffmpeg: ffmpegPath,
    root: toolchainRoot,
  };
}

async function verifyInstalledToolchain(manifest) {
  if (manifest.root !== toolchainRoot || manifest.platform && manifest.platform !== versions.platform) {
    throw new Error('The installed toolchain manifest points to a different root or platform.');
  }
  const expectedPaths = getInstalledPaths(require('ffmpeg-static'));
  const { xelatex, lualatex, ...legacyPaths } = expectedPaths;
  const hasCompilers = Boolean(manifest.paths?.xelatex || manifest.paths?.lualatex) || !manifest.paths;
  const comparable = hasCompilers ? expectedPaths : legacyPaths;
  if (manifest.paths && JSON.stringify(manifest.paths) !== JSON.stringify(comparable)) {
    throw new Error('Installed toolchain paths do not match the managed toolchain layout.');
  }
  const paths = expectedPaths;
  const compilers = hasCompilers ? ['xelatex', 'lualatex'] : [];
  for (const name of ['python', 'manim', 'pdflatex', 'latex', 'dvisvgm', 'ffmpeg', ...compilers]) {
    const executable = paths[name];
    if (typeof executable !== 'string' || !(await isAccessible(executable))) {
      throw new Error(`Managed ${name} executable is missing: ${String(executable)}`);
    }
  }
  const env = childEnvironment(paths);
  const pythonVersion = await run(paths.python, ['--version'], { env });
  if (!pythonVersion.stdout.includes(versions.python.version)) {
    throw new Error(`Expected managed Python ${versions.python.version}, got ${pythonVersion.stdout.trim()}.`);
  }
  const manimVersion = await run(paths.python, ['-m', 'manim', '--version'], { env });
  if (!manimVersion.stdout.includes(versions.manim.version)) {
    throw new Error(`Expected Manim ${versions.manim.version}, got ${manimVersion.stdout.trim()}.`);
  }
  const imports = await run(paths.python, [
    '-c',
    'from importlib.metadata import version; import av, cairo, matplotlib; import manimpango; print(av.__version__); print(version("ManimPango")); print(cairo.version); print(matplotlib.__version__)',
  ], { env });
  const importLines = imports.stdout.trim().split(/\r?\n/);
  if (!importLines[0]?.startsWith(versions.pyav.version) ||
    importLines[1] !== versions.manimPango.version) {
    throw new Error(`Managed native Python modules do not match pins: ${imports.stdout.trim()}`);
  }
  const pypdfVersion = await run(paths.python, [
  '-c',
  'from importlib.metadata import version; print(version("pypdf"))',
  ], { env });
  if (pypdfVersion.stdout.trim() !== versions.pypdf.version) {
    throw new Error(`Expected pypdf ${versions.pypdf.version}, got ${pypdfVersion.stdout.trim()}.`);
  }
  if (importLines[3] !== versions.matplotlib.version) {
    throw new Error(`Expected matplotlib ${versions.matplotlib.version}, got ${importLines[3]}.`);
  }
  await run(paths.pdflatex, ['--version'], { env });
  await run(paths.latex, ['--version'], { env });
  for (const name of compilers) await run(name === 'xelatex' ? xelatex : lualatex, ['--version'], { env });
  await run(paths.dvisvgm, ['--version'], { env });
  await run(paths.ffmpeg, ['-version'], { env });
}

function childEnvironment(paths) {
  return {
    ...process.env,
    PATH: [path.dirname(paths.python), paths.texBin, path.dirname(paths.ffmpeg), process.env.PATH]
      .filter(Boolean)
      .join(path.delimiter),
    openin_any: 'p',
    openout_any: 'p',
  };
}

async function downloadVerified(url, destination, expectedSha256, name, downloaded) {
  if (await isAccessible(destination)) {
    const existingHash = await hashFile(destination);
    if (existingHash === expectedSha256) return destination;
    await rm(destination, { force: true });
  }
  const temporaryPath = `${destination}.${process.pid}.part`;
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Could not download ${name} (${response.status} ${response.statusText}).`);
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(temporaryPath));
  const actualSha256 = await hashFile(temporaryPath);
  if (actualSha256 !== expectedSha256) {
    await rm(temporaryPath, { force: true });
    throw new Error(`${name} SHA-256 mismatch: expected ${expectedSha256}, got ${actualSha256}.`);
  }
  const fileStats = await stat(temporaryPath);
  await rename(temporaryPath, destination);
  downloaded.push({ name, bytes: fileStats.size });
  console.log(`Downloaded and verified ${name} (${formatBytes(fileStats.size)}).`);
  return destination;
}

async function hashFile(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

async function copyFileReplacing(source, destination) {
  await rm(destination, { force: true });
  await copyFile(source, destination);
}

async function directorySize(directory) {
  let total = 0;
  if (!(await isAccessible(directory))) return total;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) total += await directorySize(entryPath);
    else if (entry.isFile()) total += (await stat(entryPath)).size;
  }
  return total;
}

async function isAccessible(filePath) {
  try {
    await access(filePath);
    return true;
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw error;
  }
}

function formatBytes(bytes) {
  return `${(bytes / (1024 ** 2)).toFixed(1)} MiB`;
}

function run(executable, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      windowsHide: true,
      windowsVerbatimArguments: options.windowsVerbatimArguments,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout = `${stdout}${chunk}`.slice(-32_768); });
    child.stderr.on('data', (chunk) => { stderr = `${stderr}${chunk}`.slice(-32_768); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(executable)} ${args.join(' ')} failed (${code}): ${(stderr || stdout).trim()}`));
    });
  });
}
