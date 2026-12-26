import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises';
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
import { hashInputs } from '../.build/core/hash-service.js';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);

const noTools = {
  latex: { found: false, state: 'missing', version: null, path: null, error: null },
  python: { found: false, state: 'missing', version: null, path: null, error: null },
  manim: { found: false, state: 'missing', version: null, path: null, error: null },
  ffmpeg: { found: false, state: 'missing', version: null, path: null, error: null },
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

test('registered MCP tools match the 20-tool contract', async (t) => {
  const fixture = path.join(repositoryRoot, 'fixtures/demo-lecture');
  const client = await createClient(t, fixture);
  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name).sort();
  const contract = JSON.parse(await readFile(path.join(repositoryRoot, 'contract/mcp-tools.json'), 'utf8'));
  assert.deepEqual(names, [...contract.tools].sort());
  assert.deepEqual(contract.optionalTools, ['terminal_run']);
  assert.equal(names.length, 20);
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
  const textMetadata = await writeRealMetadata(fixture, '001-title', 1);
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
  assert.equal(textResult.isError, false);
  assert.equal(textResult.structuredContent?.outputVersion, textMetadata.inputHash);
  assert.ok(textResult.structuredContent?.dimensions.width <= 1_600);
  assert.ok(textResult.structuredContent?.dimensions.height <= 1_200);
  const textImage = textResult.content.find((item) => item.type === 'image');
  assert.equal(textImage?.mimeType, 'image/png');
  assert.ok(Buffer.from(textImage.data, 'base64').length > 100);

  const videoMetadata = await writeRealMetadata(fixture, '004-coil-demo');
  const videoResult = await client.callTool({
    name: 'render_preview',
    arguments: { slideId: '004-coil-demo', frameCount: 2 },
  });
  assert.equal(videoResult.isError, false, JSON.stringify(videoResult.structuredContent));
  assert.equal(videoResult.structuredContent?.outputVersion, videoMetadata.inputHash);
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
  const fixture = path.join(repositoryRoot, 'fixtures/demo-lecture');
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
  const listed = await client.listTools();
  assert.equal(listed.tools.length, 20);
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

  test('MCP file tools reject project symlinks and concurrent writes stay atomic', async (t) => {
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
