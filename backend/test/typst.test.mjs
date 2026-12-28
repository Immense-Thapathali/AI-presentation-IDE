import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers/promises';
import { URL, fileURLToPath } from 'node:url';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../.build/server/app.js';
import { detectToolchain } from '../.build/server/toolchain.js';
import { createMcpContext } from '../.build/mcp/handlers.js';
import { parseManifest } from '../.build/core/manifest.js';
import { latexCompiler } from '../.build/core/model.js';
import { parseBuildDiagnostics } from '../.build/core/build-diagnostics.js';
import { getEngine } from '../.build/engines/index.js';
import { TYPST_REQUIRED_PACKAGES, TYPST_VERSION } from '../.build/engines/typst-pins.js';
import { openPos, savePos } from '../.build/documents/pos.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
process.env.KERNOVA_TRUST_ALL_PROJECTS = '1';
const missing = { found: false, state: 'missing', version: null, path: null, error: null };
const noTools = { latex: missing, python: missing, manim: missing, ffmpeg: missing, typst: missing };

async function temporary(t, prefix = 'paper-typst-') {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function waitForJob(app, id, timeoutMs = 300_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = (await app.inject('/api/jobs')).json().jobs.find((item) => item.id === id);
    if (['succeeded', 'failed', 'cancelled'].includes(job?.status)) return job;
    await setTimeout(50);
  }
  throw new Error(`Job ${id} timed out.`);
}

async function build(app, payload) {
  const response = await app.inject({ method: 'POST', url: '/api/builds', payload });
  assert.equal(response.statusCode, 202, response.body);
  return waitForJob(app, response.json().id);
}

async function exportPdf(app, payload) {
  const response = await app.inject({ method: 'POST', url: '/api/export/pdf', payload });
  assert.equal(response.statusCode, 202, response.body);
  const job = await waitForJob(app, response.json().id);
  assert.equal(job.status, 'succeeded', JSON.stringify(job));
  const download = await app.inject('/api/export/latest.pdf');
  assert.equal(download.statusCode, 200);
  return PDFDocument.load(download.rawPayload);
}

test('Typst pins agree across backend, toolchain versions and the hash lock', async () => {
  const versions = JSON.parse(await readFile(path.join(root, 'toolchain/versions.json'), 'utf8'));
  const lock = JSON.parse(await readFile(path.join(root, 'toolchain/typst-packages.lock.json'), 'utf8'));
  assert.equal(versions.typst.version, TYPST_VERSION);
  assert.equal(lock.compiler, TYPST_VERSION);
  assert.equal(lock.commit, versions.typst.packages.commit);
  for (const platform of Object.values(versions.platforms)) {
    assert.match(platform.typst.url, new RegExp(`/v${TYPST_VERSION.replaceAll('.', '\\.')}/`));
    assert.match(platform.typst.sha256, /^[0-9a-f]{64}$/);
  }
  const locked = lock.packages.map((item) => `${item.name}@${item.version}`);
  assert.deepEqual(locked, versions.typst.packages.packages.map((item) => `${item.name}@${item.version}`));
  for (const required of TYPST_REQUIRED_PACKAGES) assert.ok(locked.includes(`${required.name}@${required.version}`));
  for (const item of lock.packages) {
    assert.ok(item.files.some((file) => file.path === 'typst.toml'), item.name);
    for (const file of item.files) {
      assert.match(file.sha256, /^[0-9a-f]{64}$/);
      assert.ok(!file.path.startsWith('/') && !file.path.split('/').includes('..'), file.path);
    }
  }
  const template = getEngine('typst').templateFiles['template/deck.typ'];
  for (const required of TYPST_REQUIRED_PACKAGES) {
    assert.match(template, new RegExp(`@preview/${required.name}:${required.version.replaceAll('.', '\\.')}`));
  }
});

test('deck engine is stored at creation, defaults to beamer and rejects unknown engines', async (t) => {
  const manifest = (engine) => JSON.stringify({
    version: 1, title: 'T', author: '', ...(engine === undefined ? {} : { engine }), slides: [],
    settings: { aspectRatio: '16:9', previewVideoQuality: 'low', finalVideoQuality: 'high' },
  });
  assert.equal(parseManifest(manifest()).engine, undefined);
  assert.equal(parseManifest(manifest('typst')).engine, 'typst');
  assert.throws(() => parseManifest(manifest('powerpoint')), { code: 'INVALID_PROJECT' });

  const directory = await temporary(t);
  const app = await createServer({ builderMode: 'mock', detectTools: async () => noTools, logger: false });
  t.after(() => app.close());
  const rejected = await app.inject({
    method: 'POST', url: '/api/project/create',
    payload: { path: path.join(directory, 'bad'), title: 'Bad', engine: 'keynote' },
  });
  assert.equal(rejected.statusCode, 400);

  const beamer = await app.inject({
    method: 'POST', url: '/api/project/create', payload: { path: path.join(directory, 'beamer'), title: 'B' },
  });
  assert.equal(beamer.statusCode, 201, beamer.body);
  assert.equal(beamer.json().manifest.engine, 'beamer');
  assert.ok((await readFile(path.join(directory, 'beamer/template/preamble.tex'), 'utf8')).includes('\\usepackage'));

  const typst = await app.inject({
    method: 'POST', url: '/api/project/create',
    payload: { path: path.join(directory, 'typst'), title: 'Fields', engine: 'typst' },
  });
  assert.equal(typst.statusCode, 201, typst.body);
  assert.equal(typst.json().manifest.engine, 'typst');
  assert.match(await readFile(path.join(directory, 'typst/template/deck.typ'), 'utf8'), /#let deck-theme/);
  const slide = await app.inject({ method: 'POST', url: '/api/slides', payload: { type: 'text', title: 'Gauss law' } });
  assert.equal(slide.statusCode, 201, slide.body);
  const metadata = JSON.parse(await readFile(path.join(directory, 'typst/slides', slide.json().id, 'slide.json'), 'utf8'));
  assert.equal(metadata.source, 'slide.typ');
  const starter = await readFile(path.join(directory, 'typst/slides', slide.json().id, 'slide.typ'), 'utf8');
  assert.match(starter, /#import "\/template\/deck.typ": \*/);
  assert.match(starter, /^== Gauss law$/m);
});

test('the LaTeX compiler is stored at creation, defaults to pdflatex and is Beamer only', async (t) => {
  const manifest = (extra) => JSON.stringify({
    version: 1, title: 'T', author: '', ...extra, slides: [],
    settings: { aspectRatio: '16:9', previewVideoQuality: 'low', finalVideoQuality: 'high' },
  });
  assert.equal(parseManifest(manifest({})).latexCompiler, undefined);
  assert.equal(latexCompiler(parseManifest(manifest({}))), 'pdflatex');
  assert.equal(parseManifest(manifest({ latexCompiler: 'xelatex' })).latexCompiler, 'xelatex');
  assert.throws(() => parseManifest(manifest({ latexCompiler: 'latexmk' })), { code: 'INVALID_PROJECT' });
  assert.throws(() => parseManifest(manifest({ engine: 'typst', latexCompiler: 'xelatex' })), { code: 'INVALID_PROJECT' });

  const directory = await temporary(t);
  const app = await createServer({ builderMode: 'mock', detectTools: async () => noTools, logger: false });
  t.after(() => app.close());
  const create = (name, extra) => app.inject({
    method: 'POST', url: '/api/project/create', payload: { path: path.join(directory, name), title: name, ...extra },
  });

  const invalid = await create('invalid', { latexCompiler: 'latexmk' });
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.json().error.message, 'LaTeX compiler must be "pdflatex", "xelatex" or "lualatex".');
  const typst = await create('typst', { engine: 'typst', latexCompiler: 'xelatex' });
  assert.equal(typst.statusCode, 400);
  assert.equal(typst.json().error.code, 'INVALID_PROJECT');

  assert.equal((await create('default', {})).json().manifest.latexCompiler, 'pdflatex');
  assert.equal((await create('plain-typst', { engine: 'typst' })).json().manifest.latexCompiler, undefined);
  const lua = await create('lua', { latexCompiler: 'lualatex' });
  assert.equal(lua.statusCode, 201, lua.body);
  const stored = JSON.parse(await readFile(path.join(directory, 'lua/slideforge.json'), 'utf8'));
  assert.equal(stored.latexCompiler, 'lualatex');
});

test('Typst wrapper places a slide inside the deck template or its override', () => {
  const engine = getEngine('typst');
  const slide = { id: '002-loop', type: 'text', source: 'slide.typ', override: null };
  assert.deepEqual(engine.createWrapper(slide).contents.split('\n'), [
    '#import "/template/deck.typ": deck-theme',
    '#show: deck-theme',
    '#include "/slides/002-loop/slide.typ"',
    '',
  ]);
  const overridden = engine.createWrapper({ ...slide, override: 'override.typ' }).contents;
  assert.match(overridden, /#import "\/slides\/002-loop\/override.typ": deck-theme as slide-theme\n#show: slide-theme/);
  assert.throws(() => engine.createWrapper({ ...slide, source: '../secret.typ' }));
  assert.match(engine.starterSlide('C# costs $5 @ *you*'), /^== C\\# costs \\\$5 \\@ \\\*you\\\*$/m);
});

test('Typst diagnostics point at the project file, line and column', async () => {
  const sources = new Map([
    ['slides/002-loop/slide.typ', '#import "/template/deck.typ": *\n\n== Loop\n#diagram(nod((0,0), [A]))\n'],
    ['template/deck.typ', '#let deck-theme(body) = body\n'],
  ]);
  const store = {
    exists: async (file) => sources.has(file),
    readText: async (file) => sources.get(file),
  };
  const log = [
    'slides/002-loop/slide.typ:4:10: error: unknown variable: nod',
    '/tmp/slideforge-real-typst-x/template/deck.typ:1:5: warning: unused binding',
    String.raw`\\?\C:\workspaces\KernovaSlides\slides\002-loop\slide.typ:5:3: error: unknown variable: win`,
    '@preview/touying:0.8.1/src/core.typ:10:2: error: expected content',
  ].join('\n');
  const diagnostics = await parseBuildDiagnostics(log, { id: '002-loop', type: 'text', source: 'slide.typ' }, store, 'typst');
  assert.deepEqual(diagnostics.map(({ severity, source, file, line, column, message }) => ({ severity, source, file, line, column, message })), [
    { severity: 'error', source: 'typst', file: 'slides/002-loop/slide.typ', line: 4, column: 10, message: 'unknown variable: nod' },
    { severity: 'warning', source: 'typst', file: 'template/deck.typ', line: 1, column: 5, message: 'unused binding' },
    { severity: 'error', source: 'typst', file: 'slides/002-loop/slide.typ', line: 5, column: 3, message: 'unknown variable: win' },
    { severity: 'error', source: 'typst', file: 'slides/002-loop/slide.typ', line: undefined, column: undefined, message: 'expected content (in @preview/touying:0.8.1/src/core.typ:10)' },
  ]);
  assert.equal(diagnostics[0].snippet, '#diagram(nod((0,0), [A]))');
});

test('.pos saves and reopens the deck engine with Typst sources intact', async (t) => {
  const directory = await temporary(t);
  const project = path.join(directory, 'typst-lecture');
  await cp(path.join(root, 'fixtures/typst-lecture'), project, { recursive: true });
  const archive = path.join(directory, 'Typst Lecture.pos');
  await savePos(project, archive);
  const destination = path.join(directory, 'opened');
  await mkdir(destination, { mode: 0o700 });
  await openPos(archive, destination);
  const reopened = JSON.parse(await readFile(path.join(destination, 'slideforge.json'), 'utf8'));
  assert.equal(reopened.engine, 'typst');
  for (const file of [
    'template/deck.typ',
    'slides/001-maxwell-equations/slide.typ',
    'slides/002-induction-loop/slide.typ',
    'slides/003-induced-voltage/figures/induced-voltage.py',
    'slides/004-coil-demo/scene.py',
  ]) {
    assert.deepEqual(await readFile(path.join(destination, file)), await readFile(path.join(project, file)), file);
  }

  const beamer = path.join(directory, 'beamer');
  await cp(path.join(root, 'fixtures/demo-lecture'), beamer, { recursive: true });
  await savePos(beamer, path.join(directory, 'beamer.pos'));
  const beamerOpened = path.join(directory, 'beamer-opened');
  await mkdir(beamerOpened, { mode: 0o700 });
  await openPos(path.join(directory, 'beamer.pos'), beamerOpened);
  assert.equal(JSON.parse(await readFile(path.join(beamerOpened, 'slideforge.json'), 'utf8')).engine, undefined);
});

test('MCP creates, edits, builds and exports a Typst deck and reads its diagnostics', async (t) => {
  const directory = await temporary(t);
  const server = new McpServer({ name: 'typst-test', version: '1.0.0' });
  const context = await createMcpContext(directory, server, { detectTools: async () => noTools, builderMode: 'mock' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'typst-test-client', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  t.after(async () => { await client.close(); await context.close(); });
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(result.isError, false, JSON.stringify(result));
    return result.structuredContent;
  };

  const created = await call('create_deck', { title: 'Waves', engine: 'typst' });
  assert.equal(created.manifest.engine, 'typst');
  assert.deepEqual(created.templateFiles, ['template/deck.typ']);
  assert.equal((await call('project_health')).engine, 'typst');
  const again = await client.callTool({ name: 'create_deck', arguments: { title: 'Again', engine: 'beamer' } });
  assert.equal(again.isError, true);

  const { slide } = await call('create_slide', { type: 'text', title: 'Wave equation' });
  const file = `slides/${slide.id}/slide.typ`;
  const read = await call('read_file', { path: file });
  await call('write_file', {
    path: file,
    content: '#import "/template/deck.typ": *\n\n== Wave equation\n$ partial_t^2 u = c^2 nabla^2 u $\n#pause\nDone.\n',
    expectedHash: read.hash,
  });
  const built = await call('build_slide', { slideId: slide.id, waitSeconds: 30 });
  assert.equal(built.job.status, 'succeeded');
  const wrapper = await readFile(path.join(directory, 'slides', slide.id, 'build/_wrapper.typ'), 'utf8');
  assert.match(wrapper, /#show: deck-theme/);
  const exported = await call('export_pdf', { waitSeconds: 30 });
  assert.equal(exported.job.status, 'succeeded');
  assert.deepEqual(exported.output.path, 'build/export/handout.pdf');
  assert.equal(exported.output.pageCount, 2);
  const diagnostics = await call('get_diagnostics', { slideId: slide.id });
  assert.equal(diagnostics.validationAvailable, false);
});

async function realTypstTools(t) {
  const tools = await detectToolchain();
  // XeLaTeX/LuaLaTeX are optional, so only the single-tool entries must be ready.
  if (Object.entries(tools).some(([name, tool]) => name !== 'latexCompilers' && tool.state !== 'ready')) {
    if (process.env.SLIDEFORGE_REQUIRE_TOOLCHAIN === '1') assert.fail(JSON.stringify(tools));
    t.skip('The managed toolchain including Typst is not installed and ready.');
    return null;
  }
  return tools;
}

test('real Typst lecture builds slides, previews, deck and PDF export with equations, diagram, plot and animation', { timeout: 1_200_000 }, async (t) => {
  const tools = await realTypstTools(t);
  if (!tools) return;
  assert.match(tools.typst.version, /typst 0\.15\.1.*touying 0\.8\.1.*fletcher 0\.6\.0.*cetz 0\.5\.3/);
  const directory = await temporary(t, 'paper-typst-real-');
  const project = path.join(directory, 'typst lecture');
  await cp(path.join(root, 'fixtures/typst-lecture'), project, { recursive: true });
  const app = await createServer({ projectPath: project, builderMode: 'real', detectTools: async () => tools, logger: false });
  t.after(() => app.close());

  const expectedPages = { '001-maxwell-equations': 4, '002-induction-loop': 1, '003-induced-voltage': 1 };
  const singles = {};
  for (const [slideId, pages] of Object.entries(expectedPages)) {
    const job = await build(app, { scope: 'slide', slideId });
    assert.equal(job.status, 'succeeded', `${slideId}: ${JSON.stringify((await app.inject('/api/diagnostics')).json())}`);
    const preview = await app.inject(`/artifacts/${slideId}/build/slide.pdf`);
    assert.equal(preview.statusCode, 200);
    const pdf = await PDFDocument.load(preview.rawPayload);
    assert.equal(pdf.getPageCount(), pages, slideId);
    const { width, height } = pdf.getPage(0).getSize();
    assert.ok(Math.abs(width / height - 16 / 9) < 0.01, `${slideId} is not 16:9`);
    singles[slideId] = preview.rawPayload;
  }
  assert.ok((await readFile(path.join(project, 'slides/003-induced-voltage/build/figures/induced-voltage.png'))).length > 1000);
  const plotPdf = singles['003-induced-voltage'].toString('latin1');
  assert.match(plotPdf, /\/Subtype\s*\/Image/);

  const video = await build(app, { scope: 'slide', slideId: '004-coil-demo' });
  assert.equal(video.status, 'succeeded', JSON.stringify((await app.inject('/api/diagnostics?slideId=004-coil-demo')).json()));
  const deckJob = await build(app, { scope: 'all', slideId: null });
  assert.equal(deckJob.status, 'succeeded');
  const deck = await PDFDocument.load(await readFile(path.join(project, 'build/deck.pdf')));
  assert.equal(deck.getPageCount(), 4 + 1 + 1 + 1);

  const full = await exportPdf(app, { depthFilter: 'full', videoSlides: 'placeholder' });
  assert.equal(full.getPageCount(), 7);
  const core = await exportPdf(app, { depthFilter: 'core', videoSlides: 'skip' });
  assert.equal(core.getPageCount(), 5);

  // The deck is the concatenation of template-wrapped single-slide builds.
  const original = await PDFDocument.load(singles['002-induction-loop']);
  assert.deepEqual(deck.getPage(4).getSize(), original.getPage(0).getSize());
});

test('real Typst errors map to slide source lines and builds cannot read outside the project', { timeout: 300_000 }, async (t) => {
  const tools = await realTypstTools(t);
  if (!tools) return;
  const directory = await temporary(t, 'paper-typst-errors-');
  const project = path.join(directory, 'lecture');
  await cp(path.join(root, 'fixtures/typst-lecture'), project, { recursive: true });
  const secret = path.join(directory, 'secret.txt');
  await writeFile(secret, 'top secret');
  const app = await createServer({ projectPath: project, builderMode: 'real', detectTools: async () => tools, logger: false });
  t.after(() => app.close());
  const source = path.join(project, 'slides/002-induction-loop/slide.typ');

  await writeFile(source, '#import "/template/deck.typ": *\n\n== Broken\n\n#undefined-function(1)\n');
  const failed = await build(app, { scope: 'slide', slideId: '002-induction-loop' });
  assert.equal(failed.status, 'failed');
  const diagnostics = (await app.inject('/api/diagnostics?slideId=002-induction-loop')).json().diagnostics;
  const error = diagnostics.find((item) => item.severity === 'error');
  assert.equal(error.source, 'typst');
  assert.equal(error.file, 'slides/002-induction-loop/slide.typ');
  assert.equal(error.line, 5);
  assert.match(error.message, /unknown variable/);

  for (const escape of [`#read("${secret.replaceAll('\\', '/')}")`, '#read("../../../secret.txt")', '#import "@preview/polylux:0.4.0": *']) {
    await writeFile(source, `#import "/template/deck.typ": *\n\n== Escape\n\n${escape}\n`);
    const job = await build(app, { scope: 'slide', slideId: '002-induction-loop' });
    assert.equal(job.status, 'failed', escape);
    const message = (await app.inject('/api/diagnostics?slideId=002-induction-loop')).json().diagnostics[0].message;
    assert.doesNotMatch(message, /top secret/);
  }
});

test('Typst health check reports tampered vendored packages as broken', { timeout: 120_000 }, async (t) => {
  const tools = await realTypstTools(t);
  if (!tools) return;
  const source = path.dirname(path.dirname(tools.typst.path));
  const directory = await temporary(t, 'paper-typst-health-');
  const toolchainRoot = path.dirname(source);
  const copyRoot = path.join(directory, 'toolchain');
  await cp(toolchainRoot, copyRoot, {
    recursive: true,
    filter: (item) => !/^(?:uv-cache|downloads|texlive|python|venv)(?:[\\/]|$)/.test(path.relative(toolchainRoot, item)),
  });
  const typstRoot = path.join(copyRoot, 'typst');
  const manifestPath = path.join(typstRoot, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.executable = path.join(typstRoot, 'bin', path.basename(tools.typst.path));
  manifest.packagePath = path.join(typstRoot, 'packages');
  await writeFile(manifestPath, JSON.stringify(manifest));
  const previous = process.env.SLIDEFORGE_TOOLCHAIN_HOME;
  process.env.SLIDEFORGE_TOOLCHAIN_HOME = copyRoot;
  t.after(() => { process.env.SLIDEFORGE_TOOLCHAIN_HOME = previous; });

  assert.equal((await detectToolchain()).typst.state, 'ready');
  await writeFile(path.join(typstRoot, 'packages/preview/touying/0.8.1/lib.typ'), '// tampered\n');
  const tampered = (await detectToolchain()).typst;
  assert.equal(tampered.state, 'broken');
  assert.match(tampered.error, /touying\/lib\.typ failed its SHA-256 check/);
});
