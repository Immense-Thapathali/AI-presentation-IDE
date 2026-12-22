import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProjectError } from '../.build/core/errors.js';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';
import { ProjectService } from '../.build/core/project-service.js';

async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-store-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('Node project store performs atomic writes and safely lists project files', async (t) => {
  const root = path.join(await temporaryDirectory(t), 'project');
  const store = await NodeProjectStore.open(root, { createIfMissing: true });
  await store.writeTextAtomic('slides/001-title/slide.tex', 'frame source');
  assert.equal(await store.readText('slides/001-title/slide.tex'), 'frame source');
  await store.writeBinaryAtomic('slides/001-title/build/slide.pdf', Buffer.from([1, 2, 3]));
  assert.deepEqual(
    await store.readBinary('slides/001-title/build/slide.pdf'),
    Buffer.from([1, 2, 3]),
  );
  await store.writeTextAtomic('template/preamble.tex', 'theme');
  assert.deepEqual(await store.listFiles('slides/001-title'), ['build/slide.pdf', 'slide.tex']);
  assert.deepEqual(await store.listFiles(), [
    'slides/001-title/build/slide.pdf',
    'slides/001-title/slide.tex',
    'template/preamble.tex',
  ]);
});

test('Node project store refuses traversal and removal outside allowed project subdirectories', async (t) => {
  const root = path.join(await temporaryDirectory(t), 'project');
  const store = await NodeProjectStore.open(root, { createIfMissing: true });
  await assert.rejects(() => store.readText('../outside'), ProjectError);
  await assert.rejects(() => store.removeDirectory('slides'), ProjectError);
  await assert.rejects(() => store.removeDirectory('slideforge.json'), ProjectError);
});

test('Node project store rejects symlinks that escape the project root', async (t) => {
  if (process.platform === 'win32') {
    t.skip('Creating directory symlinks may require elevated Windows privileges.');
  }
  const workspace = await temporaryDirectory(t);
  const root = path.join(workspace, 'project');
  const outside = path.join(workspace, 'outside.txt');
  const store = await NodeProjectStore.open(root, { createIfMissing: true });
  await mkdir(path.join(root, 'slides/001-title'), { recursive: true });
  await writeFile(outside, 'private');
  await symlink(outside, path.join(root, 'slides/001-title/private.txt'));
  await assert.rejects(
    () => store.readText('slides/001-title/private.txt'),
    (error) => error instanceof ProjectError && error.code === 'INVALID_PATH',
  );
  await assert.rejects(
    () => store.writeTextAtomic('slides/001-title/private.txt', 'overwrite'),
    (error) => error instanceof ProjectError && error.code === 'INVALID_PATH',
  );
  await assert.rejects(() => store.listFiles('slides/001-title'), ProjectError);
});

test('project creation scaffolds a template without overwriting existing project data', async (t) => {
  const root = path.join(await temporaryDirectory(t), 'project');
  const store = await NodeProjectStore.open(root, { createIfMissing: true });
  const project = await new ProjectService(store).create('New Lecture', 'Author');
  assert.equal(project.manifest.title, 'New Lecture');
  assert.match(await store.readText('template/preamble.tex'), /\\usetheme\{default\}/);
  await assert.rejects(() => new ProjectService(store).create('Overwrite?'), ProjectError);
  assert.equal(
    JSON.parse(await readFile(path.join(root, 'slideforge.json'), 'utf8')).title,
    'New Lecture',
  );
});

test('project creation rollback preserves concurrent data in the template directory', async (t) => {
  const root = path.join(await temporaryDirectory(t), 'project');
  const store = await NodeProjectStore.open(root, { createIfMissing: true });
  const writeTextAtomic = store.writeTextAtomic.bind(store);
  store.writeTextAtomic = async (target, contents) => {
    if (target === 'slideforge.json') {
      await writeTextAtomic('template/theme/logo.svg', '<svg/>');
      throw new Error('simulated manifest write failure');
    }
    return writeTextAtomic(target, contents);
  };
  await assert.rejects(
    () => new ProjectService(store).create('New Lecture'),
    (error) => error instanceof ProjectError && error.code === 'STORAGE_ERROR',
  );
  assert.equal(await store.readText('template/theme/logo.svg'), '<svg/>');
  assert.equal(await store.exists('template/preamble.tex'), false);
});
