import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import process from 'node:process';
import test from 'node:test';
import { detectToolchain } from '../.build/server/toolchain.js';

const require = createRequire(import.meta.url);
const platform = `${process.platform}-${process.arch}`;
const key = platform.replace('win32-', 'windows-').replace('darwin-', 'macos-');
const supported = ['windows-x64', 'linux-x64', 'macos-arm64', 'macos-x64'].includes(key);

test('health uses bundled FFmpeg and does not substitute system Python for the managed runtime', async (t) => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'kernova-slides-toolchain-health-'));
  const previousHome = process.env.SLIDEFORGE_TOOLCHAIN_HOME;
  process.env.SLIDEFORGE_TOOLCHAIN_HOME = path.join(temporaryRoot, 'not-installed');
  t.after(async () => {
    if (previousHome === undefined) delete process.env.SLIDEFORGE_TOOLCHAIN_HOME;
    else process.env.SLIDEFORGE_TOOLCHAIN_HOME = previousHome;
    await rm(temporaryRoot, { recursive: true, force: true });
  });

  const status = await detectToolchain();
  assert.equal(status.python.state, 'missing');
  assert.match(status.python.error, supported ? /toolchain:setup/ : /No managed toolchain/);
  assert.equal(status.manim.state, 'missing');
  assert.equal(status.latex.state, 'missing');
  for (const compiler of ['pdflatex', 'xelatex', 'lualatex']) {
    assert.equal(status.latexCompilers[compiler].state, 'missing');
  }
  assert.equal(status.ffmpeg.state, 'ready');
  assert.equal(status.ffmpeg.path, require('ffmpeg-static'));
  assert.match(status.ffmpeg.version, /ffmpeg version/i);
});

test('managed discovery uses the platform data directory and rejects foreign overrides', { skip: !supported }, async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'slideforge-health-'));
  const dataVariable = process.platform === 'darwin' ? 'HOME' : process.platform === 'win32' ? 'LOCALAPPDATA' : 'XDG_DATA_HOME';
  const previous = { ...process.env };
  process.env[dataVariable] = home;
  delete process.env.SLIDEFORGE_TOOLCHAIN_HOME;
  t.after(async () => {
    for (const name of [dataVariable, 'SLIDEFORGE_TOOLCHAIN_HOME']) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
    await rm(home, { recursive: true, force: true });
  });

  const data = process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : home;
  const root = path.join(data, 'Kernova Slides', 'toolchains', key, 'test-version');
  await mkdir(root, { recursive: true });
  const paths = Object.fromEntries(['python', 'manim', 'pdflatex', 'latex', 'dvisvgm', 'texBin', 'ffmpeg']
    .map((name) => [name, path.join(root, name)]));
  const manifest = { schemaVersion: 1, root, platform, paths, toolchainVersion: 'test-version' };
  const save = () => writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
  await save();
  assert.equal((await detectToolchain()).python.error, `Executable is missing: ${paths.python}`);
  const derived = path.join(paths.texBin, process.platform === 'win32' ? 'xelatex.exe' : 'xelatex');
  assert.equal((await detectToolchain()).latexCompilers.xelatex.error, `Executable is missing: ${derived}`);

  process.env.SLIDEFORGE_TOOLCHAIN_HOME = root;
  manifest.toolchainVersion = 'another-version';
  await save();
  assert.equal((await detectToolchain()).python.error, `Executable is missing: ${paths.python}`);
  manifest.platform = 'foreign-arch';
  await save();
  assert.match((await detectToolchain()).python.error, /installation path or platform/);
});

test('managed discovery continues to recognize legacy toolchain installations', { skip: !supported }, async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'kernova-legacy-toolchain-'));
  const dataVariable = process.platform === 'darwin' ? 'HOME' : process.platform === 'win32' ? 'LOCALAPPDATA' : 'XDG_DATA_HOME';
  const previous = { ...process.env };
  process.env[dataVariable] = home;
  delete process.env.SLIDEFORGE_TOOLCHAIN_HOME;
  t.after(async () => {
    for (const name of [dataVariable, 'SLIDEFORGE_TOOLCHAIN_HOME']) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
    await rm(home, { recursive: true, force: true });
  });

  const data = process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : home;
  const root = path.join(data, 'SlideForge', 'toolchains', key, 'test-version');
  await mkdir(root, { recursive: true });
  const paths = Object.fromEntries(['python', 'manim', 'pdflatex', 'latex', 'dvisvgm', 'texBin', 'ffmpeg']
    .map((name) => [name, path.join(root, name)]));
  const manifest = { schemaVersion: 1, root, platform, paths, toolchainVersion: 'test-version' };
  await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
  assert.equal((await detectToolchain()).python.error, `Executable is missing: ${paths.python}`);
});
