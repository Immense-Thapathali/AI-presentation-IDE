/* global AbortController, fetch, Response */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createServer } from '../.build/server/app.js';
import { aiProviderFromEnv } from '../.build/ai/index.js';
import { FakeAiProvider } from '../.build/ai/fake.js';
import { OpenAiProvider } from '../.build/ai/openai.js';

const KEY = 'sk-test-SECRET-1234567890';

const missing = { found: false, state: 'missing', version: null, path: null, error: null };
const detectTools = async () => ({ latex: missing, python: missing, manim: missing, ffmpeg: missing, typst: missing });

async function setup(t, { engine = 'beamer', aiProvider = new FakeAiProvider(), logger = false } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'slideforge-ai-'));
  const directory = path.join(root, 'project');
  const app = await createServer({ logger, aiProvider, builderMode: 'mock', detectTools });
  t.after(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });
  const request = (method, url, payload) => app.inject({ method, url, ...(payload && { payload }) });
  const created = await request('POST', '/api/project/create', { path: directory, title: 'AI test', engine });
  assert.equal(created.statusCode, 201, created.body);
  const slide = await request('POST', '/api/slides', { type: 'text', title: 'Flux' });
  assert.equal(slide.statusCode, 201, slide.body);
  const slideId = slide.json().id;
  const file = path.join(directory, 'slides', slideId, engine === 'typst' ? 'slide.typ' : 'slide.tex');
  const context = async () => (await request('POST', '/api/ai/context', { slideId })).json();
  const propose = async (prompt, extra = {}) => {
    const response = await request('POST', '/api/ai/proposals', {
      slideId, prompt, contextHash: (await context()).contextHash, consent: true, ...extra,
    });
    const events = response.body.split('\n\n').filter(Boolean).map((block) => {
      const [event, data] = block.split('\n');
      return { event: event.slice('event: '.length), data: data && JSON.parse(data.slice('data: '.length)) };
    });
    return { response, events, proposal: events.find((item) => item.event === 'proposal')?.data };
  };
  return { app, request, directory, slideId, file, context, propose };
}

const hash = (value) => createHash('sha256').update(value).digest('hex');

for (const engine of ['beamer', 'typst']) {
  test(`${engine}: propose, accept with checkpoint, and undo`, async (t) => {
    const { request, directory, slideId, file, context, propose } = await setup(t, { engine });
    const original = await readFile(file, 'utf8');
    const shown = await context();
    assert.ok(shown.content.includes(original));
    assert.match(shown.content, engine === 'typst' ? /template\/deck\.typ/ : /template\/preamble\.tex/);
    assert.match(shown.content, /Current diagnostics for this slide:\n/);
    assert.equal(shown.sourceHash, hash(original));

    const { events, proposal } = await propose('Add a note');
    assert.equal(events[0].event, 'delta');
    assert.equal(proposal.original, original);
    assert.match(proposal.proposed, /Fake AI edit/);
    assert.equal(await readFile(file, 'utf8'), original, 'nothing is written before accept');

    const accepted = await request('POST', `/api/ai/proposals/${proposal.proposalId}/accept`);
    assert.equal(accepted.statusCode, 200, accepted.body);
    assert.equal(await readFile(file, 'utf8'), proposal.proposed);
    const { checkpointId, expectedHash } = accepted.json();
    assert.equal(expectedHash, hash(proposal.proposed));
    assert.ok((await readdir(path.join(directory, '.slideforge/checkpoints'))).includes(`${checkpointId}.json`));
    assert.equal((await request('POST', `/api/ai/proposals/${proposal.proposalId}/accept`)).statusCode, 404);
    assert.deepEqual((await request('GET', '/api/jobs')).json().jobs, [], 'no build is started');

    const undone = await request('POST', `/api/ai/checkpoints/${checkpointId}/restore`);
    assert.equal(undone.statusCode, 200, undone.body);
    assert.equal(await readFile(file, 'utf8'), original);
    assert.equal(undone.json().path, `slides/${slideId}/${path.basename(file)}`);
    assert.equal((await request('POST', `/api/ai/checkpoints/${checkpointId}/restore`)).statusCode, 404);
  });

  test(`${engine}: rejected and stale proposals are never written; undo keeps later edits`, async (t) => {
    const { request, file, propose } = await setup(t, { engine });
    const original = await readFile(file, 'utf8');

    const rejected = (await propose('one')).proposal;
    assert.equal((await request('DELETE', `/api/ai/proposals/${rejected.proposalId}`)).statusCode, 204);
    assert.equal((await request('POST', `/api/ai/proposals/${rejected.proposalId}/accept`)).statusCode, 404);
    assert.equal(await readFile(file, 'utf8'), original);

    const stale = (await propose('two')).proposal;
    await writeFile(file, `${original}\nchanged elsewhere\n`);
    const conflict = await request('POST', `/api/ai/proposals/${stale.proposalId}/accept`);
    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.json().error.code, 'CONFLICT');
    assert.equal(await readFile(file, 'utf8'), `${original}\nchanged elsewhere\n`);

    await writeFile(file, original);
    const applied = (await propose('three')).proposal;
    const { checkpointId } = (await request('POST', `/api/ai/proposals/${applied.proposalId}/accept`)).json();
    await writeFile(file, `${applied.proposed}later\n`);
    assert.equal((await request('POST', `/api/ai/checkpoints/${checkpointId}/restore`)).statusCode, 409);
    assert.equal(await readFile(file, 'utf8'), `${applied.proposed}later\n`);
  });
}

test('consent, matching context and a configured provider are required', async (t) => {
  const { request, context, propose } = await setup(t, { aiProvider: aiProviderFromEnv({}) });
  assert.deepEqual((await request('GET', '/api/ai/status')).json(), { configured: false });
  assert.equal((await context()).provider, 'openai', 'the fake provider is not a fallback');
  const unconfigured = (await propose('edit')).response;
  assert.equal(unconfigured.statusCode, 503);
  assert.equal(unconfigured.json().error.code, 'AI_NOT_CONFIGURED');
  assert.equal((await propose('edit', { consent: false })).response.statusCode, 400);
});

test('changed context is refused and provider failures are clear', async (t) => {
  const { request, slideId, file, context, propose } = await setup(t);
  const contextHash = (await context()).contextHash;
  await writeFile(file, `${await readFile(file, 'utf8')}% edit\n`);
  const changed = await request('POST', '/api/ai/proposals', { slideId, prompt: 'x', contextHash, consent: true });
  assert.equal(changed.json().error.code, 'AI_CONTEXT_CHANGED');

  for (const [prompt, code] of [['[fake:rate_limit]', 'AI_RATE_LIMITED'], ['[fake:invalid]', 'AI_INVALID_OUTPUT']]) {
    const { events, proposal } = await propose(prompt);
    assert.equal(proposal, undefined);
    assert.equal(events.at(-1).data.code, code);
  }
});

test('closing the stream cancels generation', async (t) => {
  let aborted = false;
  const aiProvider = {
    id: 'fake',
    model: 'fake',
    configured: true,
    async *stream(_request, signal) {
      yield 'partial';
      try {
        await delay(30_000, undefined, { signal });
      } finally {
        aborted = signal.aborted;
      }
    },
  };
  const { app, slideId, context } = await setup(t, { aiProvider });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const controller = new AbortController();
  const response = await fetch(`${address}/api/ai/proposals`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ slideId, prompt: 'x', contextHash: (await context()).contextHash, consent: true }),
    signal: controller.signal,
  });
  const reader = response.body.getReader();
  await reader.read();
  controller.abort();
  for (let attempt = 0; attempt < 100 && !aborted; attempt++) await delay(10);
  assert.equal(aborted, true);
});

const sse = (...chunks) => new Response(chunks.map((chunk) => `data: ${chunk}\n\n`).join(''), { status: 200 });
const delta = (content, finish_reason = null) => JSON.stringify({ choices: [{ delta: { content }, finish_reason }] });

test('the OpenAI provider streams, uses the configured model and keeps the key out of responses and logs', async (t) => {
  let logged = '';
  const stream = new Writable({ write(chunk, _encoding, done) { logged += chunk; done(); } });
  const calls = [];
  let behaviour = () => sse(
    delta('<slideforge-file>\n\\begin{frame}{New}\n'),
    delta('\\end{frame}\n</slideforge-file>', 'stop'),
    '[DONE]',
  );
  const aiProvider = new OpenAiProvider({
    apiKey: KEY,
    model: 'test-model',
    fetch: async (url, init) => {
      calls.push({ url, init });
      return behaviour();
    },
  });
  const { request, propose } = await setup(t, { aiProvider, logger: { stream } });
  const bodies = [(await request('GET', '/api/ai/status')).body, (await request('GET', '/api/health')).body];
  assert.equal(bodies[0], '{"configured":true}');

  const first = await propose('make it new');
  bodies.push(first.response.body);
  assert.equal(first.proposal.proposed.trimEnd(), '\\begin{frame}{New}\n\\end{frame}');
  assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(JSON.parse(calls[0].init.body).model, 'test-model');
  assert.ok(!calls[0].init.body.includes(KEY));

  for (const [next, code] of [
    [() => new Response(`Incorrect API key provided: ${KEY}`, { status: 401 }), 'AI_AUTH'],
    [() => new Response(KEY, { status: 429 }), 'AI_RATE_LIMITED'],
    [() => new Response(KEY, { status: 500 }), 'AI_PROVIDER_ERROR'],
    [() => { throw new TypeError(`Bearer ${KEY} is an invalid header value`); }, 'AI_NETWORK'],
    [() => sse(delta('<slideforge-file>\ncut', 'length')), 'AI_INVALID_OUTPUT'],
    [() => sse(delta('<slideforge-file>\ncut')), 'AI_NETWORK'],
    [() => sse(`not json ${KEY}`), 'AI_NETWORK'],
  ]) {
    behaviour = next;
    const failed = await propose('again');
    bodies.push(failed.response.body);
    assert.equal(failed.events.at(-1).data.code, code);
  }
  assert.ok(logged.length > 0);
  for (const text of [...bodies, logged]) assert.ok(!text.includes(KEY) && !text.includes('SECRET'));
});
