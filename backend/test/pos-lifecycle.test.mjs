import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createServer } from '../.build/server/app.js';
import { openPos, savePos } from '../.build/documents/pos.js';
import { SLIDE_LAYOUTS } from '../.build/engines/layouts.js';

const execute = promisify(execFile);

test('an existing POS keeps new layouts, order, restored slides and media through edit, save, close and reopen', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pos-editing-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'demo');
  await cp(new URL('../../fixtures/demo-lecture', import.meta.url), directory, { recursive: true });
  const archive = join(root, 'existing.pos');
  await savePos(directory, archive);

  let app = await createServer({ projectPath: archive, logger: false });
  t.after(() => app.close());
  const call = async (method, url, payload) => {
    const response = await app.inject({ method, url, payload });
    assert.ok(response.statusCode < 300, `${method} ${url}: ${response.body}`);
    return response;
  };
  const existing = (await call('GET', '/api/project')).json().slides.map((slide) => slide.id);
  const added = [];
  for (const layout of SLIDE_LAYOUTS) {
    added.push((await call('POST', '/api/slides', { type: 'text', title: layout, layout })).json().id);
  }
  await call('DELETE', `/api/slides/${existing[0]}`);
  await call('POST', `/api/slides/${existing[0]}/restore`);
  const order = [...added, ...existing];
  await call('PUT', '/api/slides/order', { ids: order });
  const source = `slides/${added[0]}/slide.tex`;
  const file = (await call('GET', `/api/files?path=${encodeURIComponent(source)}`)).json();
  const content = '\\begin{frame}\n\\includegraphics{assets/figure.png}\n\\end{frame}\n';
  await call('PUT', '/api/files', { ...file, content });
  await call('PUT', '/api/files', { path: 'assets/figure.png.txt', content: 'media\n', expectedHash: null });
  const edited = (await call('GET', '/api/project')).json();
  await call('POST', '/api/project/package', {});
  await app.close();

  app = await createServer({ projectPath: archive, logger: false });
  const reopened = (await call('GET', '/api/project')).json();
  assert.deepEqual(reopened.manifest, edited.manifest);
  assert.deepEqual(reopened.slides.map((slide) => slide.id), order);
  assert.equal((await call('GET', `/api/files?path=${encodeURIComponent(source)}`)).json().content, content);
  assert.equal((await call('GET', '/api/files?path=assets%2Ffigure.png.txt')).json().content, 'media\n');
});

test('native document attaches, reopens, tracks edits and refuses to overwrite a changed package', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pos-lifecycle-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'demo');
  await cp(new URL('../../fixtures/demo-lecture', import.meta.url), directory, { recursive: true });
  const packagePath = join(root, 'lecture.pos');
  let app = await createServer({ projectPath: directory, logger: false });
  t.after(() => app.close());

  const payload = (method, url, body) => app.inject({ method, url, payload: body });
  const status = () => payload('GET', '/api/project/package');
  const save = (body = {}) => payload('POST', '/api/project/package', body);
  assert.deepEqual((await status()).json(), { path: null, id: null, dirty: false });
  assert.equal((await save()).statusCode, 400);
  const first = await save({ path: packagePath });
  assert.equal(first.statusCode, 200, first.body);
  const identity = first.json().id;
  assert.match(identity, /^[a-f0-9-]{36}$/);
  const original = (await payload('GET', '/api/project')).json();
  assert.equal((await save({ path: packagePath })).statusCode, 409);

  await app.close();
  app = await createServer({ projectPath: packagePath, logger: false });
  assert.equal((await status()).json().id, identity);
  assert.deepEqual((await payload('GET', '/api/project')).json().manifest, original.manifest);
  const source = 'slides/001-title/slide.tex';
  const file = await payload('GET', `/api/files?path=${encodeURIComponent(source)}`);
  const edited = `${file.json().content}\n% native document edit\n`;
  const changed = await payload('PUT', '/api/files', { ...file.json(), content: edited });
  assert.equal(changed.statusCode, 200, changed.body);
  assert.equal((await status()).json().dirty, true);
  const saved = await save();
  assert.equal(saved.statusCode, 200, saved.body);
  assert.equal(saved.json().id, identity);
  assert.equal(saved.json().dirty, false);

  await app.close();
  app = await createServer({ projectPath: packagePath, logger: false });
  assert.equal((await payload('GET', `/api/files?path=${encodeURIComponent(source)}`)).json().content, edited);
  const final = await readFile(packagePath);
  const competing = Buffer.from('external replacement');
  await writeFile(packagePath, competing);
  const conflict = await save();
  assert.equal(conflict.statusCode, 409, conflict.body);
  assert.deepEqual(await readFile(packagePath), competing);
  const invalid = await payload('POST', '/api/project/open', { path: packagePath });
  assert.equal(invalid.statusCode, 400, invalid.body);
  assert.equal((await status()).json().id, identity);
  await writeFile(packagePath, final);
  const copyPath = join(root, 'copy.pos');
  const copy = await save({ path: copyPath });
  assert.equal(copy.statusCode, 200, copy.body);
  assert.notEqual(copy.json().id, identity);
  const unrelated = await save({ path: packagePath });
  assert.equal(unrelated.statusCode, 409, unrelated.body);
  assert.deepEqual(await readFile(packagePath), final);
});

test('CLI validates a POS document and can repackage edits made over MCP', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pos-cli-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const demo = fileURLToPath(new URL('../../fixtures/maxwell-equations', import.meta.url));
  const cli = fileURLToPath(new URL('../.build/cli/main.js', import.meta.url));
  const pos = join(root, 'demo.pos');
  const unpacked = join(root, 'unpacked');
  const run = (...args) => execute(process.execPath, [cli, 'pos', ...args]);
  const packed = JSON.parse((await run('pack', demo, pos)).stdout);
  const inspected = JSON.parse((await run('inspect', pos)).stdout);
  assert.equal(inspected.id, packed.id);
  await run('unpack', pos, unpacked);
  const project = await readFile(join(unpacked, 'slideforge.json'));
  assert.deepEqual(project, await readFile(join(demo, 'slideforge.json')));
  await assert.rejects(run('unpack', pos, unpacked));

  const client = new Client({ name: 'paper-pos-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'mcp', unpacked],
    env: { ...process.env, SLIDEFORGE_BUILDER: 'mock' },
    stderr: 'pipe',
  });
  const slide = `slides/${JSON.parse(project).slides[0]}`;
  const metadata = JSON.parse(await readFile(join(unpacked, slide, 'slide.json')));
  const path = `${slide}/${metadata.source}`;
  await client.connect(transport);
  let edited;
  try {
    const read = await client.callTool({ name: 'read_file', arguments: { path } });
    assert.equal(read.isError, false, JSON.stringify(read.structuredContent));
    edited = `${read.structuredContent.content}\n% edited over MCP\n`;
    const write = await client.callTool({
      name: 'write_file',
      arguments: { path, content: edited, expectedHash: read.structuredContent.hash },
    });
    assert.equal(write.isError, false, JSON.stringify(write.structuredContent));
  } finally {
    await client.close();
  }
  const revised = join(root, 'revised.pos');
  const reopened = join(root, 'reopened');
  await run('pack', unpacked, revised);
  await run('unpack', revised, reopened);
  assert.equal(await readFile(join(reopened, path), 'utf8'), edited);
  assert.deepEqual(await readFile(join(reopened, 'slideforge.json')), project);
});

test('a newly created directory project and its uploaded asset round trip through POS', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pos-new-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const app = await createServer({ logger: false });
  t.after(() => app.close());
  const path = join(root, 'new-project');
  const archive = join(root, 'new-project.pos');
  const created = await app.inject({
    method: 'POST',
    url: '/api/project/create',
    payload: { path, title: 'New native presentation' },
  });

  assert.equal(created.statusCode, 201, created.body);
  const image = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const upload = await app.inject({
    method: 'POST', url: '/api/assets?filename=Imported.PNG',
    headers: { 'content-type': 'application/octet-stream' },
    payload: image,
  });
  assert.equal(upload.statusCode, 201, upload.body);
  const result = await app.inject({
    method: 'POST',
    url: '/api/project/package',
    payload: { path: archive },
  });
  assert.equal(result.statusCode, 200, result.body);
  const opened = await app.inject({
    method: 'POST',
    url: '/api/project/open',
    payload: { path: archive },
  });
  assert.equal(opened.statusCode, 200, opened.body);
  assert.deepEqual(opened.json(), created.json());
  const unpacked = join(root, 'unpacked');
  await mkdir(unpacked);
  await openPos(archive, unpacked);
  assert.deepEqual(await readFile(join(unpacked, upload.json().path)), image);
  const jobs = await app.inject('/api/jobs');
  assert.deepEqual(jobs.json().jobs, []);
});

test('interactive slide source, declarations, and fallback survive POS save and reopen', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pos-interactive-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'demo');
  await cp(new URL('../../fixtures/demo-lecture', import.meta.url), directory, { recursive: true });
  const archive = join(root, 'interactive.pos');
  let app = await createServer({ projectPath: directory, logger: false });
  t.after(() => app.close());
  const create = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: {
      type: 'interactive',
      title: 'Wave canvas',
      parameters: {
        amplitude: { type: 'number', default: 1, min: 0, max: 4 },
      },
    },
  });
  assert.equal(create.statusCode, 201, create.body);
  const slideId = create.json().id;
  const metadataPath = join(directory, 'slides', slideId, 'slide.json');
  const metadataBeforePackage = JSON.parse(await readFile(metadataPath, 'utf8'));
  await writeFile(
    metadataPath,
    JSON.stringify({ ...metadataBeforePackage, renderer: 'webgl' }),
  );
  const fallback = await app.inject({ method: 'GET', url: `/api/slides/${slideId}/fallback` });
  assert.equal(fallback.statusCode, 200);
  assert.equal(fallback.headers['content-type'], 'image/png');
  assert.deepEqual(fallback.rawPayload.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const saved = await app.inject({
    method: 'POST',
    url: '/api/project/package',
    payload: { path: archive },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  await app.close();

  app = await createServer({ projectPath: archive, logger: false });
  const metadata = await app.inject({
    method: 'GET',
    url: `/api/files?path=${encodeURIComponent(`slides/${slideId}/slide.json`)}`,
  });
  assert.equal(metadata.statusCode, 200, metadata.body);
  assert.deepEqual(JSON.parse(metadata.json().content).parameters.amplitude, {
    type: 'number',
    default: 1,
    min: 0,
    max: 4,
  });
  assert.equal(JSON.parse(metadata.json().content).renderer, 'webgl');
  const reopenedFallback = await app.inject({
    method: 'GET',
    url: `/api/slides/${slideId}/fallback`,
  });
  assert.deepEqual(reopenedFallback.rawPayload, fallback.rawPayload);
});
