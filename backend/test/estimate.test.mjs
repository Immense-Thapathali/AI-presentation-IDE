import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { createServer } from '../.build/server/app.js';
import { BuildTimings, confidenceFor, heavyWarnings, wallSeconds } from '../.build/core/build-estimate.js';
import { concurrencyFor } from '../.build/core/build-scheduling.js';
import { BuildService } from '../.build/core/build-service.js';
import { DiagnosticStore } from '../.build/core/diagnostic-store.js';
import { JobQueue } from '../.build/core/job-queue.js';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';
import { ProjectService } from '../.build/core/project-service.js';

const machine = { cores: 8, memoryGb: 16 };

async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kernova-estimate-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function inject(app, method, url, payload) {
  const response = await app.inject({ method, url, payload });
  assert.ok(response.statusCode < 300, response.body);
  return response.json();
}

async function finished(app, id) {
  for (let attempt = 0; attempt < 800; attempt += 1) {
    const job = await inject(app, 'GET', `/api/jobs/${id}`);
    if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
    await setTimeout(25);
  }
  assert.fail('Job did not finish.');
}

/** A locally created project with `count` text slides, built with the mock builder. */
async function deck(t, count = 4) {
  const directory = path.join(await temporaryDirectory(t), 'deck');
  const app = await createServer({ logger: false, builderMode: 'mock' });
  t.after(() => app.close());
  await inject(app, 'POST', '/api/project/create', { path: directory, title: 'Deck' });
  for (let index = 0; index < count; index += 1) {
    await inject(app, 'POST', '/api/slides', { type: 'text', title: `Slide ${index + 1}` });
  }
  const project = await inject(app, 'GET', '/api/project');
  return { app, directory, ids: project.manifest.slides };
}

/** Builds the deck directly and records how many slides compile at once, and their order. */
async function trackedBuild(directory, planning, options = {}) {
  const store = await NodeProjectStore.open(directory);
  const project = new ProjectService(store);
  const building = new Set();
  const order = [];
  let peak = 0;
  const queue = new JobQueue(() => undefined);
  const builds = new BuildService(
    project, store, queue, new DiagnosticStore(), directory, options.mode ?? 'mock',
    (event, data) => {
      if (event !== 'slide.status') return;
      if (data.status === 'building') {
        building.add(data.slideId);
        order.push(data.slideId);
        peak = Math.max(peak, building.size);
      } else building.delete(data.slideId);
    },
    options.tools,
    options.isTrusted,
    planning,
  );
  return { builds, queue, order, peak: () => peak };
}

async function runAll(tracked) {
  const { id } = await tracked.builds.buildAll(true);
  for (let attempt = 0; attempt < 800; attempt += 1) {
    const job = tracked.queue.get(id);
    if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
    await setTimeout(25);
  }
  assert.fail('Job did not finish.');
}

test('concurrency is bounded by cores and memory', () => {
  assert.deepEqual(concurrencyFor({ cores: 1, memoryGb: 1 }), { text: 1, video: 1 });
  assert.deepEqual(concurrencyFor({ cores: 64, memoryGb: 3 }), { text: 3, video: 1 });
  assert.deepEqual(concurrencyFor({ cores: 64, memoryGb: 128 }), { text: 6, video: 3 });
});

test('wall time, confidence and heavy warnings follow the pending work', async (t) => {
  const pending = [1, 2, 3, 4].map((seconds) => ({ kind: 'text', seconds }));
  assert.equal(wallSeconds(pending, { text: 2, video: 1 }, 'linear'), 10);
  assert.equal(wallSeconds(pending, { text: 2, video: 1 }, 'concurrent'), 5);
  assert.equal(wallSeconds([], { text: 2, video: 1 }, 'concurrent'), 0);
  assert.equal(confidenceFor([], false), 'high');
  assert.equal(confidenceFor([0, 12], false), 'low');
  assert.equal(confidenceFor([12], true), 'low');
  assert.deepEqual(heavyWarnings({ seconds: 10, slides: 5, videos: 1, slowest: 5, suspicious: [] }), []);
  assert.equal(heavyWarnings({ seconds: 900, slides: 100, videos: 9, slowest: 500, suspicious: ['a'] }).length, 5);

  const file = path.join(await temporaryDirectory(t), 'timings.json');
  await writeFile(file, 'damaged');
  const cost = { kind: 'text', category: 'real:pdflatex', baseSeconds: 2, suspicious: false };
  await new BuildTimings(file).record(cost, 10);
  const price = await new BuildTimings(file).pricer(machine);
  assert.deepEqual(price({ ...cost, baseSeconds: 4 }), { seconds: 20, samples: 1 });
});

test('linear builds compile one slide at a time in deck order; concurrent builds overlap', async (t) => {
  const { directory, ids } = await deck(t);

  const linear = await trackedBuild(directory, { scheduling: async () => 'linear', machine });
  const linearJob = await runAll(linear);
  assert.equal(linearJob.status, 'succeeded');
  assert.deepEqual(linear.order, ids);
  assert.equal(linear.peak(), 1);
  assert.deepEqual([linearJob.slidesDone, linearJob.slidesTotal, linearJob.remainingSeconds], [4, 4, 0]);

  const concurrent = await trackedBuild(directory, { scheduling: async () => 'concurrent', machine });
  const job = await runAll(concurrent);
  assert.equal(job.status, 'succeeded');
  assert.ok(concurrent.peak() > 1, `peak ${concurrent.peak()}`);
  assert.equal(job.slidesDone, 4);
});

test('a failing slide fails a concurrent build and is reported as the current slide', async (t) => {
  const { directory, ids } = await deck(t);
  // A file where the build folder belongs makes that one slide's build fail.
  await writeFile(path.join(directory, 'slides', ids[1], 'build'), 'in the way');
  const tracked = await trackedBuild(directory, { scheduling: async () => 'concurrent', machine });
  const job = await runAll(tracked);
  assert.equal(job.status, 'failed');
  assert.equal(job.currentSlideId, ids[1]);
});

test('only projects created here are concurrent; packages and copies are linear', async (t) => {
  process.env.KERNOVA_TIMINGS_FILE = path.join(await temporaryDirectory(t), 'timings.json');
  t.after(() => delete process.env.KERNOVA_TIMINGS_FILE);
  const { app, directory } = await deck(t, 2);
  const local = await inject(app, 'GET', '/api/builds/estimate');
  assert.equal(local.scheduling, 'concurrent');
  assert.equal(local.fromPackage, false);
  assert.deepEqual(local.toBuild, { text: 2, video: 0 });
  assert.equal(local.confidence, 'low');

  const job = await inject(app, 'POST', '/api/builds', { scope: 'all' });
  assert.equal((await finished(app, job.id)).status, 'succeeded');
  const built = await inject(app, 'GET', '/api/builds/estimate');
  assert.deepEqual([built.toBuild.text, built.upToDate, built.estimatedSeconds], [0, 2, 0]);

  const archive = path.join(path.dirname(directory), 'deck.pos');
  await inject(app, 'POST', '/api/project/package', { path: archive });
  await inject(app, 'POST', '/api/project/open', { path: archive });
  const opened = await inject(app, 'GET', '/api/builds/estimate');
  assert.equal(opened.scheduling, 'linear');
  assert.equal(opened.fromPackage, true);

  const copy = path.join(path.dirname(directory), 'copy');
  await cp(directory, copy, { recursive: true });
  await inject(app, 'POST', '/api/project/open', { path: copy });
  assert.equal((await inject(app, 'GET', '/api/builds/estimate')).scheduling, 'linear');
});

test('an unapproved project can be estimated without executing anything', async (t) => {
  const { directory, ids } = await deck(t, 1);
  await writeFile(
    path.join(directory, 'slides', ids[0], 'content.tex'),
    '\\foreach \\i in {1,...,9999999} { x }\n',
  );
  const previous = process.env.KERNOVA_TRUST_ALL_PROJECTS;
  delete process.env.KERNOVA_TRUST_ALL_PROJECTS;
  t.after(() => {
    if (previous !== undefined) process.env.KERNOVA_TRUST_ALL_PROJECTS = previous;
  });
  let toolRequests = 0;
  const tracked = await trackedBuild(directory, { machine }, {
    mode: 'real',
    tools: async () => {
      toolRequests += 1;
      throw new Error('must not run');
    },
    isTrusted: async () => false,
  });
  const estimate = await tracked.builds.estimate();
  assert.equal(estimate.trusted, false);
  assert.equal(estimate.heavy, true);
  assert.match(estimate.warnings.join(' '), new RegExp(ids[0]));
  await assert.rejects(tracked.builds.buildAll(), { code: 'PROJECT_UNTRUSTED' });
  assert.equal(toolRequests, 0);
  assert.equal(tracked.queue.list().length, 0);
});
