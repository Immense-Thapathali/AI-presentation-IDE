import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import test from 'node:test';
import { ZipFile } from 'yazl';
import { manifestFingerprint, openPos, projectFingerprint, savePos } from '../.build/documents/pos.js';

async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), 'paper-pos-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function zipFile(path, entries) {
  const file = new ZipFile();
  for (const [name, data, options] of entries) file.addBuffer(Buffer.from(data), name, options);
  file.end();
  await pipeline(file.outputStream, createWriteStream(path));
}

async function workspace(root, name) {
  const path = join(root, name);
  await mkdir(path, { mode: 0o700 });
  return path;
}

test('native package round-trip preserves ordered project, design, editable sources, and binary assets', async (t) => {
  const root = await temporary(t);
  const directory = join(root, 'demo');
  await cp(new URL('../../fixtures/demo-lecture', import.meta.url), directory, { recursive: true });
  const asset = 'assets/field diagram.bin';
  await mkdir(join(directory, 'assets'));
  await writeFile(join(directory, asset), Buffer.from([0, 255, 13, 10, 17]));
  const manifestPath = join(directory, 'slideforge.json');
  const ordered = JSON.parse(await readFile(manifestPath, 'utf8'));
  ordered.slides.reverse();
  await writeFile(manifestPath, JSON.stringify(ordered));

  const archive = join(root, 'Lecture.POS');
  const saved = await savePos(directory, archive);
  const destination = await workspace(root, 'opened');
  const reopened = await openPos(archive, destination);
  assert.deepEqual(reopened, saved);
  assert.equal(reopened.manifest.title, ordered.title);
  assert.equal(reopened.manifest.relationships.project, 'slideforge.json');
  assert.deepEqual(JSON.parse(await readFile(join(destination, 'slideforge.json'), 'utf8')).slides, ordered.slides);
  for (const part of [
    'template/preamble.tex',
    'slides/001-title/slide.tex',
    'slides/002-magnetic-flux/figures/flux.tex',
    'slides/003-faradays-law/figures/induced-voltage.py',
    'slides/004-coil-demo/scene.py',
    'slides/005-lenzs-law/override.tex',
    asset,
  ]) {
    assert.deepEqual(await readFile(join(destination, part)), await readFile(join(directory, part)));
  }
  assert.ok(reopened.manifest.files.every(({ path }) => !path.includes('/build/')));
  assert.equal(await projectFingerprint(destination), manifestFingerprint(reopened.manifest));
});

test('.pos records the compiler and build lock, and packages without a build lock still open', async (t) => {
  const root = await temporary(t);
  const directory = join(root, 'demo');
  await cp(new URL('../../fixtures/demo-lecture', import.meta.url), directory, { recursive: true });
  const manifestPath = join(directory, 'slideforge.json');
  const project = JSON.parse(await readFile(manifestPath, 'utf8'));
  await writeFile(manifestPath, JSON.stringify({ ...project, latexCompiler: 'lualatex' }));

  const archive = join(root, 'compiler.pos');
  const { manifest } = await savePos(directory, archive);
  assert.equal(manifest.buildLock.engine, 'beamer');
  assert.equal(manifest.buildLock.latexCompiler, 'lualatex');
  assert.equal(manifest.buildLock.texPackagesPinned, false);
  const destination = await workspace(root, 'opened');
  assert.deepEqual((await openPos(archive, destination)).manifest.buildLock, manifest.buildLock);
  assert.equal(JSON.parse(await readFile(join(destination, 'slideforge.json'), 'utf8')).latexCompiler, 'lualatex');

  const legacy = { ...manifest };
  delete legacy.buildLock;
  const legacyArchive = join(root, 'legacy.pos');
  await zipFile(legacyArchive, [
    ['manifest.json', JSON.stringify(legacy)],
    ...await Promise.all(legacy.files.map(async ({ path }) => [path, await readFile(join(destination, path))])),
  ]);
  const opened = await openPos(legacyArchive, await workspace(root, 'legacy'));
  assert.equal(opened.manifest.buildLock, undefined);
});

test('native package rejects invalid ZIP, unsupported versions, ambiguous entries, and oversized input', async (t) => {
  const root = await temporary(t);
  const archive = join(root, 'input.pos');
  const bad = async (label, entries, code) => {
    await zipFile(archive, entries);
    await assert.rejects(openPos(archive, await workspace(root, label)), { code });
  };
  await writeFile(archive, 'not a ZIP file');
  await assert.rejects(openPos(archive, await workspace(root, 'not-zip')), { code: 'POS_INVALID' });
  await truncate(archive, 545 * 1024 * 1024);
  await assert.rejects(openPos(archive, await workspace(root, 'too-large')), { code: 'POS_LIMIT' });
  await bad('version', [['manifest.json', '{"format":"paper-os-slides","version":2}']], 'POS_VERSION');
  await bad('duplicate', [['data.txt', 'one'], ['data.txt', 'two']], 'POS_PATH');
  await bad('case', [['Assets/a.txt', 'one'], ['assets/b.txt', 'two']], 'POS_PATH');
  await bad('conflict', [['data', 'one'], ['data/a.txt', 'two']], 'POS_PATH');
  await bad('symlink', [['data.txt', 'not a regular file', { mode: 0o120777 }]], 'POS_INVALID');

  await zipFile(archive, [['aa/marker.txt', 'marker']]);
  const bytes = await readFile(archive);
  const encoded = Buffer.from('aa/marker.txt');
  for (let offset = bytes.indexOf(encoded); offset >= 0; offset = bytes.indexOf(encoded, offset + encoded.length)) {
    Buffer.from('../marker.txt').copy(bytes, offset);
  }
  await writeFile(archive, bytes);
  await assert.rejects(openPos(archive, await workspace(root, 'bad-path')), { code: 'POS_INVALID' });
  await assert.rejects(readFile(join(root, 'marker.txt')), { code: 'ENOENT' });
});

test('missing files, invalid text, and failed replacement leave the original document usable', async (t) => {
  const root = await temporary(t);
  const directory = join(root, 'demo');
  await cp(new URL('../../fixtures/demo-lecture', import.meta.url), directory, { recursive: true });
  const path = join(root, 'lecture.pos');
  const saved = await savePos(directory, path);
  const original = await readFile(path);
  const file = join(directory, 'slides/001-title/slide.tex');
  const contents = await readFile(file);
  const attempt = (expectedArchiveHash = saved.archiveHash) =>
    savePos(directory, path, { previous: saved.manifest, expectedArchiveHash });
  await rm(file);
  await assert.rejects(attempt(), /Missing required project file/);
  await writeFile(file, Buffer.from([0xff]));
  await assert.rejects(attempt(), /Invalid UTF-8 project text/);
  await writeFile(file, `${contents}\n% valid edit\n`);
  await assert.rejects(attempt('0'.repeat(64)), { code: 'POS_CONFLICT' });

  assert.deepEqual(await readFile(path), original);
  assert.ok((await readdir(root)).every((name) => !name.startsWith('.paper-pos-')));
  assert.deepEqual(await openPos(path, await workspace(root, 'reopened')), saved);

  await writeFile(file, `${contents}\n\\includegraphics{assets/missing.png}`);
  const draft = await attempt();
  assert.match(draft.warnings[0], /Missing local asset assets\/missing\.png/);
  assert.deepEqual(await openPos(path, await workspace(root, 'draft')), draft);
});

test('native package rejects missing or modified inventory members', async (t) => {
  const root = await temporary(t);
  const directory = join(root, 'demo');
  await cp(new URL('../../fixtures/maxwell-equations', import.meta.url), directory, { recursive: true });
  const path = join(root, 'lecture.pos');
  const { manifest } = await savePos(directory, path);
  const entries = await Promise.all(manifest.files.map(async (part) => [part.path, await readFile(join(directory, part.path))]));
  const manifestEntry = ['manifest.json', JSON.stringify(manifest)];
  const invalid = join(root, 'inconsistent.pos');
  await zipFile(invalid, [manifestEntry, ...entries.slice(1)]);
  await assert.rejects(openPos(invalid, await workspace(root, 'missing')), /inventory or SHA-256/);
  const [name, data] = entries[0];
  data[0] ^= 1;
  await zipFile(invalid, [manifestEntry, [name, data], ...entries.slice(1)]);
  await assert.rejects(openPos(invalid, await workspace(root, 'modified')), /inventory or SHA-256/);
});

test('process interruption before package publication preserves the previous document', async (t) => {
  const root = await temporary(t);
  const directory = join(root, 'demo');
  await cp(new URL('../../fixtures/demo-lecture', import.meta.url), directory, { recursive: true });
  const path = join(root, 'lecture.pos');
  const saved = await savePos(directory, path);
  const original = await readFile(path);
  const source = join(directory, 'slides/001-title/slide.tex');
  await writeFile(source, `${await readFile(source, 'utf8')}\n% change before interruption\n`);
  const packageModule = new URL('../.build/documents/pos.js', import.meta.url).href;
  const program = `
    import fs from 'node:fs/promises';
    import { syncBuiltinESMExports } from 'node:module';
    fs.rename = () => process.exit(77);
    syncBuiltinESMExports();
    const { savePos } = await import(${JSON.stringify(packageModule)});
    await savePos(${JSON.stringify(directory)}, ${JSON.stringify(path)}, ${JSON.stringify({
      previous: saved.manifest,
      expectedArchiveHash: saved.archiveHash,
    })});
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', program], {
    stdio: 'ignore',
    windowsHide: true,
  });
  assert.deepEqual(await once(child, 'close'), [77, null]);
  assert.deepEqual(await readFile(path), original);
  assert.deepEqual(await openPos(path, await workspace(root, 'recovered')), saved);
});
