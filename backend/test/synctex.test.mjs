import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers/promises';
import { URL } from 'node:url';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createServer } from '../.build/server/app.js';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';
import { locateSource, refineFrameLine } from '../.build/core/source-location.js';
import { decodeSyncTex, findSyncTexHit, parseSyncTex, relativizeSyncTex } from '../.build/core/synctex.js';
process.env.KERNOVA_TRUST_ALL_PROJECTS = '1';

const fixtureUrl = new URL('./fixtures/beamer-frame.synctex', import.meta.url);
const fixture = await readFile(fixtureUrl, 'utf8');
const SLIDE = 'slides/001-x';
const SOURCE = [
  '\\begin{frame}{Flux}',
  '  Alphaword first line. % Betaword',
  '',
  '  \\item Betaword item',
  '  Alphaword again',
  '\\end{frame}',
  '',
].join('\n');

async function temporary(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'paper-synctex-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('the SyncTeX parser finds line-sized boxes and ignores page scaffolding', () => {
  const document = parseSyncTex(fixture);
  assert.equal(document.inputs.get(2), `${SLIDE}/slide.tex`);
  const any = () => true;
  assert.deepEqual(findSyncTexHit(document, 1, 50, 50, any, 100), { input: `${SLIDE}/slide.tex`, line: 6 });
  // The nearest record inside the box wins over the box itself.
  assert.deepEqual(findSyncTexHit(document, 1, 150, 100, any, 100), { input: 'template/extra.tex', line: 3 });
  assert.equal(findSyncTexHit(document, 1, 50, 200, any, 100), null, 'blank area');
  assert.equal(findSyncTexHit(document, 2, 50, 50, any, 100), null, 'unknown page');
  assert.equal(findSyncTexHit(document, 1, 50, 50, () => false, 100), null, 'rejected input');
  assert.throws(() => parseSyncTex('not synctex'), /Unsupported/);
});

test('temporary workspace paths become project-relative and others stay absolute', () => {
  const text = [
    'SyncTeX Version:1',
    'Input:1:/tmp/real-build-AB/./slides/001-x/slide.tex',
    'Input:2:/private/tmp/real-build-AB/template/preamble.tex',
    'Input:3:/usr/share/texmf/beamer.cls',
    'Input:4:/tmp/real-build-AB/../secret.tex',
    'Content:',
    '',
  ].join('\n');
  const rewrite = (value, roots, insensitive) =>
    parseSyncTex(decodeSyncTex(relativizeSyncTex(gzipSync(value), roots, insensitive))).inputs;
  assert.deepEqual([...rewrite(text, ['/tmp/real-build-AB', '/private/tmp/real-build-AB']).values()], [
    'slides/001-x/slide.tex',
    'template/preamble.tex',
    '/usr/share/texmf/beamer.cls',
    '/tmp/secret.tex',
  ]);
  const windows = 'SyncTeX Version:1\r\nInput:1:c:\\Temp\\Build\\slides\\001-x\\slide.tex\r\nContent:\r\n';
  assert.equal(rewrite(windows, ['C:\\Temp\\build'], true).get(1), 'slides/001-x/slide.tex');
});

test('beamer frame hits are refined to the line holding the clicked word', () => {
  const word = (text, ordinal = 0) => ({ text, ordinal });
  assert.deepEqual(refineFrameLine(SOURCE, 6, word('Betaword')), { line: 4, precision: 'line' });
  assert.deepEqual(refineFrameLine(SOURCE, 6, word('Alphaword', 1)), { line: 5, precision: 'line' });
  assert.deepEqual(refineFrameLine(SOURCE, 6, word('item')), { line: 4, precision: 'line' });
  assert.deepEqual(refineFrameLine(SOURCE, 6, word('absent')), { line: 1, precision: 'frame' });
  assert.deepEqual(refineFrameLine(SOURCE, 6, null), { line: 1, precision: 'frame' });
  assert.deepEqual(refineFrameLine(SOURCE, 3, word('Betaword')), { line: 3, precision: 'line' });
  assert.deepEqual(refineFrameLine(SOURCE, null, word('again')), { line: 5, precision: 'line' });
  assert.equal(refineFrameLine('no frames', null, null), null);
});

async function onePagePdf() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([400, 250]);
  page.drawText('Betaword', { x: 40, y: 200, size: 10, font: await pdf.embedFont(StandardFonts.Helvetica) });
  return pdf.save();
}

test('lookup refines the slide source and rejects paths outside the project', async (t) => {
  const root = await temporary(t);
  const project = path.join(root, 'project');
  await mkdir(path.join(project, SLIDE), { recursive: true });
  await mkdir(path.join(project, 'template'));
  await writeFile(path.join(project, SLIDE, 'slide.tex'), SOURCE);
  await writeFile(path.join(root, 'secret.tex'), 'secret');
  let linked = true;
  try {
    await symlink(path.join(root, 'secret.tex'), path.join(project, 'template/link.tex'));
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOSYS', 'EINVAL'].includes(error?.code)) throw error;
    linked = false;
    t.diagnostic(`Symlink assertion not run: the OS did not permit the fixture (${error.code}).`);
  }
  const pdf = await onePagePdf();
  const store = await NodeProjectStore.open(project);
  const locate = (input, x = 50, y = 50) => locateSource({
    store,
    slideDirectory: SLIDE,
    sourceFilename: 'slide.tex',
    syncTex: gzipSync(fixture.replace(`Input:2:${SLIDE}/slide.tex`, `Input:2:${input}`)),
    pdf,
    query: { page: 1, x, y },
  });

  assert.deepEqual(await locate(`${SLIDE}/slide.tex`), { found: true, path: `${SLIDE}/slide.tex`, line: 4, precision: 'line' });
  // Fragile frames are recorded against a temporary .vrb file.
  assert.equal((await locate(`${SLIDE}/build/_wrapper.vrb`)).line, 4);
  for (const outside of [path.join(root, 'secret.tex'), '../secret.tex', `${SLIDE}/build/other.tex`, 'missing.tex']) {
    assert.deepEqual(await locate(outside), { found: false }, outside);
  }
  if (linked) await assert.rejects(locate('template/link.tex'), { code: 'INVALID_PATH' });
  await assert.rejects(
    locateSource({
      store, slideDirectory: SLIDE, sourceFilename: 'slide.tex',
      syncTex: gzipSync(fixture), pdf, query: { page: 9, x: 0, y: 0 },
    }),
    { code: 'INVALID_REQUEST' },
  );
});

async function waitForJob(app, id) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const job = (await app.inject(`/api/jobs/${id}`)).json();
    if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
    await setTimeout(50);
  }
  throw new Error(`Job ${id} timed out.`);
}

async function projectWithSlide(t, app, create = {}) {
  const directory = path.join(await temporary(t), 'lecture');
  await app.inject({ method: 'POST', url: '/api/project/create', payload: { path: directory, title: 'Map', ...create } });
  const slide = (await app.inject({ method: 'POST', url: '/api/slides', payload: { type: 'text', title: 'X' } })).json();
  return { directory, slide };
}

const build = async (app, slideId, force = false) => {
  const job = await app.inject({ method: 'POST', url: '/api/builds', payload: { scope: 'slide', slideId, force } });
  return waitForJob(app, job.json().id);
};

const lookup = (app, id, query = 'page=1&x=10&y=10') =>
  app.inject(`/api/slides/${id}/source-location?${query}`);

const missing = { found: false, state: 'missing', version: null, path: null, error: null };

test('the endpoint refuses mock builds, Typst decks and bad input', async (t) => {
  const app = await createServer({
    logger: false,
    builderMode: 'mock',
    detectTools: async () => ({ latex: missing, python: missing, manim: missing, ffmpeg: missing, typst: missing }),
  });
  t.after(() => app.close());
  const { slide } = await projectWithSlide(t, app);
  await build(app, slide.id);
  const response = await lookup(app, slide.id);
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().error.code, 'SOURCE_MAP_UNAVAILABLE');
  assert.match(response.json().error.message, /mock/);
  for (const query of ['page=0&x=1&y=1', 'page=1&x=a&y=1', 'page=1&x=1', 'page=1.5&x=1&y=1']) {
    assert.equal((await lookup(app, slide.id, query)).statusCode, 400, query);
  }
});

function findLatex() {
  try {
    const latex = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['pdflatex']).toString().split(/\r?\n/)[0];
    execFileSync('kpsewhich', ['beamer.cls']);
    return latex;
  } catch {
    return null;
  }
}

/** Real TeX when present; the other tools are never run for a text slide without figures. */
function realTools(latex) {
  const ready = (toolPath) => ({ found: true, state: 'ready', version: '1', path: toolPath, error: null });
  const compiler = (name) => {
    try {
      return ready(execFileSync(process.platform === 'win32' ? 'where' : 'which', [name]).toString().split(/\r?\n/)[0]);
    } catch {
      return missing;
    }
  };
  return {
    latex: ready(latex),
    latexCompilers: { pdflatex: ready(latex), xelatex: compiler('xelatex'), lualatex: compiler('lualatex') },
    python: ready(latex),
    manim: ready(latex),
    ffmpeg: ready(latex),
    typst: missing,
  };
}

const latex = findLatex();

test('Typst decks report that source positions are unavailable', async (t) => {
  const app = await createServer({
    logger: false,
    builderMode: 'real',
    detectTools: async () => realTools(process.execPath),
  });
  t.after(() => app.close());
  const { slide } = await projectWithSlide(t, app, { engine: 'typst' });
  const response = await lookup(app, slide.id);
  assert.equal(response.json().error.code, 'SOURCE_MAP_UNAVAILABLE');
  assert.match(response.json().error.message, /Typst/);
});

/** Position of a word on page 1 in PDF points from the top-left corner. */
async function wordPosition(bytes, word, pageNumber = 1) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: Uint8Array.from(bytes), verbosity: 0 });
  const page = await (await task.promise).getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const item = (await page.getTextContent()).items.find((entry) => entry.str?.includes(word));
  assert.ok(item, `PDF text ${word}`);
  const [left, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
  const offset = (item.str.indexOf(word) + word.length / 2) / item.str.length * item.width;
  await task.destroy();
  return `page=${pageNumber}&x=${left + offset}&y=${baseline - 2}`;
}

for (const compiler of ['pdflatex', 'xelatex', 'lualatex']) {
  const skip = !latex ? 'pdflatex with beamer is not installed'
    : compiler !== 'pdflatex' && realTools(latex).latexCompilers[compiler].state !== 'ready';
  test(`a real ${compiler} build maps clicks on known text to slide.tex lines`, { skip }, async (t) => {
    const app = await createServer({ logger: false, builderMode: 'real', detectTools: async () => realTools(latex) });
    t.after(() => app.close());
    const { directory, slide } = await projectWithSlide(t, app, { latexCompiler: compiler });
    const sourcePath = `slides/${slide.id}/slide.tex`;
    await writeFile(path.join(directory, sourcePath), [
      '\\begin{frame}{Heading}', // 1
      '  Alpha paragraph.', // 2
      '', // 3
      '  \\begin{itemize}', // 4
      '    \\item Bravo item', // 5
      '    \\item Charlie item', // 6
      '  \\end{itemize}', // 7
      '\\end{frame}', // 8
      '\\begin{frame}[fragile]{Code}', // 9
      '\\begin{verbatim}', // 10
      'delta = 1', // 11
      '\\end{verbatim}', // 12
      '\\end{frame}', // 13
      '',
    ].join('\n'));
    // The managed toolchain check needs a compiler path for the deck's engine only.
    const job = await build(app, slide.id);
    assert.equal(job.status, 'succeeded', JSON.stringify((await app.inject('/api/diagnostics')).json()));

    const output = path.join(directory, `slides/${slide.id}/build`);
    const pdf = await readFile(path.join(output, 'slide.pdf'));
    const sourceMap = await readFile(path.join(output, 'slide.synctex.gz'));
    const meta = JSON.parse(await readFile(path.join(output, 'meta.json'), 'utf8'));
    assert.equal(meta.synctexHash, createHash('sha256').update(sourceMap).digest('hex'));
    assert.ok(!decodeSyncTex(sourceMap).includes('slideforge-real-'), 'temporary paths are rewritten');

    for (const [word, page, line] of [['Heading', 1, 1], ['Alpha', 1, 2], ['Bravo', 1, 5], ['Charlie', 1, 6], ['delta', 2, 11]]) {
      const response = await lookup(app, slide.id, await wordPosition(pdf, word, page));
      assert.deepEqual(response.json(), { found: true, path: sourcePath, line, precision: 'line' }, word);
    }
    assert.deepEqual((await lookup(app, slide.id, 'page=1&x=300&y=215')).json(), { found: false });

    await writeFile(path.join(directory, sourcePath), '\\begin{frame}Changed\\end{frame}\n');
    const stale = await lookup(app, slide.id);
    assert.equal(stale.statusCode, 409, stale.body);
    assert.equal(stale.json().error.code, 'OUTPUT_STALE');

    await build(app, slide.id);
    await writeFile(path.join(output, 'slide.synctex.gz'), Buffer.from('other build'));
    assert.equal((await lookup(app, slide.id)).json().error.code, 'SOURCE_MAP_UNAVAILABLE');
  });
}
