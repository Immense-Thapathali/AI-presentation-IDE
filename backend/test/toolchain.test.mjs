import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import process from 'node:process';
import test from 'node:test';
import { detectToolchain } from '../.build/server/toolchain.js';

const require = createRequire(import.meta.url);

test('health uses bundled FFmpeg and does not substitute system Python for the managed runtime', async (t) => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'slideforge-toolchain-health-'));
  const previousHome = process.env.SLIDEFORGE_TOOLCHAIN_HOME;
  process.env.SLIDEFORGE_TOOLCHAIN_HOME = path.join(temporaryRoot, 'not-installed');
  t.after(async () => {
    if (previousHome === undefined) delete process.env.SLIDEFORGE_TOOLCHAIN_HOME;
    else process.env.SLIDEFORGE_TOOLCHAIN_HOME = previousHome;
    await rm(temporaryRoot, { recursive: true, force: true });
  });

  const status = await detectToolchain();
  assert.equal(status.python.state, 'missing');
  assert.match(status.python.error, /toolchain:setup/);
  assert.equal(status.manim.state, 'missing');
  assert.equal(status.latex.state, 'missing');
  assert.equal(status.ffmpeg.state, 'ready');
  assert.equal(status.ffmpeg.path, require('ffmpeg-static'));
  assert.match(status.ffmpeg.version, /ffmpeg version/i);
});
