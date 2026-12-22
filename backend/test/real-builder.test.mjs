import assert from 'node:assert/strict';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { BuildService } from '../.build/core/build-service.js';
import { DiagnosticStore } from '../.build/core/diagnostic-store.js';
import { JobQueue } from '../.build/core/job-queue.js';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';
import { ProjectService } from '../.build/core/project-service.js';
import { SlideService } from '../.build/core/slide-service.js';
import { detectToolchain } from '../.build/server/toolchain.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

async function waitForJob(queue, id) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const job = queue.get(id);
    if (job && ['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
    await sleep(25);
  }
  assert.fail(`Job ${id} did not finish in time.`);
}

async function setUpRealProject(t) {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-real-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const projectPath = path.join(temporaryDirectory, 'demo-lecture');
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });

  const store = await NodeProjectStore.open(projectPath);
  const project = new ProjectService(store);
  const slides = new SlideService(project, store);
  const queue = new JobQueue(() => {});
  const toolchain = await detectToolchain();
  const builds = new BuildService(
    project,
    store,
    queue,
    new DiagnosticStore(),
    projectPath,
    'real',
    () => {},
    {
      pdflatexPath: toolchain.latex.path,
      latexmkPath: toolchain.latexmk.path,
      chktexPath: toolchain.chktex.path,
      pdftoppmPath: toolchain.pdftoppm.path,
      pythonPath: toolchain.python.path,
      ruffPath: toolchain.ruff.path,
    },
  );
  t.after(() => queue.close());
  return { store, project, slides, queue, builds, toolchain };
}

test('real builder compiles the demo lecture\'s text slides with TikZ and matplotlib figures', async (t) => {
  const toolchain = await detectToolchain();
  if (!toolchain.latex.found) {
    t.skip('pdflatex was not found on PATH; skipping the real-compile integration test.');
    return;
  }

  const { store, queue, builds } = await setUpRealProject(t);

  const tikzJob = await builds.buildSlide('002-magnetic-flux', true);
  const tikzResult = await waitForJob(queue, tikzJob.id);
  assert.equal(tikzResult.status, 'succeeded', JSON.stringify(queue.logsFor(tikzJob.id, 200)));
  assert.ok(await store.exists('slides/002-magnetic-flux/build/slide.pdf'));
  assert.ok(await store.exists('slides/002-magnetic-flux/build/figures/flux.pdf'), 'expected the TikZ figure to compile to a PDF');
  const tikzMeta = JSON.parse(await store.readText('slides/002-magnetic-flux/build/meta.json'));
  assert.equal(tikzMeta.builderMode, 'real');
  assert.equal(tikzMeta.pageCount, 1);

  const skipMatplotlib = !toolchain.python.found;
  if (!skipMatplotlib) {
    const faradayJob = await builds.buildSlide('003-faradays-law', true);
    const faradayResult = await waitForJob(queue, faradayJob.id);
    assert.equal(faradayResult.status, 'succeeded', JSON.stringify(queue.logsFor(faradayJob.id, 200)));
    const pdfBytes = await store.readBinary('slides/003-faradays-law/build/slide.pdf');
    const document = await PDFDocument.load(pdfBytes);
    assert.equal(document.getPageCount(), 3, 'expected one page per \\pause step plus the first');
    assert.ok(
      await store.exists('slides/003-faradays-law/build/figures/induced-voltage.png'),
      'expected the matplotlib figure to render to a PNG',
    );
  }

  const snapshot = await builds.projectSnapshot();
  const titleSlide = snapshot.slides.find((slide) => slide.id === '001-title');
  assert.equal(titleSlide.status, 'never-built');
});

test('a slide with a real LaTeX error produces a diagnostic with file and line', async (t) => {
  const toolchain = await detectToolchain();
  if (!toolchain.latex.found) {
    t.skip('pdflatex was not found on PATH; skipping the real-compile integration test.');
    return;
  }

  const { store, slides, queue, builds } = await setUpRealProject(t);
  const created = await slides.create('text', 'Broken Slide');
  await store.writeTextAtomic(
    `slides/${created.id}/slide.tex`,
    [
      '\\begin{frame}{Broken}',
      '  \\badundefinedcommand{argument}',
      '\\end{frame}',
      '',
    ].join('\n'),
  );

  const job = await builds.buildSlide(created.id, true);
  const result = await waitForJob(queue, job.id);
  assert.equal(result.status, 'failed');

  const diagnostics = builds.diagnosticsFor(created.id);
  const compileError = diagnostics.find((diagnostic) => diagnostic.source === 'latex' && diagnostic.file);
  assert.ok(compileError, `expected a LaTeX diagnostic with a file: ${JSON.stringify(diagnostics)}`);
  assert.match(compileError.file, /slide\.tex$/);
  assert.equal(typeof compileError.line, 'number');
  assert.match(compileError.message, /Undefined control sequence|undefined/i);
});
