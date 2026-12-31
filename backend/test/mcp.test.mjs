import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import process from 'node:process';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpContext } from '../.build/mcp/handlers.js';
import { renderPreviewSchema } from '../.build/mcp/schemas.js';
import {
  interactivePreviewAvailable,
  interactivePreviewFailure,
} from '../.build/mcp/interactive-preview.js';
import { hashInputs } from '../.build/core/hash-service.js';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';
process.env.KERNOVA_TRUST_ALL_PROJECTS = '1';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);

const noTools = {
  latex: { found: false, state: 'missing', version: null, path: null, error: null },
  python: { found: false, state: 'missing', version: null, path: null, error: null },
  manim: { found: false, state: 'missing', version: null, path: null, error: null },
  ffmpeg: { found: false, state: 'missing', version: null, path: null, error: null },
  typst: { found: false, state: 'missing', version: null, path: null, error: null },
};

const ffmpegTool = {
  found: true,
  state: 'ready',
  version: 'test',
  path: require('ffmpeg-static'),
  error: null,
};

const previewTools = {
  ...noTools,
  ffmpeg: ffmpegTool,
};

async function createClient(t, projectPath, options = {}) {
  const server = new McpServer({ name: 'slideforge-test', version: '1.0.5' });
  const context = await createMcpContext(projectPath, server, {
    detectTools: options.detectTools ?? (async () => noTools),
    builderMode: options.builderMode ?? 'mock',
    terminal: options.terminal,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'slideforge-test-client', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  t.after(async () => {
    await client.close();
    await context.close();
  });
  return client;
}

async function createPreviewFixture(t) {
  const fixture = await mkdtemp(path.join(repositoryRoot, 'backend', 'test', 'preview-fixture-'));
  await cp(path.join(repositoryRoot, 'fixtures/demo-lecture'), fixture, { recursive: true });
  t.after(() => rm(fixture, { recursive: true, force: true }));
  return fixture;
}

async function writeRealMetadata(fixture, slideId, pageCount = null) {
  const store = await NodeProjectStore.open(fixture);
  const files = {};
  const directories = [`slides/${slideId}`, ...(pageCount === null ? [] : ['template'])];
  for (const directory of directories) {
    for (const relativePath of await store.listFiles(directory)) {
      if (relativePath === 'build' || relativePath.startsWith('build/')) continue;
      const projectPath = `${directory}/${relativePath}`;
      files[projectPath] = Buffer.from(await store.readBinary(projectPath)).toString('base64');
    }
  }
  const inputHash = await hashInputs(files);
  const metadata = {
    inputHash,
    builderMode: 'real',
    builtAt: new Date().toISOString(),
    pageCount,
    ...(pageCount === null ? { quality: 'low' } : {}),
  };
  await writeFile(
    path.join(fixture, 'slides', slideId, 'build', 'meta.json'),
    JSON.stringify(metadata),
  );
  return metadata;
}

test('registered MCP tools match the contract', async (t) => {
  const fixture = path.join(repositoryRoot, 'fixtures/demo-lecture');
  const client = await createClient(t, fixture);
  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name).sort();
  const contract = JSON.parse(await readFile(path.join(repositoryRoot, 'contract/mcp-tools.json'), 'utf8'));
  assert.deepEqual(names, [...contract.tools].sort());
  assert.deepEqual(contract.optionalTools, ['terminal_run']);
  assert.equal(names.length, 34);
  const create = listed.tools.find((tool) => tool.name === 'create_slide').inputSchema;
  assert.deepEqual(create.required, contract.inputSchemas.create_slide.required);
  assert.deepEqual(create.properties, contract.inputSchemas.create_slide.properties);
  const preview = listed.tools.find((tool) => tool.name === 'render_preview').inputSchema;
  assert.deepEqual(preview.required, contract.inputSchemas.render_preview.required);
  assert.deepEqual(preview.properties, contract.inputSchemas.render_preview.properties);
});

test('preflight_deck reports output readiness and interactive preview limits', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture, { builderMode: 'real' });
  const created = await client.callTool({
    name: 'create_slide',
    arguments: { type: 'interactive', title: 'Canvas demo' },
  });
  assert.equal(created.isError, false);

  const preflight = await client.callTool({
    name: 'preflight_deck',
    arguments: {},
  });
  assert.equal(preflight.isError, false);
  assert.equal(preflight.structuredContent?.engine, 'beamer');
  assert.equal(preflight.structuredContent?.builderMode, 'real');
  assert.equal(preflight.structuredContent?.projectTrusted, true);
  assert.equal(preflight.structuredContent?.realBuildReady, false);
  assert.equal(
    preflight.structuredContent?.interactivePreviewAvailable,
    await interactivePreviewAvailable(),
  );
  const interactive = preflight.structuredContent?.slides.find(
    (slide) => slide.id === created.structuredContent.slide.id,
  );
  assert.equal(interactive?.needsBuild, false);
  assert.equal(interactive?.readyForPresentation, true);
  assert.match(interactive?.limitation, /PDF uses fallback\.png/);
  assert.doesNotMatch(JSON.stringify(preflight.structuredContent), /\/root\/|Users\\/);

  if (!(await interactivePreviewAvailable())) {
    const preview = await client.callTool({
      name: 'render_preview',
      arguments: { slideId: created.structuredContent.slide.id },
    });
    assert.equal(preview.isError, true);
    assert.equal(preview.structuredContent?.error.code, 'PREVIEW_UNAVAILABLE');
    assert.match(preview.structuredContent?.error.message, /Playwright Chromium runtime|run as root/);
  }
});

test('interactive render_preview uses validated values and returns fallback with JavaScript errors', async (t) => {
  if (!(await interactivePreviewAvailable())) {
    const reason = interactivePreviewFailure() ?? 'A sandbox-capable Chromium runtime is unavailable.';
    if (process.env.KERNOVA_REQUIRE_MCP_CHROMIUM === '1') assert.fail(reason);
    t.skip(reason);
    return;
  }
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const created = await client.callTool({
    name: 'create_slide',
    arguments: {
      type: 'interactive',
      title: 'Preview wave',
      parameters: {
        amplitude: { type: 'number', default: 1, min: 0, max: 4 },
        color: { type: 'select', default: '#e74c3c', options: ['#e74c3c', '#3498db'] },
      },
    },
  });
  assert.equal(created.isError, false);
  const slideId = created.structuredContent.slide.id;
  const source = await client.callTool({
    name: 'write_file',
    arguments: {
      path: `slides/${slideId}/slide.js`,
      content: 'ctx.fillStyle = parameters.color; ctx.fillRect(0, 0, canvas.width, canvas.height);',
    },
  });
  assert.equal(source.isError, false);
  const preview = await client.callTool({
    name: 'render_preview',
    arguments: {
      slideId,
      parameters: { amplitude: 2, color: '#3498db' },
    },
  });
  assert.equal(preview.isError, false, JSON.stringify(preview.structuredContent));
  assert.equal(preview.structuredContent.type, 'interactive');
  assert.equal(preview.structuredContent.parameters.amplitude, 2);
  assert.equal(preview.structuredContent.parameters.color, '#3498db');
  assert.deepEqual(preview.structuredContent.javascriptErrors, []);
  assert.equal(preview.structuredContent.usedFallback, false);
  assert.deepEqual(preview.structuredContent.dimensions, { width: 960, height: 540 });
  const image = preview.content.find((item) => item.type === 'image');
  assert.equal(image?.mimeType, 'image/png');
  assert.deepEqual(
    Buffer.from(image.data, 'base64').subarray(0, 8),
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );

  const invalidParameters = await client.callTool({
    name: 'render_preview',
    arguments: { slideId, parameters: { amplitude: 5 } },
  });
  assert.equal(invalidParameters.isError, true);
  assert.equal(invalidParameters.structuredContent?.error.code, 'INVALID_REQUEST');
  assert.throws(() => renderPreviewSchema.parse({
    slideId,
    parameters: Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`p${index}`, index])),
  }));

  const demoPreview = await client.callTool({
    name: 'render_preview',
    arguments: {
      slideId: '007-interactive-wave',
      parameters: { amplitude: 1.1, frequency: 3, phase: 0.6 },
    },
  });
  assert.equal(demoPreview.isError, false, JSON.stringify(demoPreview.structuredContent));
  assert.equal(demoPreview.structuredContent.parameters.amplitude, 1.1);
  assert.equal(demoPreview.structuredContent.parameters.frequency, 3);
  assert.equal(demoPreview.structuredContent.parameters.phase, 0.6);
  assert.deepEqual(demoPreview.structuredContent.javascriptErrors, []);
  assert.equal(demoPreview.structuredContent.usedFallback, false);

  const webglPreview = await client.callTool({
    name: 'render_preview',
    arguments: {
      slideId: '008-interactive-wave-3d',
      parameters: { amplitude: 1.2, frequency: 2.5, phase: -0.4 },
    },
  });
  assert.equal(webglPreview.isError, false, JSON.stringify(webglPreview.structuredContent));
  assert.deepEqual(webglPreview.structuredContent.javascriptErrors, []);
  assert.equal(webglPreview.structuredContent.usedFallback, false);
  assert.equal(webglPreview.structuredContent.parameters.amplitude, 1.2);
  assert.equal(
    webglPreview.content.find((item) => item.type === 'image')?.mimeType,
    'image/png',
  );

  const brokenSource = await client.callTool({
    name: 'write_file',
    arguments: { path: `slides/${slideId}/slide.js`, content: "throw new Error('preview failure');" },
  });
  assert.equal(brokenSource.isError, false);
  const failedPreview = await client.callTool({
    name: 'render_preview',
    arguments: { slideId },
  });
  assert.equal(failedPreview.isError, false);
  assert.match(failedPreview.structuredContent.javascriptErrors[0], /preview failure/);
  assert.equal(failedPreview.structuredContent.usedFallback, true);
  assert.match(failedPreview.content.find((item) => item.type === 'text').text, /fallback\.png/);
  assert.deepEqual(
    Buffer.from(failedPreview.content.find((item) => item.type === 'image').data, 'base64').subarray(0, 8),
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );
});

test('MCP create_slide seeds a layout only for text slides', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const created = await client.callTool({
    name: 'create_slide',
    arguments: { type: 'text', title: 'Example equation', layout: 'equation' },
  });
  assert.notEqual(created.isError, true);
  const id = created.structuredContent.slide.id;
  assert.match(await readFile(path.join(fixture, 'slides', id, 'slide.tex'), 'utf8'), /E = mc\^2/);
  const rejected = await client.callTool({
    name: 'create_slide',
    arguments: { type: 'video', title: 'Invalid', layout: 'equation' },
  });
  assert.equal(rejected.isError, true);
  assert.equal(rejected.structuredContent.error.code, 'INVALID_SLIDE');
});

test('MCP section tools move slides without deleting their content', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const section = await client.callTool({
    name: 'create_section',
    arguments: { title: 'Examples' },
  });
  assert.equal(section.isError, false);
  const sectionId = section.structuredContent.section.id;
  const created = await client.callTool({
    name: 'create_slide',
    arguments: { type: 'text', title: 'Moved slide' },
  });
  const slideId = created.structuredContent.slide.id;
  const existingIds = JSON.parse(
    await readFile(path.join(fixture, 'slideforge.json'), 'utf8'),
  ).slides.filter((id) => id !== slideId);
  const moved = await client.callTool({
    name: 'reorder_slides',
    arguments: {
      ids: [...existingIds, slideId],
      sections: [{ id: sectionId, slides: [slideId] }],
    },
  });
  assert.equal(moved.isError, false, JSON.stringify(moved.structuredContent));
  const refused = await client.callTool({
    name: 'delete_section',
    arguments: { sectionId, confirm: true },
  });
  assert.equal(refused.isError, true);
  assert.equal(refused.content[0].text.includes('SECTION_NOT_EMPTY'), true);
  const playback = await client.callTool({
    name: 'update_project_settings',
    arguments: { videoAutoplay: true },
  });
  assert.equal(playback.isError, false);
  assert.equal(playback.structuredContent.manifest.settings.videoAutoplay, true);
});

test('render_preview returns a text page and bounded video frames as MCP images', async (t) => {
  const fixture = await createPreviewFixture(t);
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([640, 360]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText('Built text slide preview', { x: 48, y: 180, size: 24, font });
  await writeFile(
    path.join(fixture, 'slides', '001-title', 'build', 'slide.pdf'),
    await pdf.save(),
  );
  await writeRealMetadata(fixture, '001-title', 1);
  const client = await createClient(t, fixture, {
    builderMode: 'real',
    detectTools: async () => previewTools,
  });
  const health = await client.callTool({ name: 'project_health', arguments: {} });
  assert.equal(health.structuredContent?.capabilities.textPreview, true);
  assert.equal(health.structuredContent?.capabilities.videoPreview, true);
  assert.equal(health.structuredContent?.capabilities.sourceDiagnostics, true);

  const textResult = await client.callTool({
    name: 'render_preview',
    arguments: { slideId: '001-title' },
  });
  assert.equal(
    textResult.isError,
    false,
    JSON.stringify(textResult.structuredContent),
  );
  // The fixture records an older-style hash, which the first status read upgrades.
  const storedHash = async (slideId) => JSON.parse(await readFile(
    path.join(fixture, 'slides', slideId, 'build', 'meta.json'), 'utf8')).inputHash;
  assert.equal(textResult.structuredContent?.outputVersion, await storedHash('001-title'));
  assert.ok(textResult.structuredContent?.dimensions.width <= 1_600);
  assert.ok(textResult.structuredContent?.dimensions.height <= 1_200);
  const textImage = textResult.content.find((item) => item.type === 'image');
  assert.equal(textImage?.mimeType, 'image/png');
  assert.ok(Buffer.from(textImage.data, 'base64').length > 100);

  await writeRealMetadata(fixture, '004-coil-demo');
  const videoResult = await client.callTool({
    name: 'render_preview',
    arguments: { slideId: '004-coil-demo', frameCount: 2 },
  });
  assert.equal(videoResult.isError, false, JSON.stringify(videoResult.structuredContent));
  assert.equal(videoResult.structuredContent?.outputVersion, await storedHash('004-coil-demo'));
  assert.equal(videoResult.structuredContent?.frames.length, 2);
  assert.ok(videoResult.structuredContent.frames.every((frame) =>
    typeof frame.timestamp === 'number' &&
    frame.width <= 1_600 &&
    frame.height <= 1_200
  ));
  assert.equal(videoResult.content.filter((item) => item.type === 'image').length, 2);
});

test('render_preview rejects mock, missing, stale and failed outputs and caps frames', async (t) => {
  const fixture = await createPreviewFixture(t);
  const mockClient = await createClient(t, fixture);
  const mock = await mockClient.callTool({
    name: 'render_preview',
    arguments: { slideId: '001-title' },
  });
  assert.equal(mock.isError, true);
  assert.equal(mock.structuredContent?.error.code, 'PREVIEW_UNAVAILABLE');
  const mockHealth = await mockClient.callTool({ name: 'project_health', arguments: {} });
  assert.equal(mockHealth.structuredContent?.capabilities.textPreview, false);
  assert.equal(mockHealth.structuredContent?.capabilities.sourceDiagnostics, false);
  const mockDiagnostics = await mockClient.callTool({
    name: 'get_diagnostics',
    arguments: { slideId: '001-title' },
  });
  assert.equal(mockDiagnostics.structuredContent?.validationAvailable, false);
  assert.match(mockDiagnostics.structuredContent?.diagnostics[0].message, /validation.*unavailable/i);

  const realClient = await createClient(t, fixture, {
    builderMode: 'real',
    detectTools: async () => previewTools,
  });
  const added = await realClient.callTool({
    name: 'create_slide',
    arguments: { type: 'text', title: 'Not yet built' },
  });
  const missing = await realClient.callTool({
    name: 'render_preview',
    arguments: { slideId: added.structuredContent.slide.id },
  });
  assert.equal(missing.isError, true);
  assert.equal(missing.structuredContent?.error.code, 'OUTPUT_MISSING');

  await writeRealMetadata(fixture, '001-title', 1);
  const stale = await realClient.callTool({
    name: 'write_file',
    arguments: {
      path: 'slides/001-title/slide.tex',
      content: '\\begin{frame}Changed source\\end{frame}',
    },
  });
  assert.equal(stale.isError, false);
  const changedSource = await realClient.callTool({
    name: 'render_preview',
    arguments: { slideId: '001-title' },
  });
  assert.equal(changedSource.isError, true);
  assert.equal(changedSource.structuredContent?.error.code, 'OUTPUT_STALE');
  await writeRealMetadata(fixture, '001-title', 1);
  await truncate(
    path.join(fixture, 'slides', '001-title', 'build', 'slide.pdf'),
    32 * 1024 * 1024 + 1,
  );
  const oversized = await realClient.callTool({
    name: 'render_preview',
    arguments: { slideId: '001-title' },
  });
  assert.equal(oversized.isError, true);
  assert.equal(oversized.structuredContent?.error.code, 'PREVIEW_LIMIT');
  assert.throws(() => renderPreviewSchema.parse({ slideId: '001-title', frameCount: 4 }));
});

test('render_preview reports failed real builds instead of using prior output', async (t) => {
  const fixture = await createPreviewFixture(t);
  await writeRealMetadata(fixture, '001-title', 1);
  const missingLatex = path.join(fixture, 'missing-latex-executable');
  const failingTools = {
    ...previewTools,
    latex: { found: true, state: 'ready', version: 'test', path: missingLatex, error: null },
    python: { found: true, state: 'ready', version: 'test', path: missingLatex, error: null },
    manim: { found: true, state: 'ready', version: 'test', path: missingLatex, error: null },
  };
  const client = await createClient(t, fixture, {
    builderMode: 'real',
    detectTools: async () => failingTools,
  });
  const build = await client.callTool({
    name: 'build_slide',
    arguments: { slideId: '001-title', force: true, waitSeconds: 60 },
  });
  assert.equal(build.structuredContent?.job.status, 'failed');
  const preview = await client.callTool({
    name: 'render_preview',
    arguments: { slideId: '001-title' },
  });
  assert.equal(preview.isError, true);
  assert.equal(preview.structuredContent?.error.code, 'OUTPUT_FAILED');
});

test('create_deck stores the LaTeX compiler and toolchain_doctor reports readiness without paths', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-mcp-doctor-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const ready = { found: true, state: 'ready', version: 'test', path: '/opt/tex/bin/tool', error: null };
  const broken = {
    found: false, state: 'missing', version: null, path: null,
    error: 'Executable is missing: /home/some user/tex/xelatex',
  };
  const windowsError = { ...broken, error: 'Executable is missing: C:\\Users\\Some User\\lualatex.exe' };
  const tools = {
    latex: ready, python: ready, manim: ready, ffmpeg: ready, typst: ready,
    latexCompilers: { pdflatex: ready, xelatex: broken, lualatex: windowsError },
  };
  const client = await createClient(t, directory, { detectTools: async () => tools });
  const call = async (name, args = {}) => (await client.callTool({ name, arguments: args })).structuredContent;

  assert.equal((await call('toolchain_doctor')).engine, null);
  assert.equal((await call('create_deck', { title: 'T', engine: 'typst', latexCompiler: 'xelatex' })).error.code, 'INVALID_PROJECT');
  const created = await call('create_deck', { title: 'T', engine: 'beamer', latexCompiler: 'xelatex' });
  assert.equal(created.manifest.latexCompiler, 'xelatex');

  const health = await call('project_health');
  assert.equal(health.latexCompiler, 'xelatex');
  const doctor = await call('toolchain_doctor');
  assert.equal(doctor.ready, false);
  assert.equal(doctor.latexCompiler, 'xelatex');
  assert.deepEqual(Object.keys(doctor.tools).sort(), ['ffmpeg', 'lualatex', 'manim', 'pdflatex', 'python', 'typst', 'xelatex']);
  assert.deepEqual(Object.keys(doctor.tools.xelatex).sort(), ['error', 'state', 'version']);
  assert.equal(doctor.fixes.length, 1);
  assert.match(doctor.fixes[0], /^xelatex is missing/);
  assert.doesNotMatch(JSON.stringify([health, doctor]), /\/opt\/|\/home\/|Users|some user/);
});

test('opt-in MCP terminal runs bounded Bash commands in the project', async (t) => {
  const bashPath = process.env.SLIDEFORGE_BASH_PATH ??
    (process.platform === 'win32'
      ? path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
      : 'bash');
  if (process.platform === 'win32' && !existsSync(bashPath)) {
    t.skip('Git Bash is not installed at the default Windows path.');
    return;
  }

  const fixture = await mkdtemp(path.join(os.tmpdir(), 'slideforge-mcp-terminal-'));
  await cp(path.join(repositoryRoot, 'fixtures/demo-lecture'), fixture, { recursive: true });
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const client = await createClient(t, fixture, {
    terminal: { enabled: true, bashPath },
  });
  const listed = await client.listTools();
  assert.ok(listed.tools.some((tool) => tool.name === 'terminal_run'));

  const result = await client.callTool({
    name: 'terminal_run',
    arguments: {
      command: 'test -f slide.tex && printf terminal-ok',
      cwd: 'slides/001-title',
    },
  });
  assert.equal(result.isError, false);
  assert.equal(result.structuredContent?.cwd, 'slides/001-title');
  assert.equal(result.structuredContent?.stdout, 'terminal-ok');
  assert.equal(result.structuredContent?.exitCode, 0);

  const traversal = await client.callTool({
    name: 'terminal_run',
    arguments: { command: 'pwd', cwd: '../' },
  });
  assert.equal(traversal.isError, true);
  assert.equal(traversal.structuredContent?.error.code, 'INVALID_PATH');

  const failed = await client.callTool({
    name: 'terminal_run',
    arguments: { command: 'exit 7' },
  });
  assert.equal(failed.isError, true);
  assert.equal(failed.structuredContent?.error.code, 'COMMAND_FAILED');
  assert.equal(failed.structuredContent?.error.details.exitCode, 7);

  const timedOut = await client.callTool({
    name: 'terminal_run',
    arguments: { command: 'sleep 5', timeoutMs: 1_000 },
  });
  assert.equal(timedOut.isError, true);
  assert.equal(timedOut.structuredContent?.error.code, 'COMMAND_TIMEOUT');

  const outputLimit = await client.callTool({
    name: 'terminal_run',
    arguments: { command: 'yes | head -c 40000' },
  });
  assert.equal(outputLimit.isError, true);
  assert.equal(outputLimit.structuredContent?.error.code, 'OUTPUT_LIMIT');
  assert.equal(outputLimit.structuredContent?.error.details.outputTruncated, true);
});

test('opt-in MCP terminal reports an unavailable Bash executable', async (t) => {
  const fixture = path.join(repositoryRoot, 'fixtures/demo-lecture');
  const client = await createClient(t, fixture, {
    terminal: {
      enabled: true,
      bashPath: path.join(os.tmpdir(), 'slideforge-missing-bash-executable'),
    },
  });
  const result = await client.callTool({
    name: 'terminal_run',
    arguments: { command: 'printf unreachable' },
  });
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent?.error.code, 'TERMINAL_UNAVAILABLE');
});

test('stdio MCP smoke lists tools and reports project health', async (t) => {
  // A copy, because reading slide status can update stored build metadata.
  const fixture = await mkdtemp(path.join(os.tmpdir(), 'slideforge-stdio-'));
  await cp(path.join(repositoryRoot, 'fixtures/demo-lecture'), fixture, { recursive: true });
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const cli = path.join(repositoryRoot, 'backend/.build/cli/main.js');
  const toolchainRoot = await mkdtemp(path.join(os.tmpdir(), 'slideforge-no-toolchain-'));
  t.after(() => rm(toolchainRoot, { recursive: true, force: true }));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'mcp', fixture],
    env: {
      ...process.env,
      SLIDEFORGE_BUILDER: 'mock',
      SLIDEFORGE_TOOLCHAIN_HOME: toolchainRoot,
    },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'slideforge-stdio-smoke', version: '1.0.0' });
  await client.connect(transport);
  t.after(async () => client.close());
  assert.equal(client.getServerVersion()?.name, 'kernova-slides');
  const listed = await client.listTools();
  assert.equal(listed.tools.length, 34);
  const health = await client.callTool({ name: 'project_health', arguments: {} });
  assert.equal(health.isError, false);
  assert.equal(health.structuredContent?.projectName, 'Electromagnetic Induction');
  assert.equal(health.structuredContent?.toolchain.python.state, 'missing');
});

test('MCP happy paths and low-to-high video verification flow', async (t) => {
  const fixture = await mkdtemp(path.join(os.tmpdir(), 'slideforge-mcp-'));
  await cp(path.join(repositoryRoot, 'fixtures/demo-lecture'), fixture, { recursive: true });
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const client = await createClient(t, fixture);

  const health = await client.callTool({ name: 'project_health', arguments: {} });
  assert.equal(health.isError, false);
  assert.equal(health.structuredContent?.builderMode, 'mock');
  assert.equal(health.structuredContent?.toolchain.ffmpeg.state, 'missing');
  assert.match(health.structuredContent?.builderModeReason, /Mock builder mode was explicitly requested/);

  const slides = await client.callTool({ name: 'list_slides', arguments: {} });
  assert.equal(slides.isError, false);
  assert.ok(slides.structuredContent?.slides.length >= 6);

  const read = await client.callTool({
    name: 'read_file',
    arguments: { path: 'slides/001-title/slide.tex' },
  });

  await t.test('MCP file tools reject project symlinks and concurrent writes stay atomic', async (t) => {
    const fixture = await mkdtemp(path.join(os.tmpdir(), 'slideforge-mcp-files-'));
    await cp(path.join(repositoryRoot, 'fixtures/demo-lecture'), fixture, { recursive: true });
    t.after(() => rm(fixture, { recursive: true, force: true }));
    const external = path.join(path.dirname(fixture), `${path.basename(fixture)}-outside.txt`);
    await writeFile(external, 'private');
    t.after(() => rm(external, { force: true }));
    try {
      await symlink(external, path.join(fixture, 'slides/001-title/private.txt'));
    } catch (error) {
      if (['EPERM', 'EACCES', 'ENOSYS', 'EINVAL'].includes(error?.code)) {
        t.skip(`The OS did not permit creating the symlink fixture (${error.code}).`);
        return;
      }
      throw error;
    }
    const client = await createClient(t, fixture);

    const read = await client.callTool({
      name: 'read_file',
      arguments: { path: 'slides/001-title/private.txt' },
    });
    assert.equal(read.isError, true);
    assert.equal(read.structuredContent?.error.code, 'INVALID_PATH');
    const write = await client.callTool({
      name: 'write_file',
      arguments: { path: 'slides/001-title/private.txt', content: 'overwrite' },
    });
    assert.equal(write.isError, true);
    assert.equal(write.structuredContent?.error.code, 'INVALID_PATH');
    assert.equal(await readFile(external, 'utf8'), 'private');

    const first = 'first complete source content\n'.repeat(100);
    const second = 'second complete source content\n'.repeat(100);
    const writes = await Promise.all([
      client.callTool({
        name: 'write_file',
        arguments: { path: 'slides/001-title/concurrent.txt', content: first },
      }),
      client.callTool({
        name: 'write_file',
        arguments: { path: 'slides/001-title/concurrent.txt', content: second },
      }),
    ]);
    assert.ok(writes.every((result) => result.isError === false));
    const finalContent = await readFile(
      path.join(fixture, 'slides/001-title/concurrent.txt'),
      'utf8',
    );
    assert.ok(finalContent === first || finalContent === second);
  });
  assert.equal(read.isError, false);
  assert.equal(typeof read.structuredContent?.content, 'string');
  const expectedHash = createHash('sha256')
    .update(read.structuredContent.content, 'utf8')
    .digest('hex');
  assert.equal(read.structuredContent?.hash, expectedHash);

  const write = await client.callTool({
    name: 'write_file',
    arguments: {
      path: 'slides/001-title/slide.tex',
      content: read.structuredContent.content,
      expectedHash: read.structuredContent.hash,
    },
  });
  assert.equal(write.isError, false);
  assert.equal(write.structuredContent?.hash, expectedHash);

  const before = await client.callTool({
    name: 'render_video',
    arguments: { slideId: '004-coil-demo', quality: 'high', waitSeconds: 0 },
  });
  assert.equal(before.isError, true);
  assert.equal(before.structuredContent?.error.code, 'not_verified');

  const low = await client.callTool({
    name: 'render_video',
    arguments: { slideId: '004-coil-demo', quality: 'low', waitSeconds: 60 },
  });
  assert.equal(low.isError, false);
  assert.equal(low.structuredContent?.job.status, 'succeeded');
  const buildMetadata = JSON.parse(await readFile(
    path.join(fixture, 'slides/004-coil-demo/build/meta.json'),
    'utf8',
  ));
  assert.match(buildMetadata.lowRenderSourceHash, /^[a-f0-9]{64}$/);

  const verify = await client.callTool({
    name: 'mark_video_verified',
    arguments: { slideId: '004-coil-demo', verified: true },
  });
  assert.equal(verify.isError, false);

  const high = await client.callTool({
    name: 'render_video',
    arguments: { slideId: '004-coil-demo', quality: 'high', waitSeconds: 60 },
  });
  assert.equal(high.isError, false);
  assert.equal(high.structuredContent?.job.status, 'succeeded');

  const denied = await client.callTool({
    name: 'read_file',
    arguments: { path: '../outside.txt' },
  });
  assert.equal(denied.isError, true);
  assert.equal(denied.structuredContent?.error.code, 'INVALID_PATH');

  const deleteDenied = await client.callTool({
    name: 'delete_slide',
    arguments: { slideId: '001-title', confirm: false },
  });
  assert.equal(deleteDenied.isError, true);
  assert.equal(deleteDenied.structuredContent?.error.code, 'INVALID_REQUEST');
});

test('edit_file requires a current hash, edits one exact match, and restores from a checkpoint', async (t) => {
  const fixture = await createPreviewFixture(t);
  const sourcePath = path.join(fixture, 'slides', '001-title', 'slide.tex');
  await writeFile(sourcePath, 'opening phrase; unique target; closing phrase\n');
  const client = await createClient(t, fixture);
  const read = await client.callTool({
    name: 'read_file',
    arguments: { path: 'slides/001-title/slide.tex' },
  });
  const hash = read.structuredContent?.hash;

  const edited = await client.callTool({
    name: 'edit_file',
    arguments: {
      path: 'slides/001-title/slide.tex',
      expectedHash: hash,
      oldText: 'unique target',
      newText: 'updated target',
    },
  });
  assert.equal(edited.isError, false);
  assert.equal(await readFile(sourcePath, 'utf8'), 'opening phrase; updated target; closing phrase\n');
  assert.match(edited.structuredContent?.checkpointId, /^[0-9]{13}-[0-9a-f-]{36}$/);

  const stale = await client.callTool({
    name: 'edit_file',
    arguments: {
      path: 'slides/001-title/slide.tex',
      expectedHash: hash,
      oldText: 'updated target',
      newText: 'stale overwrite',
    },
  });
  assert.equal(stale.isError, true);
  assert.equal(stale.structuredContent?.error.code, 'CONFLICT');

  const ambiguous = await client.callTool({
    name: 'edit_file',
    arguments: {
      path: 'slides/001-title/slide.tex',
      expectedHash: edited.structuredContent?.hash,
      oldText: 'phrase',
      newText: 'replacement',
    },
  });
  assert.equal(ambiguous.isError, true);
  assert.equal(ambiguous.structuredContent?.error.code, 'EDIT_AMBIGUOUS');
  const missing = await client.callTool({
    name: 'edit_file',
    arguments: {
      path: 'slides/001-title/slide.tex',
      expectedHash: edited.structuredContent?.hash,
      oldText: 'missing fragment',
      newText: 'replacement',
    },
  });
  assert.equal(missing.isError, true);
  assert.equal(missing.structuredContent?.error.code, 'EDIT_NOT_FOUND');

  const listed = await client.callTool({ name: 'list_checkpoints', arguments: {} });
  assert.equal(listed.isError, false);
  assert.equal(listed.structuredContent?.checkpoints[0].id, edited.structuredContent?.checkpointId);
  const restored = await client.callTool({
    name: 'restore_checkpoint',
    arguments: { checkpointId: edited.structuredContent?.checkpointId, confirm: true },
  });
  assert.equal(restored.isError, false);
  assert.equal(await readFile(sourcePath, 'utf8'), 'opening phrase; unique target; closing phrase\n');
  assert.ok(restored.structuredContent?.safetyCheckpointId);
});

test('add_asset validates media signatures, extensions, size and project paths', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3]);
  const added = await client.callTool({
    name: 'add_asset',
    arguments: {
      path: 'figures/imported.png',
      mimeType: 'image/png',
      contentBase64: png.toString('base64'),
    },
  });
  assert.equal(added.isError, false, JSON.stringify(added.structuredContent));
  assert.deepEqual(
    await readFile(path.join(fixture, 'figures', 'imported.png')),
    png,
  );
  const overwrite = await client.callTool({
    name: 'add_asset',
    arguments: {
      path: 'figures/imported.png',
      mimeType: 'image/png',
      contentBase64: png.toString('base64'),
    },
  });
  assert.equal(overwrite.isError, true);
  assert.equal(overwrite.structuredContent?.error.code, 'ASSET_EXISTS');
  const mismatch = await client.callTool({
    name: 'add_asset',
    arguments: {
      path: 'figures/wrong.jpg',
      mimeType: 'image/png',
      contentBase64: png.toString('base64'),
    },
  });
  assert.equal(mismatch.isError, true);
  assert.equal(mismatch.structuredContent?.error.code, 'ASSET_INVALID');

  const unsafeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const rejectedSvg = await client.callTool({
    name: 'add_asset',
    arguments: {
      path: 'figures/unsafe.svg',
      mimeType: 'image/svg+xml',
      contentBase64: unsafeSvg.toString('base64'),
    },
  });
  assert.equal(rejectedSvg.isError, true);
  assert.equal(rejectedSvg.structuredContent?.error.code, 'ASSET_INVALID');

  const oversizedPng = Buffer.alloc(8 * 1024 * 1024 + 1);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(oversizedPng);
  const oversized = await client.callTool({
    name: 'add_asset',
    arguments: {
      path: 'figures/too-large.png',
      mimeType: 'image/png',
      contentBase64: oversizedPng.toString('base64'),
    },
  });
  assert.equal(oversized.isError, true);
  assert.equal(oversized.structuredContent?.error.code, 'ASSET_TOO_LARGE');
  const traversal = await client.callTool({
    name: 'add_asset',
    arguments: {
      path: '../outside.png',
      mimeType: 'image/png',
      contentBase64: png.toString('base64'),
    },
  });
  assert.equal(traversal.isError, true);
  assert.equal(traversal.structuredContent?.error.code, 'INVALID_PATH');
});

test('MCP reserved path checks reject uppercase internal paths before lookup', async (t) => {
  const fixture = await createPreviewFixture(t);
  const internalDirectory = path.join(fixture, '.slideforge');
  const internalFile = path.join(internalDirectory, 'internal-secret.txt');
  await mkdir(path.join(internalDirectory, 'checkpoints'), { recursive: true });
  await writeFile(internalFile, 'private checkpoint contents');
  const checkpointId = '9999999999999-12345678-1234-1234-1234-123456789abc';
  await writeFile(
    path.join(internalDirectory, 'checkpoints', `${checkpointId}.json`),
    JSON.stringify({
      id: checkpointId,
      createdAt: new Date().toISOString(),
      operation: 'forged',
      files: [{ path: '.SLIDEFORGE/internal-secret.txt', content: Buffer.from('overwritten').toString('base64') }],
      replaceDirectories: [],
      totalBytes: Buffer.byteLength('overwritten'),
    }),
  );
  await mkdir(path.join(fixture, '.SLIDEFORGE'), { recursive: true });
  await writeFile(
    path.join(fixture, '.SLIDEFORGE', 'search-secret.txt'),
    'private-search-term',
  );
  const client = await createClient(t, fixture);

  const read = await client.callTool({
    name: 'read_file',
    arguments: { path: '.SLIDEFORGE/internal-secret.txt' },
  });
  assert.equal(read.isError, true);
  assert.equal(read.structuredContent?.error.code, 'INVALID_PATH');
  const write = await client.callTool({
    name: 'write_file',
    arguments: { path: '.SLIDEFORGE/new.txt', content: 'nope' },
  });
  assert.equal(write.isError, true);
  assert.equal(write.structuredContent?.error.code, 'WRITE_FORBIDDEN');
  const edit = await client.callTool({
    name: 'edit_file',
    arguments: {
      path: '.SLIDEFORGE/internal-secret.txt',
      expectedHash: createHash('sha256').update('private checkpoint contents').digest('hex'),
      oldText: 'private',
      newText: 'changed',
    },
  });
  assert.equal(edit.isError, true);
  assert.equal(edit.structuredContent?.error.code, 'WRITE_FORBIDDEN');
  const asset = await client.callTool({
    name: 'add_asset',
    arguments: {
      path: '.SLIDEFORGE/new.png',
      mimeType: 'image/png',
      contentBase64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64'),
    },
  });
  assert.equal(asset.isError, true);
  assert.equal(asset.structuredContent?.error.code, 'WRITE_FORBIDDEN');
  const searchDirectory = await client.callTool({
    name: 'search_files',
    arguments: { query: 'private', directory: '.SLIDEFORGE' },
  });
  assert.equal(searchDirectory.isError, true);
  assert.equal(searchDirectory.structuredContent?.error.code, 'INVALID_PATH');
  const searchAll = await client.callTool({
    name: 'search_files',
    arguments: { query: 'private-search-term' },
  });
  assert.equal(searchAll.isError, false);
  assert.equal(searchAll.structuredContent?.matches.length, 0);
  const restore = await client.callTool({
    name: 'restore_checkpoint',
    arguments: { checkpointId, confirm: true },
  });
  assert.equal(restore.isError, true);
  assert.equal(restore.structuredContent?.error.code, 'INVALID_PATH');
  assert.equal(await readFile(internalFile, 'utf8'), 'private checkpoint contents');
});

test('undoing an added video over 16 MB works and can be redone', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const bytes = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(17 * 1024 * 1024, 7)]);
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(result.isError, false, JSON.stringify(result.structuredContent));
    return result.structuredContent;
  };
  const restore = (checkpointId) => call('restore_checkpoint', { checkpointId, confirm: true });
  const asset = path.join(fixture, 'assets', 'large.mp4');

  const added = await call('add_asset', {
    path: 'assets/large.mp4', mimeType: 'video/mp4', contentBase64: bytes.toString('base64'),
  });
  const undone = await restore(added.checkpointId);
  assert.equal(existsSync(asset), false);
  const redone = await restore(undone.safetyCheckpointId);
  assert.ok(bytes.equals(await readFile(asset)));

  // A damaged stored copy must be refused before any project file changes.
  const checkpointDirectory = path.join(fixture, '.slideforge', 'checkpoints');
  await writeFile(path.join(checkpointDirectory, `${undone.safetyCheckpointId}.0.bin`), 'damaged');
  await restore(redone.safetyCheckpointId);
  const refused = await client.callTool({
    name: 'restore_checkpoint',
    arguments: { checkpointId: undone.safetyCheckpointId, confirm: true },
  });
  assert.equal(refused.structuredContent?.error.code, 'INVALID_CHECKPOINT');
  assert.equal(existsSync(asset), false);
});

test('one corrupt checkpoint does not hide the others', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const added = await client.callTool({
    name: 'create_section',
    arguments: { title: 'Extra' },
  });
  assert.equal(added.isError, false);
  const directory = path.join(fixture, '.slideforge', 'checkpoints');
  const id = (suffix) => `9999999999999-00000000-0000-0000-0000-00000000000${suffix}`;
  await writeFile(path.join(directory, `${id(1)}.json`), '{ truncated');
  await writeFile(path.join(directory, `${id(2)}.json`), JSON.stringify({
    id: id(2), createdAt: '', operation: 'x', files: [], replaceDirectories: [null], totalBytes: 0,
  }));

  const listed = await client.callTool({ name: 'list_checkpoints', arguments: { limit: 1 } });
  assert.equal(listed.isError, false, JSON.stringify(listed.structuredContent));
  assert.deepEqual(
    listed.structuredContent?.checkpoints.map((checkpoint) => checkpoint.id),
    [added.structuredContent.checkpointId],
  );
});

test('same-path authoring calls serialize expectedHash and asset existence checks', async (t) => {
  const fixture = await createPreviewFixture(t);
  const sourcePath = path.join(fixture, 'slides', '001-title', 'slide.tex');
  await writeFile(sourcePath, 'common edit target\n');
  const client = await createClient(t, fixture);

  const initialRead = await client.callTool({
    name: 'read_file',
    arguments: { path: 'slides/001-title/slide.tex' },
  });
  const expectedHash = initialRead.structuredContent?.hash;
  const edits = await Promise.all([
    client.callTool({
      name: 'edit_file',
      arguments: {
        path: 'slides/001-title/slide.tex',
        expectedHash,
        oldText: 'common',
        newText: 'first',
      },
    }),
    client.callTool({
      name: 'edit_file',
      arguments: {
        path: 'slides/001-title/slide.tex',
        expectedHash,
        oldText: 'common',
        newText: 'second',
      },
    }),
  ]);
  assert.equal(edits.filter((result) => !result.isError).length, 1);
  assert.equal(edits.find((result) => result.isError)?.structuredContent?.error.code, 'CONFLICT');

  const writePath = path.join(fixture, 'concurrent-write.txt');
  await writeFile(writePath, 'original');
  const writeRead = await client.callTool({
    name: 'read_file',
    arguments: { path: 'concurrent-write.txt' },
  });
  const writes = await Promise.all(['first write', 'second write'].map((content) =>
    client.callTool({
      name: 'write_file',
      arguments: { path: 'concurrent-write.txt', content, expectedHash: writeRead.structuredContent?.hash },
    }),
  ));
  assert.equal(writes.filter((result) => !result.isError).length, 1);
  assert.equal(writes.find((result) => result.isError)?.structuredContent?.error.code, 'CONFLICT');

  const firstAsset = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
  const secondAsset = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 2]);
  const assets = await Promise.all([firstAsset, secondAsset].map((content) =>
    client.callTool({
      name: 'add_asset',
      arguments: {
        path: 'figures/concurrent.png',
        mimeType: 'image/png',
        contentBase64: content.toString('base64'),
      },
    }),
  ));
  assert.equal(assets.filter((result) => !result.isError).length, 1);
  assert.equal(assets.find((result) => result.isError)?.structuredContent?.error.code, 'ASSET_EXISTS');
  const accepted = assets[0].isError ? secondAsset : firstAsset;
  assert.ok((await readFile(path.join(fixture, 'figures', 'concurrent.png'))).equals(accepted));
});

test('invalid writes are rejected before any file or checkpoint changes', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  const checkpoints = async () => (await call('list_checkpoints')).structuredContent.checkpoints;
  const slidePath = 'slides/001-title/slide.json';
  const manifest = await readFile(path.join(fixture, 'slideforge.json'));
  const slide = await readFile(path.join(fixture, slidePath));
  const hash = createHash('sha256').update(slide).digest('hex');

  const rejected = [
    ['write_file', { path: slidePath, content: '{' }, 'INVALID_SLIDE'],
    ['edit_file', { path: slidePath, expectedHash: hash, oldText: '{', newText: '[' }, 'INVALID_SLIDE'],
    ['write_file', { path: 'slideforge.json', content: '{}' }, 'INVALID_PROJECT'],
    ['write_file', { path: 'slides/Bad_Id/slide.tex', content: 'x' }, 'INVALID_SLIDE'],
    ['update_slide', { slideId: '001-title', caption: 'text slides have no caption' }, 'INVALID_SLIDE'],
    ['reorder_slides', { ids: ['001-title'] }, 'INVALID_ORDER'],
    ['delete_slide', { slideId: '999-missing', confirm: true }, 'SLIDE_NOT_FOUND'],
    ['mark_video_verified', { slideId: '001-title', verified: true }, 'INVALID_SLIDE'],
  ];
  for (const [name, args, code] of rejected) {
    const result = await call(name, args);
    assert.equal(result.isError, true, name);
    assert.equal(result.structuredContent.error.code, code, name);
  }
  assert.deepEqual(await checkpoints(), []);
  assert.deepEqual(await readFile(path.join(fixture, 'slideforge.json')), manifest);
  assert.deepEqual(await readFile(path.join(fixture, slidePath)), slide);
  assert.equal(existsSync(path.join(fixture, 'slides', 'Bad_Id')), false);

  // A source file may be written before its slide metadata exists.
  const early = await call('write_file', { path: 'slides/900-draft/slide.tex', content: 'draft' });
  assert.equal(early.isError, false);
});

test('search_files returns bounded project-text matches and rejects internal paths', async (t) => {
  const fixture = await createPreviewFixture(t);
  await writeFile(path.join(fixture, 'search-notes.txt'), 'needle here\nsecond Needle\n');
  await writeFile(path.join(fixture, 'large-search.txt'), 'x'.repeat(256 * 1024 + 1));
  const client = await createClient(t, fixture);
  const result = await client.callTool({
    name: 'search_files',
    arguments: { query: 'needle', limit: 10 },
  });
  assert.equal(result.isError, false);
  assert.equal(result.structuredContent?.matches.length, 2);
  assert.deepEqual(
    result.structuredContent?.matches.map((match) => [match.path, match.line]),
    [['search-notes.txt', 1], ['search-notes.txt', 2]],
  );
  assert.ok(result.structuredContent?.skippedFiles >= 1);
  const internal = await client.callTool({
    name: 'search_files',
    arguments: { query: 'needle', directory: '.slideforge' },
  });
  assert.equal(internal.isError, true);
  assert.equal(internal.structuredContent?.error.code, 'INVALID_PATH');
});

test('delete_slide checkpoints the slide and safe restore brings it back', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const deleted = await client.callTool({
    name: 'delete_slide',
    arguments: { slideId: '001-title', confirm: true },
  });
  assert.equal(deleted.isError, false);
  assert.equal(await existsSync(path.join(fixture, 'slides', '001-title')), false);
  const restored = await client.callTool({
    name: 'restore_checkpoint',
    arguments: { checkpointId: deleted.structuredContent?.checkpointId, confirm: true },
  });
  assert.equal(restored.isError, false, JSON.stringify(restored.structuredContent));
  assert.equal(await existsSync(path.join(fixture, 'slides', '001-title', 'slide.json')), true);
  const slides = await client.callTool({ name: 'list_slides', arguments: {} });
  assert.ok(slides.structuredContent?.slides.some((slide) => slide.id === '001-title'));
});

test('MCP file writes reject metadata that would make the project unloadable', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const slidePath = 'slides/001-title/slide.json';
  const manifest = JSON.parse(await readFile(path.join(fixture, 'slideforge.json'), 'utf8'));
  const slide = JSON.parse(await readFile(path.join(fixture, slidePath), 'utf8'));
  for (const [file, content, code] of [
    ['slideforge.json', { ...manifest, slides: [...manifest.slides, '999-missing'] }, 'SLIDE_NOT_FOUND'],
    [slidePath, { ...slide, source: 'absent.tex' }, 'INVALID_SLIDE'],
    ['SlideForge.json', {}, 'INVALID_PATH'],
    ['slides/001-title/Slide.json', {}, 'INVALID_PATH'],
  ]) {
    const result = await client.callTool({ name: 'write_file', arguments: { path: file, content: JSON.stringify(content) } });
    assert.equal(result.isError, true, file);
    assert.equal(result.structuredContent?.error.code, code, file);
  }
  const project = await client.callTool({ name: 'list_slides', arguments: {} });
  assert.equal(project.isError, false);
});

test('MCP write_file can restore a missing slide source', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  await rm(path.join(fixture, 'slides/001-title/slide.tex'));
  const result = await client.callTool({
    name: 'write_file',
    arguments: { path: 'slides/001-title/slide.tex', content: '\\begin{frame}Restored\\end{frame}\n' },
  });
  assert.equal(result.isError, false, JSON.stringify(result.structuredContent));
});

test('the write_file hash matches the file after a verification reset rewrites it', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const file = 'slides/004-coil-demo/slide.json';
  const slide = JSON.parse(await readFile(path.join(fixture, file), 'utf8'));
  const result = await client.callTool({
    name: 'write_file',
    arguments: { path: file, content: JSON.stringify({ ...slide, verified: true, verifiedSourceHash: '0'.repeat(64) }) },
  });
  assert.equal(result.isError, false, JSON.stringify(result.structuredContent));
  const stored = await readFile(path.join(fixture, file));
  assert.equal(JSON.parse(stored.toString('utf8')).verifiedSourceHash, null);
  assert.equal(result.structuredContent?.hash, createHash('sha256').update(stored).digest('hex'));
});

test('add_asset accepts the video types it documents', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const videos = {
    'video/mp4': ['assets/clip.mp4', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(9 * 1024 * 1024)])],
    'video/webm': ['assets/clip.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1])],
  };
  for (const [mimeType, [file, bytes]] of Object.entries(videos)) {
    const result = await client.callTool({
      name: 'add_asset',
      arguments: { path: file, mimeType, contentBase64: bytes.toString('base64') },
    });
    assert.equal(result.isError, false, JSON.stringify(result.content));
    assert.ok((await readFile(path.join(fixture, file))).equals(bytes));
  }
});

test('list_files skips internal directories while walking the project', async (t) => {
  const fixture = await createPreviewFixture(t);
  await mkdir(path.join(fixture, 'node_modules/pkg'), { recursive: true });
  await writeFile(path.join(fixture, 'node_modules/pkg/index.js'), 'x');
  const client = await createClient(t, fixture);
  const result = await client.callTool({ name: 'list_files', arguments: {} });
  assert.equal(result.isError, false, JSON.stringify(result.structuredContent));
  assert.ok(result.structuredContent.entries.every((entry) => !entry.path.startsWith('node_modules')));
});

test('concurrent MCP slide creation keeps every slide', async (t) => {
  const fixture = await createPreviewFixture(t);
  const client = await createClient(t, fixture);
  const created = await Promise.all(['A', 'A', 'B', 'C'].map((title) =>
    client.callTool({ name: 'create_slide', arguments: { type: 'text', title } })));
  assert.ok(created.every((result) => !result.isError), JSON.stringify(created.map((result) => result.structuredContent)));
  const manifest = JSON.parse(await readFile(path.join(fixture, 'slideforge.json'), 'utf8'));
  const before = JSON.parse(await readFile(path.join(repositoryRoot, 'fixtures/demo-lecture/slideforge.json'), 'utf8'));
  assert.equal(new Set(manifest.slides).size, before.slides.length + 4);
});
