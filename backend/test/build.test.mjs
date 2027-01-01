import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { PDFArray, PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { assembleDeck } from '../.build/core/deck-assembler.js';
import { parseSlideRange, slideNumbers } from '../.build/core/slide-numbers.js';
import { createServer } from '../.build/server/app.js';
import { hashInputs } from '../.build/core/hash-service.js';
import { EventHub } from '../.build/server/event-hub.js';
import { detectToolchain } from '../.build/server/toolchain.js';
import { DiagnosticStore } from '../.build/core/diagnostic-store.js';
import { BuildService } from '../.build/core/build-service.js';
import { JobQueue } from '../.build/core/job-queue.js';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';
import { ProjectService } from '../.build/core/project-service.js';
import { SlideService } from '../.build/core/slide-service.js';
import { RealBuilder } from '../.build/builders/real-builder.js';
import { getEngine } from '../.build/engines/index.js';
import { SLIDE_LAYOUTS } from '../.build/engines/layouts.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
// These tests build projects they create themselves.
process.env.KERNOVA_TRUST_ALL_PROJECTS = '1';

// XeLaTeX/LuaLaTeX are optional, so only the single-tool entries must be ready.
const notReady = (tools) =>
  Object.entries(tools).some(([name, tool]) => name !== 'latexCompilers' && tool.state !== 'ready');

const noTools = {
  latex: { found: false, state: 'missing', version: null, path: null, error: null },
  python: { found: false, state: 'missing', version: null, path: null, error: null },
  manim: { found: false, state: 'missing', version: null, path: null, error: null },
  ffmpeg: { found: false, state: 'missing', version: null, path: null, error: null },
  typst: { found: false, state: 'missing', version: null, path: null, error: null },
};

// A killed orphan may linger as a zombie until reaped, which still answers kill(0).
function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return !(existsSync(`/proc/${pid}/stat`) && / Z /.test(readFileSync(`/proc/${pid}/stat`, 'utf8')));
  } catch {
    return false;
  }
}

// Cold-cache real builds can exceed two minutes on hosted Intel Macs.
const REAL_BUILD_TIMEOUT_MS = 300_000;

async function waitForJob(app, id, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await app.inject({ method: 'GET', url: `/api/jobs/${id}` });
    assert.equal(response.statusCode, 200, response.body);
    const job = response.json();
    if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
    await setTimeout(25);
  }
  assert.fail(`Job ${id} did not finish in time.`);
}

async function startBuild(app, payload) {
  const response = await app.inject({ method: 'POST', url: '/api/builds', payload });
  assert.equal(response.statusCode, 202, response.body);
  return response.json();
}

test('real slide workspaces expose assets to both engines without running a compiler', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-assets-build-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = await NodeProjectStore.open(directory);
  const bytes = Buffer.from('89504e470d0a1a0a', 'hex');
  await store.writeBinaryAtomic('assets/plot.png', bytes);
  const tools = { latexCompilers: { pdflatex: 'fake-pdflatex' }, typst: 'fake-typst' };
  const builder = new RealBuilder(store, tools);
  const context = { log() {}, setProgress() {} };
  for (const [id, reference] of [
    ['beamer', '\\includegraphics{assets/plot.png}'],
    ['typst', '#image("/assets/plot.png")'],
  ]) {
    const engine = getEngine(id);
    const slide = { id: '001-image', type: 'text', source: engine.sourceFilename, override: null };
    const sourcePath = `slides/${slide.id}/${slide.source}`;
    await store.writeTextAtomic(sourcePath, reference);
    for (const [file, content] of Object.entries(engine.templateFiles)) {
      await store.writeTextAtomic(file, content);
    }
    const metadata = await builder.buildText(slide, 'test-hash', context, {
      ...engine,
      compile: (options) => engine.compile({
        ...options,
        run: async (_executable, args) => {
          const compilerRoot = id === 'typst' ? args[args.indexOf('--root') + 1] : options.workspace;
          assert.equal(compilerRoot, options.workspace);
          assert.equal(await readFile(path.join(compilerRoot, sourcePath), 'utf8'), reference);
          assert.deepEqual(await readFile(path.join(compilerRoot, 'assets/plot.png')), bytes);
          const pdf = await PDFDocument.create();
          pdf.addPage();
          await writeFile(path.join(options.outputDirectory, '_wrapper.pdf'), await pdf.save());
        },
      }),
    });
    assert.equal(metadata.pageCount, 1);
  }
});

test('cancelling a running build publishes the slide status it falls back to', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-cancel-status-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await cp(path.join(root, 'fixtures/demo-lecture'), directory, { recursive: true });
  await rm(path.join(directory, 'slides/001-title/build'), { recursive: true, force: true });
  const store = await NodeProjectStore.open(directory);
  const project = new ProjectService(store);
  const statuses = [];
  let jobId;
  const queue = new JobQueue((event, data) => { if (event === 'job.created') jobId = data.job.id; });
  t.after(() => queue.close());
  const builds = new BuildService(project, store, queue, new DiagnosticStore(), directory, 'mock', (event, data) => {
    if (event !== 'slide.status') return;
    statuses.push(data.status);
    if (data.status === 'building') queue.cancel(jobId);
  });

  await builds.buildSlide('001-title', true);
  while (!['succeeded', 'failed', 'cancelled'].includes(queue.get(jobId).status)) await setTimeout(5);

  assert.equal(queue.get(jobId).status, 'cancelled');
  assert.deepEqual(statuses, ['building', 'never-built']);
});

test('jobs name their compiler, mode, and slide, and cache hits keep compiler warnings', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-job-details-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await cp(path.join(root, 'fixtures/demo-lecture'), directory, { recursive: true });
  const events = new EventHub();
  const slideIds = [];
  const logs = [];
  events.subscribe(({ event, data }) => {
    if (event === 'job.updated') slideIds.push(data.job.currentSlideId);
    if (event === 'job.log') logs.push(data);
  });
  const app = await createServer({ projectPath: directory, builderMode: 'mock', detectTools: async () => noTools, events, logger: false });
  t.after(() => app.close());

  const all = await startBuild(app, { scope: 'all' });
  assert.equal(all.compiler, 'pdflatex');
  assert.equal(all.builderMode, 'mock');
  assert.equal((await waitForJob(app, all.id)).currentSlideId, null);
  assert.ok(slideIds.includes('001-title'));
  assert.ok(logs.length > 0 && logs.every((entry) => !Number.isNaN(Date.parse(entry.timestamp))));

  const metadataPath = path.join(directory, 'slides/001-title/build/meta.json');
  const metadata = JSON.parse(await readFile(metadataPath, 'utf8'));
  const warning = { id: 'w1', severity: 'warning', source: 'latex', message: 'Overfull \\vbox', slideId: '001-title', file: null, line: null };
  await writeFile(metadataPath, JSON.stringify({ ...metadata, warnings: [warning] }));
  const cached = await startBuild(app, { scope: 'slide', slideId: '001-title' });
  assert.equal(cached.currentSlideId, '001-title');
  assert.equal((await waitForJob(app, cached.id)).status, 'succeeded');
  const diagnostics = await app.inject({ method: 'GET', url: '/api/diagnostics' });
  assert.match(diagnostics.body, /Overfull/);
});

test('speaker notes edits keep built slides ready, including builds from older versions', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-notes-hash-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await cp(path.join(root, 'fixtures/demo-lecture'), directory, { recursive: true });
  const app = await createServer({ projectPath: directory, builderMode: 'mock', detectTools: async () => noTools, logger: false });
  t.after(() => app.close());
  const slideId = '001-title';
  const status = async () => (await app.inject('/api/project')).json().slides.find(({ id }) => id === slideId).status;
  const patch = async (payload) => {
    const response = await app.inject({ method: 'PATCH', url: `/api/slides/${slideId}`, payload });
    assert.equal(response.statusCode, 200, response.body);
  };
  const build = async () => {
    const job = await startBuild(app, { scope: 'slide', slideId });
    assert.equal((await waitForJob(app, job.id)).status, 'succeeded');
  };

  await build();
  await patch({ notes: 'A new reminder.' });
  assert.equal(await status(), 'ready');

  // Older versions hashed slide.json byte for byte, notes included.
  const files = {};
  for (const file of [`slides/${slideId}/slide.json`, `slides/${slideId}/slide.tex`, 'template/preamble.tex']) {
    files[file] = (await readFile(path.join(directory, file))).toString('base64');
  }
  const metadataPath = path.join(directory, `slides/${slideId}/build/meta.json`);
  const metadata = JSON.parse(await readFile(metadataPath, 'utf8'));
  const legacyHash = await hashInputs(files);
  await writeFile(metadataPath, JSON.stringify({ ...metadata, inputHash: legacyHash }));
  assert.equal(await status(), 'ready');
  assert.notEqual(JSON.parse(await readFile(metadataPath, 'utf8')).inputHash, legacyHash);
  await patch({ notes: '' });
  assert.equal(await status(), 'ready');

  await patch({ title: 'A different title' });
  assert.equal(await status(), 'stale');
});

test('asset edits make cached text builds stale', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-assets-cache-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const projectPath = path.join(directory, 'deck');
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
  const app = await createServer({ projectPath, builderMode: 'mock', detectTools: async () => noTools, logger: false });
  t.after(() => app.close());
  const upload = await app.inject({
    method: 'POST', url: '/api/assets?filename=plot.png',
    headers: { 'content-type': 'application/octet-stream' },
    payload: Buffer.from('89504e470d0a1a0a', 'hex'),
  });
  assert.equal(upload.statusCode, 201, upload.body);
  const slideId = '001-title';
  const build = await startBuild(app, { scope: 'slide', slideId });
  assert.equal((await waitForJob(app, build.id)).status, 'succeeded');
  await writeFile(path.join(projectPath, upload.json().path), Buffer.from('89504e470d0a1a0a01', 'hex'));
  const project = await app.inject('/api/project');
  assert.equal(project.json().slides.find(({ id }) => id === slideId).status, 'stale');
});

test('real Beamer and Typst compile an uploaded PNG in previews and full decks', { timeout: 300_000 }, async (t) => {
  const tools = await detectToolchain();
  if (notReady(tools)) {
    if (process.env.SLIDEFORGE_REQUIRE_TOOLCHAIN === '1') assert.fail(JSON.stringify(tools));
    t.skip('The managed toolchain is not installed and ready.');
    return;
  }
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-assets-real-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const app = await createServer({ builderMode: 'real', detectTools: async () => tools, logger: false });
  t.after(() => app.close());
  const image = await readFile(path.join(root, 'frontend/src/assets/mock/poster.png'));
  for (const engine of ['beamer', 'typst']) {
    const projectPath = path.join(directory, engine);
    const project = await app.inject({
      method: 'POST', url: '/api/project/create',
      payload: { path: projectPath, title: 'Asset test', engine },
    });
    assert.equal(project.statusCode, 201, project.body);
    const slide = await app.inject({
      method: 'POST', url: '/api/slides', payload: { type: 'text', title: 'Imported asset' },
    });
    assert.equal(slide.statusCode, 201, slide.body);
    const slideId = slide.json().id;
    const upload = await app.inject({
      method: 'POST', url: '/api/assets?filename=Imported.PNG',
      headers: { 'content-type': 'application/octet-stream' }, payload: image,
    });
    assert.equal(upload.statusCode, 201, upload.body);
    const assetPath = upload.json().path;
    const source = engine === 'beamer'
      ? `\\begin{frame}\n\\includegraphics{${assetPath}}\n\\end{frame}\n`
      : `== Imported asset\n#image("/${assetPath}")\n`;
    await writeFile(path.join(projectPath, 'slides', slideId, getEngine(engine).sourceFilename), source);
    const single = await startBuild(app, { scope: 'slide', slideId });
    const result = await waitForJob(app, single.id, REAL_BUILD_TIMEOUT_MS);
    assert.equal(result.status, 'succeeded', JSON.stringify(result));
    const preview = await app.inject(`/artifacts/${slideId}/build/slide.pdf`);
    assert.equal(preview.statusCode, 200, preview.body);
    const deck = await startBuild(app, { scope: 'all', force: true });
    const all = await waitForJob(app, deck.id, REAL_BUILD_TIMEOUT_MS);
    assert.equal(all.status, 'succeeded', JSON.stringify(all));
    assert.equal((await PDFDocument.load(await readFile(path.join(projectPath, 'build/deck.pdf')))).getPageCount(), 1);
  }
});

test('all slide layouts build in real Beamer and Typst without Beamer overfull warnings', { timeout: 300_000 }, async (t) => {
  const tools = await detectToolchain();
  if (tools.latex.state !== 'ready' || tools.typst.state !== 'ready') {
    if (process.env.SLIDEFORGE_REQUIRE_TOOLCHAIN === '1') assert.fail(JSON.stringify(tools));
    t.skip('The managed Beamer and Typst compilers are not installed and ready.');
    return;
  }
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-layouts-real-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const engine of ['beamer', 'typst']) {
    const projectPath = path.join(directory, engine);
    const store = await NodeProjectStore.open(projectPath, { createIfMissing: true });
    const project = new ProjectService(store);
    const slides = new SlideService(project, store);
    await project.create('Layout test', '', engine);
    // Text layouts contain no generated figures or video, so only the text compilers are needed.
    const unused = path.join(directory, 'unused');
    const builder = new RealBuilder(store, {
      latex: tools.latex.path,
      latexCompilers: { pdflatex: tools.latex.path },
      typst: tools.typst.path,
      python: unused,
      manim: unused,
      ffmpeg: unused,
    });
    for (const layout of SLIDE_LAYOUTS) {
      const label = `${engine} ${layout}`;
      const { id } = await slides.create('text', `${layout}: #1 & "data"`, undefined, layout);
      const slide = await project.readSlide(id);
      const logs = [];
      const context = { signal: t.signal, log: (_stream, line) => logs.push(line), setProgress() {} };
      const result = await builder.buildText(slide, 'test-hash', context, getEngine(engine)).catch((cause) => {
        throw new Error(`${label}\n${logs.join('\n')}`, { cause });
      });
      if (engine === 'beamer') assert.doesNotMatch(logs.join('\n'), /Overfull \\[hv]box\b/i, label);
      assert.equal(result.pageCount, 1, label);
    }
  }
});

test('cancelling a real build kills the whole process tree', {
  skip: process.platform === 'win32',
  timeout: 20_000,
}, async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-kill-'));
  const pidFile = path.join(directory, 'pid');
  const manim = path.join(directory, 'manim');
  // The grandchild ignores SIGTERM and holds no pipes, so only the group SIGKILL ends it.
  // Builds run with a PATH limited to tool directories, so sleep needs an absolute path.
  const sleep = execFileSync('sh', ['-c', 'command -v sleep'], { encoding: 'utf8' }).trim();
  await writeFile(manim, `#!/bin/sh
(trap '' TERM; exec ${sleep} 30) >/dev/null 2>&1 &
echo $! > '${pidFile}'
wait
`, { mode: 0o755 });
  let pid;
  t.after(async () => {
    if (pid && isRunning(pid)) process.kill(pid, 'SIGKILL');
    await rm(directory, { recursive: true, force: true });
  });

  const controller = new globalThis.AbortController();
  const builder = new RealBuilder(
    { listFiles: async () => [], exists: async () => false },
    { manim, python: manim, latex: manim, ffmpeg: manim },
  );
  const build = builder.buildVideo(
    { id: '001-demo', scene: 'scene.py', sceneClass: 'Demo' },
    'low',
    'hash',
    { signal: controller.signal, log: () => {}, setProgress: () => {} },
  );
  let settled = false;
  const rejected = assert.rejects(build, { name: 'AbortError' }).finally(() => { settled = true; });
  while (!pid && !settled) {
    pid = Number(await readFile(pidFile, 'utf8').catch(() => ''));
    await setTimeout(10);
  }
  controller.abort();
  await rejected;
  while (isRunning(pid)) await setTimeout(50);
});

test('explicit real mode builds trusted LaTeX figures and Manim sources from an opened POS', async (t) => {
  const tools = await detectToolchain();
  if (notReady(tools)) {
    if (process.env.SLIDEFORGE_REQUIRE_TOOLCHAIN === '1') assert.fail(JSON.stringify(tools));
    t.skip('The managed toolchain is not installed and ready.');
    return;
  }

  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-real-build-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const projectPath = path.join(temporaryDirectory, 'demo lecture');
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
  const app = await createServer({
    projectPath,
    builderMode: 'real',
    detectTools: async () => tools,
    logger: false,
  });
  t.after(() => app.close());
  const archive = path.join(temporaryDirectory, 'demo lecture.pos');
  const saved = await app.inject({ method: 'POST', url: '/api/project/package', payload: { path: archive } });
  assert.equal(saved.statusCode, 200, saved.body);
  const opened = await app.inject({ method: 'POST', url: '/api/project/open', payload: { path: archive } });
  assert.equal(opened.statusCode, 200, opened.body);
  assert.deepEqual((await app.inject('/api/jobs')).json().jobs, []);

  const artifact = async (file) => {
    const response = await app.inject(`/artifacts/${file}`);
    assert.equal(response.statusCode, 200, response.body);
    return response.rawPayload;
  };

  const titleBuild = await startBuild(app, { scope: 'slide', slideId: '001-title' });
  const titleJob = await waitForJob(app, titleBuild.id, REAL_BUILD_TIMEOUT_MS);
  assert.equal(titleJob.status, 'succeeded', JSON.stringify(titleJob));

  const tikzBuild = await startBuild(app, { scope: 'slide', slideId: '002-magnetic-flux' });
  const tikzJob = await waitForJob(app, tikzBuild.id, REAL_BUILD_TIMEOUT_MS);
  const tikzDiagnostics = await app.inject({
    method: 'GET',
    url: '/api/diagnostics?slideId=002-magnetic-flux',
  });
  assert.equal(tikzJob.status, 'succeeded', `${JSON.stringify(tikzJob)} ${tikzDiagnostics.body}`);
  const tikzMetadata = JSON.parse((await artifact('002-magnetic-flux/build/meta.json')).toString('utf8'));
  assert.equal(tikzMetadata.builderMode, 'real');
  assert.ok(tikzMetadata.pageCount > 0);
  assert.ok((await artifact('002-magnetic-flux/build/figures/flux.pdf')).subarray(0, 4).equals(Buffer.from('%PDF')));

  const pythonFigureBuild = await startBuild(app, { scope: 'slide', slideId: '003-faradays-law' });
  const pythonFigureJob = await waitForJob(app, pythonFigureBuild.id, REAL_BUILD_TIMEOUT_MS);
  const pythonFigureDiagnostics = await app.inject({
    method: 'GET',
    url: '/api/diagnostics?slideId=003-faradays-law',
  });
  assert.equal(
    pythonFigureJob.status,
    'succeeded',
    `${JSON.stringify(pythonFigureJob)} ${pythonFigureDiagnostics.body}`,
  );
  assert.ok((await artifact('003-faradays-law/build/figures/induced-voltage.png'))
    .subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));

  const renderResponse = await app.inject({
    method: 'POST',
    url: '/api/videos/004-coil-demo/render',
    payload: { quality: 'low' },
  });
  assert.equal(renderResponse.statusCode, 202, renderResponse.body);
  const renderJob = await waitForJob(app, renderResponse.json().id, REAL_BUILD_TIMEOUT_MS);
  assert.equal(renderJob.status, 'succeeded', JSON.stringify(renderJob));
  const video = await artifact('004-coil-demo/build/scene.low.mp4');
  assert.ok(video.subarray(4, 8).equals(Buffer.from('ftyp')));
  assert.ok((await artifact('004-coil-demo/build/poster.png'))
    .subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
  assert.equal((await app.inject('/api/project/package')).json().dirty, false);
});

test('real mode fails clearly instead of silently falling back when tools are missing', async (t) => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-real-missing-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const projectPath = path.join(temporaryDirectory, 'demo-lecture');
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
  const app = await createServer({
    projectPath,
    builderMode: 'real',
    detectTools: async () => noTools,
    logger: false,
  });
  t.after(() => app.close());

  const build = await startBuild(app, { scope: 'slide', slideId: '001-title' });
  const job = await waitForJob(app, build.id);
  assert.equal(job.status, 'failed');
  assert.equal(job.errorCode, 'TOOLCHAIN_NOT_READY');
});

test('real Beamer builds run the selected compiler and name it when it is unavailable', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-compiler-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const projectPath = path.join(directory, 'demo-lecture');
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
  const manifestPath = path.join(projectPath, 'slideforge.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  // Node stands in for lualatex: its "bad option" error proves the selected executable ran.
  const ready = { found: true, state: 'ready', version: 'test', path: process.execPath, error: null };
  const absent = { ...ready, path: path.join(directory, 'no-such-pdflatex') };
  const gone = { found: false, state: 'missing', version: null, path: null, error: 'Executable is missing.' };
  const tools = {
    latex: absent, python: ready, manim: ready, ffmpeg: ready, typst: gone,
    latexCompilers: { pdflatex: absent, xelatex: gone, lualatex: ready },
  };

  for (const [compiler, code, message] of [
    ['xelatex', 'TOOLCHAIN_NOT_READY', /XeLaTeX is not ready: Executable is missing/],
    ['lualatex', undefined, /bad option: -file-line-error/],
  ]) {
    await writeFile(manifestPath, JSON.stringify({ ...manifest, latexCompiler: compiler }));
    const app = await createServer({ projectPath, builderMode: 'real', detectTools: async () => tools, logger: false });
    t.after(() => app.close());
    const build = await startBuild(app, { scope: 'slide', slideId: '001-title' });
    const job = await waitForJob(app, build.id);
    assert.equal(job.status, 'failed');
    if (code) assert.equal(job.errorCode, code);
    const diagnostics = await app.inject({ method: 'GET', url: '/api/diagnostics' });
    assert.match(JSON.stringify(diagnostics.json()), message);
  }
});

test('only a non-default compiler makes an existing text build stale', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-compiler-hash-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const projectPath = path.join(directory, 'demo-lecture');
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
  const app = await createServer({ projectPath, builderMode: 'mock', detectTools: async () => noTools, logger: false });
  t.after(() => app.close());
  const build = await startBuild(app, { scope: 'slide', slideId: '001-title' });
  assert.equal((await waitForJob(app, build.id)).status, 'succeeded');

  const manifestPath = path.join(projectPath, 'slideforge.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const statusWith = async (compiler) => {
    await writeFile(manifestPath, JSON.stringify({ ...manifest, latexCompiler: compiler }));
    const project = await app.inject({ method: 'GET', url: '/api/project' });
    return project.json().slides.find((slide) => slide.id === '001-title').status;
  };
  assert.equal(await statusWith('pdflatex'), 'ready');
  assert.equal(await statusWith('xelatex'), 'stale');
});

test('mock build-all generates labelled PDFs, video artifacts, diagnostics, and cache status', async (t) => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-build-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const projectPath = path.join(temporaryDirectory, 'demo-lecture');
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });

  const events = new EventHub();
  const app = await createServer({
    projectPath,
    builderMode: 'mock',
    detectTools: async () => noTools,
    events,
    logger: false,
  });

  await t.test('verification is bound to the named scene path and scene class', async (t) => {
    const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-video-hash-'));
    t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
    const projectPath = path.join(temporaryDirectory, 'demo-lecture');
    await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
    const store = await NodeProjectStore.open(projectPath);
    const project = new ProjectService(store);
    const slides = new SlideService(project, store);
    const queue = new JobQueue(() => {});
    const builds = new BuildService(project, store, queue, new DiagnosticStore(), projectPath, 'mock', () => {});
    t.after(() => queue.close());

    const low = await builds.renderVideo('004-coil-demo', 'low');
    await waitForQueue(queue, low.id);
    let slide = await slides.markVideoVerified('004-coil-demo', true);
    assert.equal(slide.verified, true);

    const metadataPath = 'slides/004-coil-demo/slide.json';
    const metadata = JSON.parse(await store.readText(metadataPath));
    const scene = await store.readText(`slides/004-coil-demo/${metadata.scene}`);
    await store.writeTextAtomic('slides/004-coil-demo/renamed-scene.py', scene);
    metadata.scene = 'renamed-scene.py';
    await store.writeTextAtomic(metadataPath, JSON.stringify(metadata, null, 2));
    slide = await project.readSlide('004-coil-demo');
    assert.equal(slide.verified, false);
    await assert.rejects(
      () => slides.markVideoVerified('004-coil-demo', true),
      (error) => error.code === 'stale_render',
    );

    const newLow = await builds.renderVideo('004-coil-demo', 'low');
    await waitForQueue(queue, newLow.id);
    slide = await slides.markVideoVerified('004-coil-demo', true);
    assert.equal(slide.verified, true);
    slide = await slides.patch('004-coil-demo', { sceneClass: 'UpdatedScene' });
    assert.equal(slide.verified, false);
  });

  await t.test('queued high video render rechecks verification at job start', async (t) => {
    const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-video-queued-'));
    t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
    const projectPath = path.join(temporaryDirectory, 'demo-lecture');
    await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
    const store = await NodeProjectStore.open(projectPath);
    const project = new ProjectService(store);
    const slides = new SlideService(project, store);
    const queue = new JobQueue(() => {});
    const builds = new BuildService(project, store, queue, new DiagnosticStore(), projectPath, 'mock', () => {});
    t.after(() => queue.close());

    const low = await builds.renderVideo('004-coil-demo', 'low');
    await waitForQueue(queue, low.id);
    await slides.markVideoVerified('004-coil-demo', true);

    let releaseBlocker;
    const blocker = queue.enqueue({
      kind: 'render-video',
      slideId: '005-blocker',
      quality: 'low',
      lane: 'manim',
      run: () => new Promise((resolve) => { releaseBlocker = resolve; }),
    });
    await waitFor(
      () => queue.get(blocker.id).status === 'running' && releaseBlocker,
      'Manim lane blocker did not start',
    );
    const high = await builds.renderVideo('004-coil-demo', 'high');
    assert.equal(queue.get(high.id).status, 'queued');
    await store.writeTextAtomic('slides/004-coil-demo/scene.py', 'class ChangedAfterQueue: pass\n');
    releaseBlocker();

    const finished = await waitForQueue(queue, high.id);
    assert.equal(finished.status, 'failed');
    assert.equal(finished.errorCode, 'not_verified');
    assert.equal(await store.exists('slides/004-coil-demo/build/scene.high.mp4'), false);
  });

  async function waitForQueue(queue, id) {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const job = queue.get(id);
      if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
      await setTimeout(25);
    }
    assert.fail(`Job ${id} did not finish in time.`);
  }

  async function waitFor(predicate, message) {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await setTimeout(10);
    }
    assert.fail(message);
  }
  t.after(() => app.close());

  const diagnostics = await app.inject({ method: 'GET', url: '/api/diagnostics' });
  assert.equal(diagnostics.statusCode, 200);
  assert.equal(diagnostics.json().diagnostics[0].source, 'toolchain');
  assert.match(diagnostics.json().diagnostics[0].message, /Mock builder is active/);

  const allJob = await startBuild(app, { scope: 'all' });
  assert.equal(allJob.kind, 'build-all');
  const finished = await waitForJob(app, allJob.id);
  assert.equal(finished.status, 'succeeded');

  const project = await app.inject({ method: 'GET', url: '/api/project' });
  assert.ok(project.json().slides.every((slide) =>
    slide.type === 'interactive' || slide.status === 'ready',
  ));

  const metadata = JSON.parse(
    await readFile(path.join(projectPath, 'slides/003-faradays-law/slide.json'), 'utf8'),
  );
  const source = await readFile(path.join(projectPath, 'slides/003-faradays-law', metadata.source), 'utf8');
  const expectedPages = 1 + [...source.matchAll(/\\pause\b/g)].length;
  const pdfResponse = await app.inject({
    method: 'GET',
    url: '/artifacts/003-faradays-law/build/slide.pdf',
  });
  const pdf = await PDFDocument.load(pdfResponse.rawPayload);
  assert.equal(pdf.getPageCount(), expectedPages);

  const buildMetadata = await app.inject({
    method: 'GET',
    url: '/artifacts/003-faradays-law/build/meta.json',
  });
  assert.equal(buildMetadata.statusCode, 200);
  assert.equal(buildMetadata.json().builderMode, 'mock');
  assert.equal(buildMetadata.json().pageCount, expectedPages);

  const videoResponse = await app.inject({
    method: 'GET',
    url: '/artifacts/004-coil-demo/build/scene.low.mp4',
    headers: { range: 'bytes=0-11' },
  });
  assert.equal(videoResponse.statusCode, 206);
  assert.equal(videoResponse.headers['content-range'].startsWith('bytes 0-11/'), true);
  assert.equal(videoResponse.rawPayload.subarray(4, 8).toString('ascii'), 'ftyp');

  const poster = await app.inject({
    method: 'GET',
    url: '/artifacts/004-coil-demo/build/poster.png',
  });
  assert.deepEqual(poster.rawPayload.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

  const initialBuiltAt = buildMetadata.json().builtAt;
  const cacheJob = await startBuild(app, { scope: 'slide', slideId: '003-faradays-law' });
  assert.equal((await waitForJob(app, cacheJob.id)).status, 'succeeded');
  const cachedMetadata = await app.inject({
    method: 'GET',
    url: '/artifacts/003-faradays-law/build/meta.json',
  });
  assert.equal(cachedMetadata.json().builtAt, initialBuiltAt);

  const changedSource = `${source}\n\\pause\n`;
  const write = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: {
      path: `slides/003-faradays-law/${metadata.source}`,
      content: changedSource,
    },
  });
  assert.equal(write.statusCode, 200);
  const staleProject = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(
    staleProject.json().slides.find((slide) => slide.id === '003-faradays-law').status,
    'stale',
  );

  const rebuildJob = await startBuild(app, { scope: 'slide', slideId: '003-faradays-law' });
  assert.equal((await waitForJob(app, rebuildJob.id)).status, 'succeeded');
  const rebuilt = await app.inject({
    method: 'GET',
    url: '/artifacts/003-faradays-law/build/meta.json',
  });
  assert.equal(rebuilt.json().pageCount, expectedPages + 1);

  const realBuilderApp = await createServer({
    projectPath,
    builderMode: 'real',
    detectTools: async () => noTools,
    logger: false,
  });
  t.after(() => realBuilderApp.close());
  const realBuilderProject = await realBuilderApp.inject({ method: 'GET', url: '/api/project' });
  assert.ok(realBuilderProject.json().slides.every((slide) =>
    slide.type === 'interactive' ? slide.status === 'never-built' : slide.status === 'stale',
  ));
});

async function deckAndExportScenario(t, builderMode, tools) {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-export-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const projectPath = path.join(temporaryDirectory, 'demo-lecture');
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
  const app = await createServer({ projectPath, builderMode, detectTools: async () => tools, logger: false });
  t.after(() => app.close());

  const deckJob = await waitForJob(app, (await startBuild(app, { scope: 'all', slideId: null, force: true })).id, 600_000);
  assert.equal(deckJob.status, 'succeeded', JSON.stringify(deckJob));
  const deck = await PDFDocument.load(await readFile(path.join(projectPath, 'build/deck.pdf')));
  const project = (await app.inject('/api/project')).json();
  const textPages = project.slides
    .filter((slide) => slide.type === 'text')
    .reduce((sum, slide) => sum + slide.pageCount, 0);
  const videoSlides = project.slides.filter((slide) => slide.type === 'video');
  const interactiveSlides = project.slides.filter((slide) => slide.type === 'interactive');
  assert.equal(
    deck.getPageCount(),
    textPages + videoSlides.length + interactiveSlides.length,
  );

  const exportWith = async (payload) => {
    const accepted = await app.inject({ method: 'POST', url: '/api/export/pdf', payload });
    assert.equal(accepted.statusCode, 202, accepted.body);
    assert.equal(accepted.json().kind, 'export-pdf');
    const job = await waitForJob(app, accepted.json().id, 600_000);
    assert.equal(job.status, 'succeeded', JSON.stringify(job));
    const download = await app.inject('/api/export/latest.pdf');
    assert.equal(download.statusCode, 200);
    assert.match(download.headers['content-type'], /application\/pdf/);
    const { slides } = JSON.parse(await readFile(path.join(projectPath, 'build/export/meta.json'), 'utf8'));
    const titles = new Map(project.slides.map((slide) => [slide.id, slide.title]));
    assert.deepEqual(
      (await outlineOf(download.rawPayload)).flatMap((item) => item.items ?? item),
      slides.map((slide) => ({ title: titles.get(slide.slideId), page: slide.firstPage })),
    );
    return PDFDocument.load(download.rawPayload);
  };
  const full = await exportWith({ depthFilter: 'full', videoSlides: 'placeholder' });
  assert.equal(full.getPageCount(), deck.getPageCount());
  const core = await exportWith({ depthFilter: 'core', videoSlides: 'skip' });
  const corePages = project.slides
    .filter((slide) => slide.type === 'text' && slide.depth === 'core')
    .reduce((sum, slide) => sum + slide.pageCount, 0);
  const coreInteractiveSlides = project.slides.filter(
    (slide) => slide.type === 'interactive' && slide.depth === 'core',
  );
  assert.equal(core.getPageCount(), corePages + coreInteractiveSlides.length);
  assert.ok(core.getPageCount() < full.getPageCount());

  // A range keeps full-deck numbers after slides are reordered.
  const order = project.slides.map(({ id }) => id).reverse();
  const reordered = await app.inject({ method: 'PUT', url: '/api/slides/order', payload: { ids: order } });
  assert.equal(reordered.statusCode, 200, reordered.body);
  const settings = await app.inject({
    method: 'PATCH',
    url: '/api/project/settings',
    payload: { slideNumbers: { enabled: true, position: 'right', start: 40, skipTitle: false } },
  });
  assert.equal(settings.statusCode, 200, settings.body);
  const video = videoSlides[0].id;
  const range = { depthFilter: 'full', videoSlides: 'text', slideIds: [video] };
  const one = await exportWith(range);
  assert.equal(one.getPageCount(), 1);
  assert.deepEqual(drawnText(one.getPage(0)).slice(-1), [String(40 + order.indexOf(video))]);
  assert.ok(!drawnText(one.getPage(0)).some((text) => text.startsWith('Animation:')));
  assert.equal(imageCount(one.getPage(0)), 0);
  const plain = await exportWith({ ...range, videoSlides: 'placeholder', slideNumbers: false });
  assert.equal(imageCount(plain.getPage(0)), 1);
  assert.ok(!drawnText(plain.getPage(0)).includes(String(40 + order.indexOf(video))));
  const printed = await exportWith({ ...range, paper: 'a4', orientation: 'portrait' });
  assert.deepEqual(
    [printed.getPage(0).getWidth(), printed.getPage(0).getHeight()],
    [595.28, 841.89],
  );
  const unknown = await app.inject({
    method: 'POST',
    url: '/api/export/pdf',
    payload: { ...range, slideIds: ['999-missing'] },
  });
  assert.equal(unknown.statusCode, 400, unknown.body);
}

/** Bookmarks as a PDF reader sees them, with the page each one opens. */
async function outlineOf(bytes) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: Uint8Array.from(bytes), verbosity: 0 });
  const document = await task.promise;
  const read = (items) => Promise.all(items.map(async ({ title, dest, items: children }) => ({
    title,
    page: await document.getPageIndex(dest[0]) + 1,
    ...(children.length && { items: await read(children) }),
  })));
  try {
    return await read(await document.getOutline());
  } finally {
    await task.destroy();
  }
}

test('PDF outline nests slides under sections and keeps any title', async () => {
  const pages = async (count) => {
    const document = await PDFDocument.create();
    for (let index = 0; index < count; index += 1) document.addPage([400, 225]).drawText('x');
    return document.save();
  };
  const basics = { id: 'basics', title: 'Βασικά' };
  const waves = { id: 'waves', title: 'Waves' };
  const entries = [
    { kind: 'pdf', slideId: 'a', title: 'Intro (1) \\ two\nlines', bytes: await pages(3) },
    { kind: 'pdf', slideId: 'b', title: 'नमस्ते → 🌊', section: basics, bytes: await pages(1) },
    { kind: 'placeholder', slideId: 'c', title: '波', section: basics, caption: '', poster: null },
    { kind: 'pdf', slideId: 'd', title: 'Last', section: waves, bytes: await pages(2) },
  ];
  const expected = [
    { title: 'Intro (1) \\ two lines', page: 1 },
    { title: 'Βασικά', page: 4, items: [{ title: 'नमस्ते → 🌊', page: 4 }, { title: '波', page: 5 }] },
    { title: 'Waves', page: 6, items: [{ title: 'Last', page: 6 }] },
  ];
  for (const layout of [{}, { paper: 'a4', orientation: 'portrait' }]) {
    assert.deepEqual(await outlineOf((await assembleDeck(entries, 'Deck', layout)).bytes), expected);
  }
});

test('mock builds accept titles outside the standard PDF fonts', async (t) => {
  const projectPath = await mkdtemp(path.join(os.tmpdir(), 'slideforge-title-'));
  t.after(() => rm(projectPath, { recursive: true, force: true }));
  await cp(path.join(root, 'fixtures/demo-lecture'), projectPath, { recursive: true });
  const app = await createServer({ projectPath, builderMode: 'mock', detectTools: async () => noTools, logger: false });
  t.after(() => app.close());
  const slideId = '002-magnetic-flux';
  const renamed = await app.inject({ method: 'PATCH', url: `/api/slides/${slideId}`, payload: { title: 'नमस्ते → Ελληνικά' } });
  assert.equal(renamed.statusCode, 200, renamed.body);
  const job = await waitForJob(app, (await startBuild(app, { scope: 'slide', slideId, force: true })).id, 60_000);
  assert.equal(job.status, 'succeeded', JSON.stringify(job));
});

/** Strings drawn by the exporter itself, read from a page's content streams. */
function drawnText(page) {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray
    ? contents.asArray().map((reference) => page.doc.context.lookup(reference))
    : [contents];
  return streams.flatMap((stream) => {
    const source = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
    return [...source.matchAll(/<([0-9A-F]*)> Tj/g)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1'));
  });
}

function imageCount(page) {
  const objects = page.node.Resources().lookup(PDFName.of('XObject'));
  return objects ? objects.keys().length : 0;
}

test('slide numbers follow deck order and ranges parse to slide positions', () => {
  const settings = { enabled: true, position: 'right', start: 5, skipTitle: true };
  assert.deepEqual([...slideNumbers(['a', 'b', 'c'], settings)], [['b', 5], ['c', 6]]);
  assert.deepEqual([...slideNumbers(['c', 'a', 'b'], settings)], [['a', 5], ['b', 6]]);
  assert.equal(slideNumbers(['a'], undefined).size, 0);
  assert.equal(slideNumbers(['a'], { ...settings, enabled: false }).size, 0);
  assert.deepEqual(parseSlideRange('5, 1-3,2', 5), [1, 2, 3, 5]);
  for (const invalid of ['', '0', '3-1', '6', '1,', 'a']) assert.equal(parseSlideRange(invalid, 5), null, invalid);
});

test('mock full-deck build and PDF export honour depth and video options', async (t) => {
  await deckAndExportScenario(t, 'mock', noTools);
});

test('real Beamer full-deck build and PDF export honour depth and video options', { timeout: 1_200_000 }, async (t) => {
  const tools = await detectToolchain();
  if (notReady(tools)) {
    if (process.env.SLIDEFORGE_REQUIRE_TOOLCHAIN === '1') assert.fail(JSON.stringify(tools));
    t.skip('The managed toolchain is not installed and ready.');
    return;
  }
  await deckAndExportScenario(t, 'real', tools);
});
