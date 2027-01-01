import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse as parseYaml } from 'yaml';
import { createServer } from '../.build/server/app.js';
import { EventHub } from '../.build/server/event-hub.js';
import { savePos } from '../.build/documents/pos.js';
import { projectTrustKey, trustProject } from '../.build/core/project-trust.js';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const openApi = parseYaml(await readFile(path.join(repositoryRoot, 'contract/openapi.yaml'), 'utf8'));
const manifestSchema = JSON.parse(
  await readFile(path.join(repositoryRoot, 'contract/schemas/slideforge.schema.json'), 'utf8'),
);
const slideSchema = JSON.parse(
  await readFile(path.join(repositoryRoot, 'contract/schemas/slide.schema.json'), 'utf8'),
);
const apiSchemas = structuredClone(openApi.components.schemas);

function rewriteReferences(value) {
  if (Array.isArray(value)) return value.map(rewriteReferences);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [
    key,
    key === '$ref' && typeof child === 'string'
      ? child
        .replace('#/components/schemas/', '#/$defs/')
        .replace(
          './schemas/slideforge.schema.json',
          'https://slideforge.local/contract/schemas/slideforge.schema.json',
        )
      : rewriteReferences(child),
  ]));
}

for (const [name, schema] of Object.entries(apiSchemas)) {
  apiSchemas[name] = rewriteReferences(schema);
}

const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
ajv.addSchema(manifestSchema);
ajv.addSchema(slideSchema);
const validators = new WeakMap();

function operationFor(method, url) {
  const actualPath = url.split('?')[0];
  const methodKey = method.toLowerCase();
  const match = Object.keys(openApi.paths).find((template) => {
    if (!openApi.paths[template][methodKey]) return false;
    const segments = template.split('/').map((segment) =>
      segment.startsWith('{') && segment.endsWith('}')
        ? '[^/]+'
        : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    );
    return new RegExp(`^${segments.join('/')}$`).test(actualPath);
  });
  assert.ok(match, `OpenAPI path not found for ${method} ${actualPath}`);
  const operation = openApi.paths[match][methodKey];
  assert.ok(operation, `OpenAPI method not found for ${method} ${actualPath}`);
  return operation;
}

function responseSchemaFor(operation, statusCode) {
  let response = operation.responses[String(statusCode)] ?? operation.responses.default;
  assert.ok(response, `OpenAPI response missing for status ${statusCode}`);
  if (response.$ref) {
    const [, section, name] = response.$ref.match(/^#\/components\/([^/]+)\/([^/]+)$/) ?? [];
    assert.ok(section && name, `Unsupported OpenAPI response reference: ${response.$ref}`);
    response = openApi.components[section][name];
  }
  return response.content?.['application/json']?.schema;
}

function validateResponseSchema(schema, body, method, url, statusCode) {
  if (!schema) return;
  let validate = validators.get(schema);
  if (!validate) {
    validate = ajv.compile({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $defs: apiSchemas,
      allOf: [rewriteReferences(schema)],
    });
    validators.set(schema, validate);
  }
  assert.equal(
    validate(body),
    true,
    `${method} ${url} ${statusCode} violates OpenAPI: ${ajv.errorsText(validate.errors)}`,
  );
}

const noTools = {
  latex: { found: false, state: 'missing', version: null, path: null, error: null },
  python: { found: false, state: 'missing', version: null, path: null, error: null },
  manim: { found: false, state: 'missing', version: null, path: null, error: null },
  ffmpeg: { found: false, state: 'missing', version: null, path: null, error: null },
  typst: { found: false, state: 'missing', version: null, path: null, error: null },
};

async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-api-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function makeApp(t, options = {}) {
  const app = await createServer({
    logger: false,
    detectTools: async () => noTools,
    ...options,
  });
  const originalInject = app.inject.bind(app);
  app.inject = async (requestOptions) => {
    const response = await originalInject(requestOptions);
    if (response.headers['content-type']?.includes('application/json')) {
      const method = requestOptions.method ?? 'GET';
      const url = typeof requestOptions === 'string' ? requestOptions : requestOptions.url;
      const operation = operationFor(method, url);
      validateResponseSchema(
        responseSchemaFor(operation, response.statusCode),
        response.json(),
        method,
        url,
        response.statusCode,
      );
    }
    return response;
  };
  t.after(() => app.close());
  return app;
}

async function createProject(app, directory, engine) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/project/create',
    payload: { path: directory, title: 'API test lecture', ...(engine ? { engine } : {}) },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

test('project text search returns literal locations, excludes binaries and internal files, and caps results', async (t) => {
  const root = await temporaryDirectory(t);
  const directory = path.join(root, 'project');
  const app = await makeApp(t);
  await createProject(app, directory);
  for (const [file, content] of [
    ['notes/alpha.txt', 'Intro\r\n😀 NEEdle.* twice needle.*\r\n'],
    ['notes/beta.txt', 'needle.*\n'.repeat(105)],
    ['notes/large.txt', 'skip-only' + 'x'.repeat(256 * 1024)],
    ['notes/raw.dat', Buffer.from('skip-only\0')],
    ['notes/invalid.txt', Buffer.concat([Buffer.from('skip-only'), Buffer.from([0xff])])],
    ['assets/plain.pdf', '%PDF-1.4\nskip-only'],
    ['slides/001-title/build/detail.txt', 'skip-only'],
    ['.slideforge/checkpoints/copy.txt', 'skip-only'],
    ['node_modules/copied.txt', 'skip-only'],
    ['.git/history.txt', 'skip-only'],
  ]) {
    const filename = path.join(directory, file);
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, content);
  }
  const search = async (options) => {
    const response = await app.inject(`/api/files/search?${new URLSearchParams({ query: 'needle.*', ...options })}`);
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };
  const all = await search({ limit: 100 });
  assert.equal(all.matches.length, 100);
  assert.equal(all.truncated, true);
  assert.deepEqual(all.matches[0], {
    path: 'notes/alpha.txt', line: 2, column: 4, text: '😀 NEEdle.* twice needle.*',
  });
  assert.deepEqual([...new Set(all.matches.map((match) => match.path))], ['notes/alpha.txt', 'notes/beta.txt']);
  assert.equal((await search()).matches.length, 50);
  const exact = await search({ query: 'NEEdle.*', caseSensitive: true, limit: 1 });
  assert.deepEqual(exact, { matches: [all.matches[0]], truncated: false });
  const rejectsRegex = await search({ query: 'Needle.+' });
  assert.deepEqual(rejectsRegex, { matches: [], truncated: false });
  assert.deepEqual(await search({ query: 'skip-only' }), { matches: [], truncated: false });

  await mkdir(path.join(directory, 'budget'));
  for (let index = 0; index < 9; index += 1) {
    const text = index === 8 ? 'needle.*' : '';
    await writeFile(path.join(directory, 'budget', `${index}.txt`), text.padEnd(256 * 1024, ' '));
  }
  assert.deepEqual(await search({ directory: 'budget' }), { matches: [], truncated: true });
});

test('project text search rejects invalid bounds and unsafe directories', async (t) => {
  const root = await temporaryDirectory(t);
  const directory = path.join(root, 'project');
  const app = await makeApp(t);
  await createProject(app, directory);
  const outside = path.join(root, 'outside');
  await mkdir(outside);
  await symlink(outside, path.join(directory, 'link'), 'junction');
  for (const scope of ['../outside', 'slides/../assets', outside, '.slideforge', 'slides/build', 'link']) {
    const response = await app.inject(`/api/files/search?query=x&directory=${encodeURIComponent(scope)}`);
    assert.equal(response.statusCode, 400, response.body);
    assert.equal(response.json().error.code, 'INVALID_PATH');
  }
  for (const query of ['', 'query=', 'query=x&limit=101', 'query=x&limit=0', 'query=x&caseSensitive=yes']) {
    const response = await app.inject(`/api/files/search?${query}`);
    assert.equal(response.statusCode, 400, response.body);
    assert.equal(response.json().error.code, 'INVALID_REQUEST');
  }
});

test('asset uploads enforce byte signatures, portable paths and a separate body limit', async (t) => {
  const root = await temporaryDirectory(t);
  const directory = path.join(root, 'project');
  const app = await makeApp(t);
  await createProject(app, directory);
  const upload = (filename, payload) => app.inject({
    method: 'POST',
    url: `/api/assets?filename=${encodeURIComponent(filename)}`,
    headers: { 'content-type': 'application/octet-stream' },
    payload,
  });
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  for (const [filename, bytes] of [
    ['wrong.png', Buffer.from('not a PNG')],
    ['wrong.jpeg', png],
    ['vector.svg', Buffer.from('<svg/>')],
  ]) {
    const response = await upload(filename, bytes);
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, 'ASSET_INVALID');
  }
  for (const filename of ['../escape.png', '..\\escape.png', '/escape.png', 'C:escape.png']) {
    const response = await upload(filename, png);
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, 'INVALID_PATH');
  }

  const limit = 8 * 1024 * 1024;
  const oversized = await upload('large.png', Buffer.alloc(limit + 1));
  assert.equal(oversized.statusCode, 413);
  const maximum = Buffer.alloc(limit);
  png.copy(maximum);
  assert.equal((await upload('maximum.png', maximum)).statusCode, 201);
  const textWrite = await app.inject({
    method: 'PUT', url: '/api/files',
    payload: { path: 'too-long.txt', content: 'x'.repeat(2 * 1024 * 1024) },
  });
  assert.equal(textWrite.statusCode, 413);

  for (const [filename, bytes] of [
    ['Photo.JPEG', Buffer.from('ffd8ff', 'hex')],
    ['Chart.pdf', Buffer.from('%PDF-')],
  ]) {
    const response = await upload(filename, bytes);
    assert.equal(response.statusCode, 201, response.body);
    assert.deepEqual(await readFile(path.join(directory, response.json().path)), bytes);
  }

  const first = Buffer.concat([png, Buffer.from('first')]);
  const second = Buffer.concat([png, Buffer.from('second')]);
  const results = await Promise.all([upload('Café (1).PNG', first), upload('cafe-1.png', second)]);
  const winner = results.findIndex((response) => response.statusCode === 201);
  assert.notEqual(winner, -1);
  assert.deepEqual(results[winner].json(), { path: 'assets/cafe-1.png' });
  const loser = results[1 - winner];
  assert.equal(loser.statusCode, 409);
  assert.equal(loser.json().error.code, 'ASSET_EXISTS');
  assert.deepEqual(await readFile(path.join(directory, 'assets/cafe-1.png')), [first, second][winner]);
  const read = await app.inject('/api/files?path=assets%2Fcafe-1.png');
  assert.equal(read.json().error.code, 'BINARY_FILE');
  const overwrite = await app.inject({
    method: 'PUT', url: '/api/files',
    payload: { path: 'assets/cafe-1.png', content: 'replacement' },
  });
  assert.equal(overwrite.json().error.code, 'BINARY_FILE');
  assert.deepEqual(await readFile(path.join(directory, 'assets/cafe-1.png')), [first, second][winner]);
});

test('asset uploads reject an assets symlink outside the project', async (t) => {
  const root = await temporaryDirectory(t);
  const directory = path.join(root, 'project');
  const app = await makeApp(t);
  await createProject(app, directory);
  const external = path.join(root, 'external');
  await mkdir(external);
  await symlink(external, path.join(directory, 'assets'), 'junction');
  const response = await app.inject({
    method: 'POST', url: '/api/assets?filename=escape.png',
    headers: { 'content-type': 'application/octet-stream' },
    payload: Buffer.from('89504e470d0a1a0a', 'hex'),
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error.code, 'INVALID_PATH');
  await assert.rejects(readFile(path.join(external, 'escape.png')), { code: 'ENOENT' });
});

test('imports an MP4 with a poster as a ready video slide and streams ranges', async (t) => {
  const directory = path.join(await temporaryDirectory(t), 'project');
  const app = await makeApp(t);
  await createProject(app, directory);
  const upload = (filename, mimeType, payload) => app.inject({
    method: 'POST',
    url: `/api/assets?filename=${encodeURIComponent(filename)}`,
    headers: {
      'content-type': 'application/octet-stream',
      'x-asset-mime-type': mimeType,
    },
    payload,
  });
  const badWebm = await upload('clip.webm', 'video/mp4', Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  assert.equal(badWebm.statusCode, 400);
  assert.equal(badWebm.json().error.code, 'ASSET_INVALID');

  const mediaBytes = Buffer.concat([Buffer.from('00000018667479706d703432', 'hex'), Buffer.alloc(24, 7)]);
  const media = await upload('Field Clip.mp4', 'video/mp4', mediaBytes);
  assert.equal(media.statusCode, 201, media.body);
  assert.equal(media.json().path, 'assets/field-clip.mp4');
  const posterBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2S8AAAAASUVORK5CYII=',
    'base64',
  );
  const poster = await upload('Field Clip Poster.png', 'image/png', posterBytes);
  assert.equal(poster.statusCode, 201, poster.body);

  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: {
      type: 'video',
      title: 'Field clip',
      mediaPath: media.json().path,
      posterPath: poster.json().path,
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().videoSource, 'imported');
  const id = created.json().id;
  const project = (await app.inject('/api/project')).json();
  assert.equal(project.slides[0].status, 'ready');
  assert.equal(project.slides[0].videoSource, 'imported');

  const video = await app.inject({
    method: 'GET',
    url: `/api/slides/${id}/media`,
    headers: { range: 'bytes=4-11' },
  });
  assert.equal(video.statusCode, 206);
  assert.equal(video.headers['content-type'], 'video/mp4');
  assert.equal(video.headers['content-range'], `bytes 4-11/${mediaBytes.length}`);
  assert.deepEqual(video.rawPayload, mediaBytes.subarray(4, 12));
  const reversed = await app.inject({
    method: 'GET',
    url: `/api/slides/${id}/media`,
    headers: { range: 'bytes=11-4' },
  });
  assert.equal(reversed.statusCode, 416);
  assert.equal(reversed.headers['content-range'], `bytes */${mediaBytes.length}`);
  const image = await app.inject(`/api/slides/${id}/poster`);
  assert.equal(image.statusCode, 200);
  assert.deepEqual(image.rawPayload, posterBytes);

  const metadata = JSON.parse(await readFile(
    path.join(directory, 'slides', id, 'slide.json'),
    'utf8',
  ));
  assert.equal(metadata.media, 'assets/field-clip.mp4');
  assert.equal(metadata.poster, 'assets/field-clip-poster.png');
  assert.equal(metadata.scene, undefined);
  const badPatch = await app.inject({
    method: 'PATCH',
    url: `/api/slides/${id}`,
    payload: { sceneClass: 'Scene' },
  });
  assert.equal(badPatch.statusCode, 400);
  assert.equal(badPatch.json().error.code, 'INVALID_SLIDE');
  assert.equal((await app.inject({
    method: 'POST',
    url: '/api/builds',
    payload: { scope: 'slide', slideId: id, force: false },
  })).statusCode, 400);

  const exported = path.join(path.dirname(directory), 'imported-video.pos');
  const packaged = await app.inject({
    method: 'POST',
    url: '/api/project/package',
    payload: { path: exported },
  });
  assert.equal(packaged.statusCode, 200, packaged.body);
  const reopened = await app.inject({
    method: 'POST',
    url: '/api/project/open',
    payload: { path: exported },
  });
  assert.equal(reopened.statusCode, 200, reopened.body);
  assert.equal(reopened.json().slides[0].videoSource, 'imported');
  assert.equal(reopened.json().slides[0].status, 'ready');
  assert.equal((await app.inject(`/api/slides/${id}/media`)).statusCode, 200);
  assert.equal((await app.inject(`/api/slides/${id}/poster`)).statusCode, 200);

  const exportJob = await app.inject({
    method: 'POST',
    url: '/api/export/pdf',
    payload: { depthFilter: 'full', videoSlides: 'placeholder' },
  });
  assert.equal(exportJob.statusCode, 202, exportJob.body);
  const finished = await waitForJob(app, exportJob.json().id);
  assert.equal(finished.status, 'succeeded');
  const pdf = await app.inject('/api/export/latest.pdf');
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.ok(pdf.rawPayload.length > 500);
});

test('organises, moves, reorders and persists deck sections without deleting slides', async (t) => {
  const root = await temporaryDirectory(t);
  const directory = path.join(root, 'typst-sections');
  const app = await makeApp(t);
  await createProject(app, directory, 'typst');
  const createSlide = async (type, title) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/slides',
      payload: { type, title },
    });
    assert.equal(response.statusCode, 201, response.body);
    return response.json().id;
  };
  const first = await createSlide('text', 'Opening');
  const animation = await createSlide('video', 'Animation');
  const final = await createSlide('text', 'Conclusion');
  const legacyMembership = await app.inject({
    method: 'PUT',
    url: '/api/slides/order',
    payload: { ids: [animation, first, final], sections: [] },
  });
  assert.equal(legacyMembership.statusCode, 200, legacyMembership.body);
  assert.deepEqual(legacyMembership.json().slides.map((slide) => slide.id), [
    animation,
    first,
    final,
  ]);
  const createSection = async (title) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/sections',
      payload: { title },
    });
    assert.equal(response.statusCode, 201, response.body);
    return response.json();
  };
  const opening = await createSection('Opening');
  const results = await createSection('Results');
  assert.match(opening.id, /^section-\d{3,}$/);

  const rename = await app.inject({
    method: 'PATCH',
    url: `/api/sections/${opening.id}`,
    payload: { title: ' Foundations ', collapsed: true },
  });
  assert.equal(rename.json().title, 'Foundations');
  assert.equal(rename.json().collapsed, true);

  const organised = await app.inject({
    method: 'PUT',
    url: '/api/slides/order',
    payload: {
      ids: [first, animation, final],
      sections: [
        { id: opening.id, slides: [first, animation] },
        { id: results.id, slides: [final] },
      ],
    },
  });
  assert.equal(organised.statusCode, 200, organised.body);
  let project = (await app.inject('/api/project')).json();
  assert.deepEqual(project.manifest.slides, [first, animation, final]);
  assert.deepEqual(project.manifest.sections.map((section) => section.slides), [
    [first, animation],
    [final],
  ]);

  const inserted = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'text', title: 'Details', afterId: animation },
  });
  assert.equal(inserted.statusCode, 201, inserted.body);
  project = (await app.inject('/api/project')).json();
  assert.deepEqual(project.manifest.sections[0].slides, [
    first,
    animation,
    inserted.json().id,
  ]);

  const reorderedSections = await app.inject({
    method: 'PUT',
    url: '/api/sections/order',
    payload: { ids: [results.id, opening.id] },
  });
  assert.equal(reorderedSections.statusCode, 200);
  project = (await app.inject('/api/project')).json();
  assert.deepEqual(project.manifest.slides, [
    final,
    first,
    animation,
    inserted.json().id,
  ]);

  const deleteFull = await app.inject({
    method: 'DELETE',
    url: `/api/sections/${results.id}`,
  });
  assert.equal(deleteFull.statusCode, 409);
  assert.equal(deleteFull.json().error.code, 'SECTION_NOT_EMPTY');

  const moved = await app.inject({
    method: 'PUT',
    url: '/api/slides/order',
    payload: {
      ids: [final, first, animation, inserted.json().id],
      sections: [
        { id: results.id, slides: [] },
        { id: opening.id, slides: [final, first, animation, inserted.json().id] },
      ],
    },
  });
  assert.equal(moved.statusCode, 200, moved.body);
  assert.equal(
    (await app.inject({ method: 'DELETE', url: `/api/sections/${results.id}` })).statusCode,
    204,
  );

  const packaged = path.join(root, 'sections.pos');
  assert.equal((await app.inject({
    method: 'POST',
    url: '/api/project/package',
    payload: { path: packaged },
  })).statusCode, 200);
  const reopened = await app.inject({
    method: 'POST',
    url: '/api/project/open',
    payload: { path: packaged },
  });
  assert.equal(reopened.statusCode, 200, reopened.body);
  assert.equal(reopened.json().manifest.sections.length, 1);
  assert.equal(reopened.json().manifest.sections[0].title, 'Foundations');
  assert.deepEqual(reopened.json().manifest.sections[0].slides, [
    final,
    first,
    animation,
    inserted.json().id,
  ]);
});

test('persists global and per-video presentation playback settings', async (t) => {
  const directory = path.join(await temporaryDirectory(t), 'playback-project');
  const app = await makeApp(t);
  await createProject(app, directory);
  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'video', title: 'Playback' },
  });
  const slideId = created.json().id;
  const built = await app.inject({
    method: 'POST',
    url: '/api/builds',
    payload: { scope: 'slide', slideId, force: false },
  });
  assert.equal(built.statusCode, 202, built.body);
  assert.equal((await waitForJob(app, built.json().id)).status, 'succeeded');
  const settings = await app.inject({
    method: 'PATCH',
    url: '/api/project/settings',
    payload: { videoAutoplay: true },
  });
  assert.equal(settings.statusCode, 200, settings.body);
  assert.equal(settings.json().manifest.settings.videoAutoplay, true);
  const numbers = { enabled: true, position: 'center', start: 3, skipTitle: true };
  assert.equal(settings.json().manifest.settings.slideNumbers, undefined);
  const numbered = await app.inject({
    method: 'PATCH',
    url: '/api/project/settings',
    payload: { slideNumbers: numbers },
  });
  assert.equal(numbered.statusCode, 200, numbered.body);
  assert.deepEqual(numbered.json().manifest.settings.slideNumbers, numbers);
  assert.equal(numbered.json().manifest.settings.videoAutoplay, true);
  for (const slideNumbers of [{ enabled: true }, { ...numbers, position: 'top' }, { ...numbers, start: -1 }]) {
    const invalid = await app.inject({
      method: 'PATCH',
      url: '/api/project/settings',
      payload: { slideNumbers },
    });
    assert.equal(invalid.statusCode, 400, invalid.body);
  }

  const patched = await app.inject({
    method: 'PATCH',
    url: `/api/slides/${slideId}`,
    payload: { autoplay: false, volume: 0.42 },
  });
  assert.equal(patched.statusCode, 200, patched.body);
  const metadata = JSON.parse(await readFile(
    path.join(directory, 'slides', slideId, 'slide.json'),
    'utf8',
  ));
  assert.equal(metadata.autoplay, false);
  assert.equal(metadata.volume, 0.42);
  assert.equal(
    (await app.inject('/api/project')).json().slides[0].status,
    'ready',
  );
  for (const payload of [{ volume: -0.1 }, { volume: 1.1 }, { autoplay: 'yes' }]) {
    const invalid = await app.inject({
      method: 'PATCH',
      url: `/api/slides/${slideId}`,
      payload,
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error.code, 'INVALID_SLIDE');
  }

  const archive = path.join(path.dirname(directory), 'playback.pos');
  assert.equal((await app.inject({
    method: 'POST',
    url: '/api/project/package',
    payload: { path: archive },
  })).statusCode, 200);
  const reopened = await app.inject({
    method: 'POST',
    url: '/api/project/open',
    payload: { path: archive },
  });
  assert.equal(reopened.statusCode, 200, reopened.body);
  assert.equal(reopened.json().manifest.settings.videoAutoplay, true);
  assert.deepEqual(reopened.json().manifest.settings.slideNumbers, numbers);
  const reopenedMetadata = await app.inject(
    `/api/files?path=${encodeURIComponent(`slides/${slideId}/slide.json`)}`,
  );
  assert.equal(reopenedMetadata.statusCode, 200, reopenedMetadata.body);
  const restoredPlayback = JSON.parse(reopenedMetadata.json().content);
  assert.equal(restoredPlayback.autoplay, false);
  assert.equal(restoredPlayback.volume, 0.42);
});

async function waitForJob(app, id) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const response = await app.inject({ method: 'GET', url: `/api/jobs/${id}` });
    assert.equal(response.statusCode, 200, response.body);
    const job = response.json();
    if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
    await setTimeout(10);
  }
  assert.fail(`Job ${id} did not finish in time.`);
}

test('rejects foreign Host headers and cross-origin writes', async (t) => {
  const app = await createServer({ logger: false, detectTools: async () => noTools });
  t.after(() => app.close());
  const status = async (method, headers) => {
    const response = await app.inject({ method, url: '/api/project', headers });
    if (response.statusCode === 403) assert.equal(response.json().error.code, 'FORBIDDEN_ORIGIN');
    return response.statusCode;
  };

  for (const host of ['localhost', 'LOCALHOST:5173', '127.0.0.1:4317', '[::1]:4317']) {
    assert.notEqual(await status('GET', { host }), 403, host);
  }
  for (const host of ['evil.example', 'localhost.evil.example', '127.0.0.1.nip.io:4317', 'evil@localhost']) {
    assert.equal(await status('GET', { host }), 403, host);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const origin of ['https://evil.example', 'null', 'http://localhost.evil.example']) {
      assert.equal(await status(method, { origin }), 403, `${method} ${origin}`);
    }
    for (const origin of [undefined, 'http://localhost:5173', 'http://127.0.0.1:5174', 'http://[::1]:5173']) {
      assert.notEqual(await status(method, origin ? { origin } : {}), 403, `${method} ${origin}`);
    }
  }
});

test('real builds require approval for each project, and a saved approved package stays approved', async (t) => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'kernova-trust-'));
  const previousTrustFile = process.env.KERNOVA_TRUST_FILE;
  process.env.KERNOVA_TRUST_FILE = path.join(temporary, 'trusted.json');
  const app = await createServer({ logger: false, builderMode: 'real', detectTools: async () => noTools });
  t.after(async () => {
    await app.close();
    if (previousTrustFile === undefined) delete process.env.KERNOVA_TRUST_FILE;
    else process.env.KERNOVA_TRUST_FILE = previousTrustFile;
    await rm(temporary, { recursive: true, force: true });
  });
  const archive = path.join(temporary, 'received.pos');
  await savePos(path.join(repositoryRoot, 'fixtures/demo-lecture'), archive);
  const post = (url, payload) => app.inject({ method: 'POST', url, payload });
  const build = () => post('/api/builds', { scope: 'all' });

  assert.equal((await post('/api/project/open', { path: archive })).statusCode, 200);
  const refused = await build();
  assert.equal(refused.statusCode, 403);
  assert.equal(refused.json().error.code, 'PROJECT_UNTRUSTED');

  await trustProject(await projectTrustKey(archive));
  assert.equal((await build()).statusCode, 202);
  assert.equal((await post('/api/project/package', {})).statusCode, 200);
  assert.equal((await build()).statusCode, 202);

  const created = path.join(temporary, 'mine');
  assert.equal((await post('/api/project/create', { path: created, title: 'Mine' })).statusCode, 201);
  assert.equal((await build()).statusCode, 202);

  const exported = path.join(temporary, 'mine.pos');
  assert.equal((await post('/api/project/package', { path: exported })).statusCode, 200);
  assert.equal((await build()).statusCode, 202);
});

test('health reports toolchain and selects mock mode when tools are missing', async (t) => {
  const app = await makeApp(t);
  const response = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    builderMode: 'mock',
    builderModeReason: 'Auto mode uses mock; set SLIDEFORGE_BUILDER=real to execute trusted local project sources.',
    tools: noTools,
  });
});

test('auto builder mode stays mock even when every tool is detected', async (t) => {
  const allTools = Object.fromEntries(
    Object.keys(noTools).map((name) => [name, {
      found: true,
      state: 'ready',
      version: 'test',
      path: name,
      error: null,
    }]),
  );
  const app = await makeApp(t, { detectTools: async () => allTools });
  const response = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(response.json().builderMode, 'mock');
  assert.match(response.json().builderModeReason, /set SLIDEFORGE_BUILDER=real/);
});

test('project, file, and slide routes preserve the contract shapes and reject traversal', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  const unopened = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(unopened.statusCode, 409);
  assert.equal(unopened.json().error.code, 'PROJECT_NOT_OPEN');

  const initial = await createProject(app, path.join(directory, 'lecture'));
  assert.deepEqual(initial.manifest.slides, []);

  const malformedJson = await app.inject({
    method: 'PUT',
    url: '/api/files',
    headers: { 'content-type': 'application/json' },
    payload: '{',
  });

  await t.test('REST file routes reject symlink targets inside a project', async (t) => {
    const app = await makeApp(t);
    const directory = await temporaryDirectory(t);
    const projectPath = path.join(directory, 'lecture');
    await createProject(app, projectPath);
    const created = await app.inject({
      method: 'POST',
      url: '/api/slides',
      payload: { type: 'text', title: 'Symlink test' },
    });
    const slideId = created.json().id;
    const outside = path.join(directory, 'outside.txt');
    await writeFile(outside, 'private');
    try {
      await symlink(outside, path.join(projectPath, 'slides', slideId, 'private.txt'));
    } catch (error) {
      if (error?.code === 'EPERM' || error?.code === 'EACCES' || error?.code === 'ENOSYS' || error?.code === 'EINVAL') {
        t.skip(`The OS did not permit creating the symlink fixture (${error.code}).`);
        return;
      }
      throw error;
    }

    const read = await app.inject({
      method: 'GET',
      url: `/api/files?path=${encodeURIComponent(`slides/${slideId}/private.txt`)}`,
    });
    assert.equal(read.statusCode, 400);
    assert.equal(read.json().error.code, 'INVALID_PATH');
    const write = await app.inject({
      method: 'PUT',
      url: '/api/files',
      payload: { path: `slides/${slideId}/private.txt`, content: 'overwrite' },
    });
    assert.equal(write.statusCode, 400);
    assert.equal(write.json().error.code, 'INVALID_PATH');
    assert.equal(await readFile(outside, 'utf8'), 'private');
  });
  assert.equal(malformedJson.statusCode, 400);

  const invalidManifest = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: { path: 'slideforge.json', content: '{"version": 1}' },
  });
  assert.equal(invalidManifest.statusCode, 400);
  const stillOpen = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(stillOpen.json().manifest.title, 'API test lecture');

  const reopened = await app.inject({
    method: 'POST',
    url: '/api/project/open',
    payload: { path: path.join(directory, 'lecture') },
  });
  assert.equal(reopened.statusCode, 200);

  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'text', title: 'Changing flux' },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().id, '001-changing-flux');
  const blank = await app.inject('/api/files?path=slides/001-changing-flux/slide.tex');
  assert.equal(blank.json().content, '');
  for (const payload of [
    { type: 'text', title: 'Invalid', layout: 'unknown' },
    { type: 'video', title: 'Invalid', layout: 'figure' },
  ]) {
    const invalidLayout = await app.inject({ method: 'POST', url: '/api/slides', payload });
    assert.equal(invalidLayout.statusCode, 400);
    assert.equal(invalidLayout.json().error.code, 'INVALID_SLIDE');
  }

  const invalidSlide = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: {
      path: 'slides/001-changing-flux/slide.json',
      content: '{"id":"001-changing-flux"}',
    },
  });
  assert.equal(invalidSlide.statusCode, 400);

  const write = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: { path: 'slides/001-changing-flux/slide.tex', content: '\\begin{frame}Flux\\end{frame}' },
  });
  const sourcePath = 'slides/001-changing-flux/slide.tex';
  const sourceContent = '\\begin{frame}Flux\\end{frame}';
  assert.deepEqual(write.json(), {
    path: sourcePath,
    written: true,
    expectedHash: createHash('sha256').update(sourceContent, 'utf8').digest('hex'),
  });
  const read = await app.inject({
    method: 'GET',
    url: `/api/files?path=${encodeURIComponent(sourcePath)}`,
  });
  assert.equal(read.json().content, sourceContent);
  assert.equal(
    read.json().expectedHash,
    createHash('sha256').update(sourceContent, 'utf8').digest('hex'),
  );
  const staleWrite = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: { path: sourcePath, content: 'stale content', expectedHash: '0'.repeat(64) },
  });
  assert.equal(staleWrite.statusCode, 409);
  assert.equal(staleWrite.json().error.code, 'CONFLICT');
  const unexpectedCreate = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: { path: sourcePath, content: 'must not overwrite', expectedHash: null },
  });
  assert.equal(unexpectedCreate.statusCode, 409);
  assert.equal(unexpectedCreate.json().error.code, 'CONFLICT');
  const expectedCreate = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: { path: 'notes.md', content: 'new file', expectedHash: null },
  });
  assert.equal(expectedCreate.statusCode, 200, expectedCreate.body);
  assert.equal(
    expectedCreate.json().expectedHash,
    createHash('sha256').update('new file', 'utf8').digest('hex'),
  );
  const unchanged = await app.inject({
    method: 'GET',
    url: `/api/files?path=${encodeURIComponent(sourcePath)}`,
  });
  assert.equal(unchanged.json().content, sourceContent);

  const traversal = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: { path: '../outside.txt', content: 'must not escape' },
  });
  assert.equal(traversal.statusCode, 400);
  assert.equal(traversal.json().error.code, 'INVALID_PATH');

  for (const internal of ['.git', '.slideforge']) {
    await mkdir(path.join(directory, internal), { recursive: true });
    await writeFile(path.join(directory, internal, 'config'), 'internal');
  }
  const tree = await app.inject({ method: 'GET', url: '/api/files/tree' });
  assert.equal(tree.statusCode, 200);
  assert.equal(tree.json().tree.type, 'directory');
  assert.ok(tree.json().tree.children.some((node) => node.name === 'slides'));
  assert.deepEqual(
    tree.json().tree.children.filter((node) => ['.git', '.slideforge'].includes(node.name)),
    [],
  );

  const patch = await app.inject({
    method: 'PATCH',
    url: '/api/slides/001-changing-flux',
    payload: { depth: 'deep-dive', notes: 'Show the sign convention.' },
  });
  assert.equal(patch.statusCode, 200);
  assert.equal(patch.json().depth, 'deep-dive');

  const second = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'text', title: 'Summary', afterId: '001-changing-flux', layout: 'two-column' },
  });
  assert.equal(second.json().id, '002-summary');
  const layout = await app.inject('/api/files?path=slides/002-summary/slide.tex');
  assert.match(layout.json().content, /\\begin\{columns\}/);

  const order = await app.inject({
    method: 'PUT',
    url: '/api/slides/order',
    payload: { ids: ['002-summary', '001-changing-flux'] },
  });
  assert.deepEqual(order.json().slides.map((slide) => slide.id), [
    '002-summary',
    '001-changing-flux',
  ]);
  const project = await app.inject({ method: 'GET', url: '/api/project' });
  assert.deepEqual(project.json().manifest.slides, ['002-summary', '001-changing-flux']);

  const diagnostics = await app.inject({
    method: 'GET',
    url: '/api/diagnostics?slideId=001-changing-flux',
  });
  assert.equal(diagnostics.json().diagnostics[0].source, 'toolchain');
  assert.equal(diagnostics.json().diagnostics[0].severity, 'info');

  const duplicate = await app.inject({
    method: 'POST',
    url: '/api/slides/001-changing-flux/duplicate',
  });
  assert.equal(duplicate.statusCode, 201);
  assert.equal(duplicate.json().id, '003-changing-flux-copy');

  const removed = await app.inject({
    method: 'DELETE',
    url: '/api/slides/002-summary',
  });
  assert.equal(removed.statusCode, 204);
  const manifest = JSON.parse(await readFile(path.join(directory, 'lecture', 'slideforge.json'), 'utf8'));
  assert.deepEqual(manifest.slides, ['001-changing-flux', '003-changing-flux-copy']);

  const restored = await app.inject({ method: 'POST', url: '/api/slides/002-summary/restore' });
  assert.equal(restored.statusCode, 201, restored.body);
  const after = JSON.parse(await readFile(path.join(directory, 'lecture', 'slideforge.json'), 'utf8'));
  assert.equal(after.slides.length, 3);
  assert.ok(after.slides.includes('002-summary'));
  assert.equal(
    (await app.inject({ method: 'POST', url: '/api/slides/002-summary/restore' })).statusCode,
    404,
  );
});

test('build, job, and diagnostic routes return their contract shapes', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  await createProject(app, path.join(directory, 'lecture'));
  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'text', title: 'A mock build' },
  });
  assert.equal(created.statusCode, 201);

  const accepted = await app.inject({
    method: 'POST',
    url: '/api/builds',
    payload: { scope: 'slide', slideId: created.json().id },
  });
  assert.equal(accepted.statusCode, 202);
  assert.equal(accepted.json().kind, 'build-slide');
  assert.equal((await waitForJob(app, accepted.json().id)).status, 'succeeded');

  const project = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(project.json().slides[0].status, 'ready');
  assert.equal(project.json().slides[0].pageCount, 1);
  const metadata = await app.inject({
    method: 'GET',
    url: `/artifacts/${created.json().id}/build/meta.json`,
  });
  assert.equal(metadata.statusCode, 200);
  assert.equal(metadata.json().builderMode, 'mock');
  const jobs = await app.inject({ method: 'GET', url: '/api/jobs' });
  assert.equal(jobs.json().jobs[0].status, 'succeeded');
  const diagnostics = await app.inject({
    method: 'GET',
    url: `/api/diagnostics?slideId=${created.json().id}`,
  });
  assert.equal(diagnostics.json().diagnostics[0].source, 'toolchain');
});

test('project open does not replace the active project when validation fails', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  const projectPath = path.join(directory, 'lecture');
  await createProject(app, projectPath);

  const failedOpen = await app.inject({
    method: 'POST',
    url: '/api/project/open',
    payload: { path: path.join(directory, 'missing-project') },
  });
  assert.equal(failedOpen.statusCode, 404);
  const current = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(current.json().manifest.title, 'API test lecture');
});

test('export endpoints validate options and report a missing export', async (t) => {
  const app = await makeApp(t);
  await createProject(app, await temporaryDirectory(t));
  const missing = await app.inject({ method: 'GET', url: '/api/export/latest.pdf' });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error.code, 'EXPORT_NOT_FOUND');
  const invalid = await app.inject({
    method: 'POST',
    url: '/api/export/pdf',
    payload: { depthFilter: 'everything', videoSlides: 'skip' },
  });
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.json().error.code, 'INVALID_REQUEST');
});

test('PDF export reuses a final-quality video render instead of downgrading it', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  await createProject(app, directory);
  const slideId = (await app.inject({ method: 'POST', url: '/api/slides', payload: { type: 'video', title: 'Coil' } })).json().id;
  const render = async (quality) => {
    const job = await app.inject({ method: 'POST', url: `/api/videos/${slideId}/render`, payload: { quality } });
    assert.equal(job.statusCode, 202, job.body);
    assert.equal((await waitForJob(app, job.json().id)).status, 'succeeded');
  };
  await render('low');
  const verified = await app.inject({ method: 'POST', url: `/api/videos/${slideId}/verify`, payload: { verified: true } });
  assert.equal(verified.statusCode, 200, verified.body);
  await render('high');
  const exported = await app.inject({ method: 'POST', url: '/api/export/pdf', payload: { depthFilter: 'full', videoSlides: 'placeholder' } });
  assert.equal((await waitForJob(app, exported.json().id)).status, 'succeeded');
  const meta = JSON.parse(await readFile(path.join(directory, 'slides', slideId, 'build/meta.json'), 'utf8'));
  assert.equal(meta.quality, 'high');
});

test('video verification gates high rendering and source writes reset verification', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  await createProject(app, directory);
  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'video', title: 'Coil demo' },
  });
  assert.equal(created.statusCode, 201);
  const slideId = created.json().id;

  const before = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/verify`,
    payload: { verified: true },
  });
  assert.equal(before.statusCode, 409);
  assert.equal(before.json().error.code, 'NOT_RENDERED');

  const highBefore = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/render`,
    payload: { quality: 'high' },
  });
  assert.equal(highBefore.statusCode, 409);
  assert.equal(highBefore.json().error.code, 'not_verified');

  const low = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/render`,
    payload: { quality: 'low' },
  });
  assert.equal(low.statusCode, 202);
  assert.equal((await waitForJob(app, low.json().id)).status, 'succeeded');

  const staleSource = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: {
      path: `slides/${slideId}/scene.py`,
      content: 'class ChangedBeforeVerify: pass\n',
    },
  });
  assert.equal(staleSource.statusCode, 200);
  const staleVerify = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/verify`,
    payload: { verified: true },
  });
  assert.equal(staleVerify.statusCode, 409);
  assert.equal(staleVerify.json().error.code, 'stale_render');

  const freshLow = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/render`,
    payload: { quality: 'low' },
  });
  assert.equal((await waitForJob(app, freshLow.json().id)).status, 'succeeded');
  const verified = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/verify`,
    payload: { verified: true },
  });
  assert.equal(verified.statusCode, 200);
  assert.equal(verified.json().verified, true);

  const high = await app.inject({
    method: 'POST',
    url: `/api/videos/${slideId}/render`,
    payload: { quality: 'high' },
  });
  assert.equal(high.statusCode, 202);
  const highJob = await waitForJob(app, high.json().id);
  assert.equal(highJob.status, 'succeeded');

  const source = await app.inject({
    method: 'PUT',
    url: '/api/files',
    payload: {
      path: `slides/${slideId}/scene.py`,
      content: 'class ChangedScene: pass\n',
    },
  });
  assert.equal(source.statusCode, 200, source.body);
  const project = await app.inject({ method: 'GET', url: '/api/project' });
  assert.equal(
    project.json().slides.find((slide) => slide.id === slideId).verified,
    false,
  );
});

test('artifact route serves safe byte ranges and rejects unsatisfiable ranges', async (t) => {
  const app = await makeApp(t);
  const directory = await temporaryDirectory(t);
  await createProject(app, directory);
  const created = await app.inject({
    method: 'POST',
    url: '/api/slides',
    payload: { type: 'video', title: 'Coil demo' },
  });
  assert.equal(created.json().id, '001-coil-demo');
  const artifactDirectory = path.join(directory, 'slides', '001-coil-demo', 'build');
  await mkdir(artifactDirectory, { recursive: true });
  const video = Buffer.from([0, 1, 2, 3, 4, 5]);
  await writeFile(path.join(artifactDirectory, 'scene.low.mp4'), video);

  const full = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
  });
  assert.equal(full.statusCode, 200);
  assert.equal(full.headers['cache-control'], 'private, no-cache');
  assert.match(full.headers.etag, /^"[a-f0-9]{64}"$/);
  assert.deepEqual(full.rawPayload, video);

  const cached = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { 'if-none-match': full.headers.etag },
  });
  assert.equal(cached.statusCode, 304);
  assert.equal(cached.rawPayload.length, 0);

  const partial = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { range: 'bytes=2-4' },
  });
  assert.equal(partial.statusCode, 206);
  assert.equal(partial.headers['content-range'], 'bytes 2-4/6');
  assert.equal(partial.headers['accept-ranges'], 'bytes');
  assert.equal(partial.headers.etag, full.headers.etag);
  assert.deepEqual(partial.rawPayload, video.subarray(2, 5));

  const suffix = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { range: 'bytes=-2' },
  });
  assert.equal(suffix.statusCode, 206);
  assert.deepEqual(suffix.rawPayload, video.subarray(4));

  const invalid = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { range: 'bytes=9-' },
  });
  assert.equal(invalid.statusCode, 416);
  assert.equal(invalid.headers['content-range'], 'bytes */6');

  await writeFile(path.join(artifactDirectory, 'scene.low.mp4'), Buffer.concat([video, Buffer.from([6])]));
  const changed = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { 'if-none-match': full.headers.etag },
  });
  assert.equal(changed.statusCode, 200);
  assert.notEqual(changed.headers.etag, full.headers.etag);

  await writeFile(path.join(artifactDirectory, 'meta.json'), JSON.stringify({ inputHash: 'first' }));
  const generatedArtifact = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
  });
  assert.equal(generatedArtifact.statusCode, 200);
  const cachedGeneratedArtifact = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { 'if-none-match': generatedArtifact.headers.etag },
  });
  assert.equal(cachedGeneratedArtifact.statusCode, 304);

  await writeFile(path.join(artifactDirectory, 'meta.json'), JSON.stringify({ inputHash: 'second' }));
  const rebuiltArtifact = await app.inject({
    method: 'GET',
    url: '/artifacts/001-coil-demo/build/scene.low.mp4',
    headers: { 'if-none-match': generatedArtifact.headers.etag },
  });
  assert.equal(rebuiltArtifact.statusCode, 200);
  assert.notEqual(rebuiltArtifact.headers.etag, generatedArtifact.headers.etag);
});

test('event stream emits named JSON events and releases listeners on disconnect', async (t) => {
  const events = new EventHub();
  const app = await makeApp(t, { events });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const controller = new AbortController();
  t.after(async () => {
    controller.abort();
  });
  const response = await fetch(`${address}/api/events`, { signal: controller.signal });
  assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const connected = await reader.read();
  assert.match(decoder.decode(connected.value), /: connected/);

  events.emit('file.changed', { path: 'slides/001-title/slide.tex', origin: 'external' });
  const message = await reader.read();
  assert.match(decoder.decode(message.value), /event: file\.changed/);
  assert.match(decoder.decode(message.value), /"origin":"external"/);

  controller.abort();
  await reader.cancel().catch(() => undefined);
  const deadline = Date.now() + 1_000;
  while (events.subscriberCount > 0 && Date.now() < deadline) {
    await setTimeout(10);
  }
  assert.equal(events.subscriberCount, 0);
});

test('server shutdown closes open event streams before releasing workspaces', { timeout: 3_000 }, async (t) => {
  const events = new EventHub();
  const app = await makeApp(t, { events });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const response = await fetch(`${address}/api/events`, { signal: AbortSignal.timeout(2_000) });
  const reader = response.body.getReader();
  assert.equal((await reader.read()).done, false);
  await app.close();
  assert.equal((await reader.read()).done, true);
  assert.equal(events.subscriberCount, 0);
});

async function newProject(t) {
  const app = await makeApp(t);
  const directory = path.join(await temporaryDirectory(t), 'lecture');
  await app.inject({ method: 'POST', url: '/api/project/create', payload: { path: directory, title: 'Files' } });
  const addSlide = (title) => app.inject({ method: 'POST', url: '/api/slides', payload: { type: 'text', title } });
  const write = (file, content, expectedHash) => app.inject({
    method: 'PUT', url: '/api/files', payload: { path: file, content, ...(expectedHash === undefined ? {} : { expectedHash }) },
  });
  return { app, directory, addSlide, write };
}

test('the hash returned for a metadata save allows the next save', async (t) => {
  const { app, addSlide, write } = await newProject(t);
  const slide = (await addSlide('One')).json();
  for (const file of ['slideforge.json', `slides/${slide.id}/slide.json`]) {
    const read = (await app.inject(`/api/files?path=${file}`)).json();
    // Compact JSON differs from the formatting the server itself would use.
    const content = JSON.stringify(JSON.parse(read.content));
    const first = await write(file, content, read.expectedHash);
    assert.equal(first.statusCode, 200, first.body);
    assert.equal((await app.inject(`/api/files?path=${file}`)).json().content, content);
    const second = await write(file, content, first.json().expectedHash);
    assert.equal(second.statusCode, 200, second.body);
  }
});

test('concurrent saves each return the hash of their own content', async (t) => {
  const { write } = await newProject(t);
  const contents = ['first', 'second', 'third'];
  const responses = await Promise.all(contents.map((content) => write('notes.md', content)));
  for (const [index, response] of responses.entries()) {
    assert.equal(response.json().expectedHash, createHash('sha256').update(contents[index]).digest('hex'), response.body);
  }
});

test('the file API protects internal paths and metadata names in any letter case', async (t) => {
  const { directory, addSlide, write } = await newProject(t);
  const slide = (await addSlide('One')).json();
  const manifest = await readFile(path.join(directory, 'slideforge.json'), 'utf8');
  for (const [file, code] of [
    ['.Git/config', 'WRITE_FORBIDDEN'],
    ['.SlideForge/checkpoints/x.json', 'WRITE_FORBIDDEN'],
    [`slides/${slide.id}/build/meta.json`, 'WRITE_FORBIDDEN'],
    [`slides/${slide.id}/Build/meta.json`, 'WRITE_FORBIDDEN'],
    ['Assets/figure.png', 'BINARY_FILE'],
    ['SlideForge.json', 'INVALID_PATH'],
    [`slides/${slide.id}/Slide.json`, 'INVALID_PATH'],
    ['slides/Bad_Id/slide.tex', 'INVALID_SLIDE'],
  ]) {
    const response = await write(file, '{}');
    assert.equal(response.statusCode, 400, file);
    assert.equal(response.json().error.code, code, file);
  }
  assert.equal(await readFile(path.join(directory, 'slideforge.json'), 'utf8'), manifest);
});

test('writing beside a slide directory without metadata reports success', async (t) => {
  const { write } = await newProject(t);
  const response = await write('slides/scratch/notes.txt', 'draft');
  assert.equal(response.statusCode, 400, response.body);
  const orphan = await write('slides/900-orphan/notes.txt', 'draft');
  assert.equal(orphan.statusCode, 200, orphan.body);
});

test('concurrent slide changes and saves do not overwrite each other', async (t) => {
  const { app, addSlide, write } = await newProject(t);
  const titles = ['A', 'A', 'B', 'C', 'D'];
  const created = await Promise.all(titles.map(addSlide));
  assert.deepEqual(created.map((response) => response.statusCode), titles.map(() => 201));
  const project = (await app.inject('/api/project')).json();
  assert.deepEqual(
    project.slides.map((slide) => slide.id).sort(),
    created.map((response) => response.json().id).sort(),
  );

  const file = `slides/${project.slides[0].id}/slide.tex`;
  const { expectedHash } = (await app.inject(`/api/files?path=${file}`)).json();
  const saves = await Promise.all(['first', 'second'].map((content) => write(file, content, expectedHash)));
  assert.deepEqual(saves.map((response) => response.statusCode).sort(), [200, 409]);
});

test('corrupt build metadata is treated as a missing build', async (t) => {
  const { app, directory, addSlide } = await newProject(t);
  const slide = (await addSlide('One')).json();
  const build = path.join(directory, 'slides', slide.id, 'build');
  await mkdir(build, { recursive: true });
  for (const content of ['{"inputHash":', '{}']) {
    await writeFile(path.join(build, 'meta.json'), content);
    const project = await app.inject('/api/project');
    assert.equal(project.statusCode, 200, project.body);
    assert.equal(project.json().slides[0].status, 'never-built');
  }
  const job = (await app.inject({ method: 'POST', url: '/api/builds', payload: { scope: 'slide', slideId: slide.id } })).json();
  let status = job.status;
  for (let attempt = 0; attempt < 500 && !['succeeded', 'failed', 'cancelled'].includes(status); attempt++) {
    await setTimeout(20);
    status = (await app.inject(`/api/jobs/${job.id}`)).json().status;
  }
  assert.equal(status, 'succeeded');
});

test('deleting an unknown slide does not cancel a running deck build', async (t) => {
  const { app, addSlide } = await newProject(t);
  for (const title of ['A', 'B', 'C']) await addSlide(title);
  const job = (await app.inject({ method: 'POST', url: '/api/builds', payload: { scope: 'all', force: true } })).json();
  const response = await app.inject({ method: 'DELETE', url: '/api/slides/999-missing' });
  assert.equal(response.statusCode, 404, response.body);
  assert.notEqual((await app.inject(`/api/jobs/${job.id}`)).json().status, 'cancelled');
});
