import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NodeProjectStore } from '../.build/core/node-project-store.mjs';
import { ProjectService } from '../.build/core/project-service.js';
import { videoSceneSourceHash } from '../.build/core/video-verification.js';

const root = fileURLToPath(new URL('../../fixtures/demo-lecture/', import.meta.url));
process.env.KERNOVA_TRUST_ALL_PROJECTS = '1';

test('demo lecture has eight ordered slides with source files separated from build output', async () => {
  const manifest = JSON.parse(await readFile(path.join(root, 'slideforge.json'), 'utf8'));
  assert.equal(manifest.slides.length, 8);
  assert.equal(manifest.slides[0], '001-title');
  assert.equal(manifest.slides.at(-1), '008-interactive-wave-3d');

  const metadata = await Promise.all(manifest.slides.map(async (id) => {
    const directory = path.join(root, 'slides', id);
    const slide = JSON.parse(await readFile(path.join(directory, 'slide.json'), 'utf8'));
    assert.equal(slide.id, id);
    if (slide.type === 'text') {
      await readFile(path.join(directory, slide.source), 'utf8');
      if (slide.override) await readFile(path.join(directory, slide.override), 'utf8');
    } else if (slide.type === 'interactive') {
      const source = await readFile(path.join(directory, slide.script), 'utf8');
      const fallback = await readFile(path.join(directory, slide.fallback));
      assert.match(source, /Math\.sin/);
      assert.match(source, /onParametersChanged/);
      assert.deepEqual(Object.keys(slide.parameters), ['amplitude', 'frequency', 'phase']);
      assert.equal(slide.parameters.amplitude.default, 0.8);
      assert.equal(slide.parameters.frequency.default, 2);
      assert.equal(slide.parameters.phase.default, 0);
      assert.deepEqual(
        fallback.subarray(0, 8),
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      );
      assert.equal(fallback.readUInt32BE(16), 960);
      assert.equal(fallback.readUInt32BE(20), 540);
    } else {
      await readFile(path.join(directory, slide.scene), 'utf8');
    }
    return slide;
  }));
  assert.equal(metadata.filter((slide) => slide.type === 'video').length, 1);
  assert.equal(metadata.filter((slide) => slide.type === 'interactive').length, 2);
  assert.equal(metadata.find((slide) => slide.id === '008-interactive-wave-3d').renderer, 'webgl');
  assert.equal(metadata.find((slide) => slide.id === '004-coil-demo').verified, false);

  const magneticFigure = await readFile(
    path.join(root, 'slides/002-magnetic-flux/figures/flux.tex'),
    'utf8',
  );
  const dataFigure = await readFile(
    path.join(root, 'slides/003-faradays-law/figures/induced-voltage.py'),
    'utf8',
  );
  assert.match(magneticFigure, /tikzpicture/);
  assert.match(dataFigure, /FIG_OUT/);
  const sourceFiles = await readdir(path.join(root, 'slides/004-coil-demo'));
  assert.ok(sourceFiles.includes('scene.py'));
  assert.ok(sourceFiles.includes('build'));
  const buildFiles = await readdir(
    path.join(root, 'slides/004-coil-demo/build'),
  );
  assert.ok(buildFiles.includes('meta.json'));
});

test('project service opens the checked-in demo lecture fixture from disk', async () => {
  const store = await NodeProjectStore.open(root);
  const project = await new ProjectService(store).open();
  assert.equal(project.manifest.title, 'Electromagnetic Induction');
  assert.equal(project.slides.length, 8);
  assert.equal(project.slides[3].type, 'video');
});

test('video source hashes are stable across platform line endings', async () => {
  const slide = {
    id: '001-demo',
    scene: 'scene.py',
    sceneClass: 'DemoScene',
  };
  const source = 'class DemoScene:\n    pass\n';
  const hash = (contents) =>
    videoSceneSourceHash(slide, { readText: async () => contents });

  assert.equal(await hash(source), await hash(source.replace(/\n/g, '\r\n')));
});

test('Maxwell demo includes ten ordered slides with real build outputs', async () => {
  const maxwellRoot = fileURLToPath(new URL('../../fixtures/maxwell-equations/', import.meta.url));
  const manifest = JSON.parse(await readFile(path.join(maxwellRoot, 'slideforge.json'), 'utf8'));
  assert.equal(manifest.title, "Maxwell's Equations — Kernova Slides Demo");
  assert.equal(manifest.slides.length, 10);

  const project = await new ProjectService(await NodeProjectStore.open(maxwellRoot)).open();
  assert.equal(project.slides.length, 10);
  assert.equal(project.slides[8].type, 'video');
  assert.equal(project.slides[8].verified, true);

  for (const id of manifest.slides) {
    const directory = path.join(maxwellRoot, 'slides', id);
    const slide = JSON.parse(await readFile(path.join(directory, 'slide.json'), 'utf8'));
    assert.equal(slide.id, id);
    if (slide.type === 'text') {
      await readFile(path.join(directory, slide.source), 'utf8');
      const pdf = await readFile(path.join(directory, 'build', 'slide.pdf'));
      assert.equal(pdf.subarray(0, 4).toString('ascii'), '%PDF');
      const build = JSON.parse(await readFile(path.join(directory, 'build', 'meta.json'), 'utf8'));
      assert.equal(build.builderMode, 'real');
      assert.ok(build.pageCount >= 1);
    } else {
      await readFile(path.join(directory, slide.scene), 'utf8');
      const highVideo = await readFile(path.join(directory, 'build', 'scene.high.mp4'));
      const lowVideo = await readFile(path.join(directory, 'build', 'scene.low.mp4'));
      assert.equal(highVideo.subarray(4, 8).toString('ascii'), 'ftyp');
      assert.equal(lowVideo.subarray(4, 8).toString('ascii'), 'ftyp');
    }
  }
});
