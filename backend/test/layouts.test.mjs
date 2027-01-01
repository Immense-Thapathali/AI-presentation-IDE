import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { PDFDocument } from 'pdf-lib';
import { layoutSource, SLIDE_LAYOUTS, snippetSource } from '../.build/engines/layouts.js';
import { createServer } from '../.build/server/app.js';
import { detectToolchain } from '../.build/server/toolchain.js';

test('real toolchains compile every layout to exactly one page', { timeout: 600_000 }, async (t) => {
  const tools = await detectToolchain();
  const engines = [
    ['beamer', tools.latex],
    ['typst', tools.typst],
  ].filter(([, tool]) => tool.state === 'ready');
  if (!engines.length) return t.skip('Neither LaTeX nor Typst is ready.');
  process.env.KERNOVA_TRUST_ALL_PROJECTS = '1';

  for (const [engine] of engines) {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'kernova-layouts-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const project = path.join(directory, 'deck');
    const app = await createServer({ projectPath: null, builderMode: 'real', detectTools: async () => tools, logger: false });
    t.after(() => app.close());
    const created = await app.inject({ method: 'POST', url: '/api/project/create', payload: { path: project, title: 'Layouts', engine } });
    assert.equal(created.statusCode, 201, created.body);
    for (const layout of SLIDE_LAYOUTS) {
      const slide = await app.inject({ method: 'POST', url: '/api/slides', payload: { type: 'text', title: `Rate_1 & {2%} #${layout}`, layout } });
      assert.equal(slide.statusCode, 201, slide.body);
      const { id } = slide.json();
      const started = await app.inject({ method: 'POST', url: '/api/builds', payload: { scope: 'slide', slideId: id } });
      assert.equal(started.statusCode, 202, started.body);
      let job;
      do {
        await setTimeout(100);
        job = (await app.inject('/api/jobs')).json().jobs.find((item) => item.id === started.json().id);
      } while (!['succeeded', 'failed', 'cancelled'].includes(job.status));
      assert.equal(job.status, 'succeeded', `${engine} ${layout}: ${(await app.inject('/api/diagnostics')).body}`);
      const pdf = await PDFDocument.load((await app.inject(`/artifacts/${id}/build/slide.pdf`)).rawPayload);
      assert.equal(pdf.getPageCount(), 1, `${engine} ${layout}`);
    }
    t.diagnostic(`compiled ${SLIDE_LAYOUTS.length} layouts with ${engine}`);
  }
});

test('Beamer layout treats LaTeX syntax in titles as text and uses a fragile frame for code', () => {
  const source = layoutSource('beamer', 'code', 'Rate_1 & {2%} #1 $ ~ ^ \\ [data]\nNext');
  assert.ok(source.includes(String.raw`\frametitle{Rate\_1 \& \{2\%\} \#1 \$ \textasciitilde{} \textasciicircum{} \textbackslash{} [data] Next}`));
  assert.match(source, /\\begin\{frame\}\[fragile\]/);
  assert.match(source, /\\begin\{verbatim\}\nprint\("Hello, world!"\)\n\\end\{verbatim\}/);
});

test('Typst layout uses a literal title and inserts engine-specific body snippets', () => {
  const source = layoutSource('typst', 'equation', '#eval("x") [y] *z* \\ \nNext');
  assert.ok(source.startsWith(String.raw`== #text("#eval(\"x\") [y] *z* \\ Next")`));
  assert.match(source, /\$ E = m c\^2 \$/);
  assert.match(snippetSource('beamer', 'figure'), /\\includegraphics\[.*\]\{assets\/example\.png\}/);
  assert.match(snippetSource('typst', 'figure'), /image\("\/assets\/example\.png"/);
});
