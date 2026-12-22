import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { lintLatexSource, runChktex, runRuff } from '../.build/builders/lint.js';
import { detectToolchain } from '../.build/server/toolchain.js';

const noOptions = { availableFigures: new Set(), availableInputs: new Set() };

test('lint reports unmatched braces with the originating line', () => {
  const source = [
    '\\begin{frame}',
    '  \\textbf{Unbalanced',
    '\\end{frame}',
  ].join('\n');
  const diagnostics = lintLatexSource(source, 'slide-1', 'slides/slide-1/slide.tex', noOptions);
  const unmatched = diagnostics.find((diagnostic) => /Unmatched opening brace/.test(diagnostic.message));
  assert.ok(unmatched, 'expected an unmatched-brace diagnostic');
  assert.equal(unmatched.source, 'lint');
  assert.equal(unmatched.line, 2);
});

test('lint reports mismatched and unclosed environments', () => {
  const source = [
    '\\begin{frame}',
    '  \\begin{itemize}',
    '  \\end{enumerate}',
  ].join('\n');
  const diagnostics = lintLatexSource(source, 'slide-1', 'slides/slide-1/slide.tex', noOptions);
  assert.ok(diagnostics.some((diagnostic) => /was closed with \\end\{enumerate\}/.test(diagnostic.message)));
  assert.ok(diagnostics.some((diagnostic) => /\\begin\{frame\} is never closed/.test(diagnostic.message)));
});

test('lint reports missing includegraphics and input targets, accepting known ones', () => {
  const source = [
    '\\begin{frame}',
    '  \\includegraphics{known-figure}',
    '  \\includegraphics{missing-figure}',
    '  \\input{helper.tex}',
    '  \\input{template/preamble.tex}',
    '\\end{frame}',
  ].join('\n');
  const diagnostics = lintLatexSource(source, 'slide-1', 'slides/slide-1/slide.tex', {
    availableFigures: new Set(['known-figure']),
    availableInputs: new Set(['slide.tex']),
  });
  assert.ok(diagnostics.some((diagnostic) => /"missing-figure"/.test(diagnostic.message)));
  assert.ok(!diagnostics.some((diagnostic) => /"known-figure"/.test(diagnostic.message)));
  assert.ok(diagnostics.some((diagnostic) => /"helper\.tex"/.test(diagnostic.message)));
  assert.ok(!diagnostics.some((diagnostic) => /template\/preamble\.tex/.test(diagnostic.message)));
});

test('lint ignores braces and macros inside comments', () => {
  const source = '% \\begin{frame} unbalanced { comment\n\\begin{frame}\n\\end{frame}';
  const diagnostics = lintLatexSource(source, 'slide-1', 'slides/slide-1/slide.tex', noOptions);
  assert.deepEqual(diagnostics, []);
});

test('clean source produces no lint diagnostics', () => {
  const source = '\\begin{frame}{Title}\n  Body text.\n\\end{frame}\n';
  assert.deepEqual(lintLatexSource(source, 'slide-1', 'slides/slide-1/slide.tex', noOptions), []);
});

test('ruff reports unused imports in a figure script as lint diagnostics', async (t) => {
  const toolchain = await detectToolchain();
  if (!toolchain.ruff.found) {
    t.skip('ruff was not found on PATH; skipping.');
    return;
  }
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-ruff-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'figure.py');
  await writeFile(file, 'import os\nimport sys\nprint("unused sys import above")\n');

  const diagnostics = await runRuff(toolchain.ruff.path, file, 'slide-1', 'slides/slide-1/figures/figure.py', 10_000);
  assert.ok(diagnostics.length > 0, 'expected ruff to flag the unused import');
  assert.equal(diagnostics[0].source, 'lint');
  assert.equal(diagnostics[0].severity, 'warning');
  assert.equal(diagnostics[0].file, 'slides/slide-1/figures/figure.py');
});

test('chktex reports a finding for a slide with a lint-only issue', async (t) => {
  const toolchain = await detectToolchain();
  if (!toolchain.chktex.found) {
    t.skip('chktex was not found on PATH; skipping.');
    return;
  }
  const directory = await mkdtemp(path.join(os.tmpdir(), 'slideforge-chktex-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'slide.tex');
  // Straight double quotes instead of LaTeX quote marks is a classic chktex warning.
  await writeFile(file, '\\begin{frame}{Title}\n  He said "hello".\n\\end{frame}\n');

  const diagnostics = await runChktex(toolchain.chktex.path, file, 'slide-1', 'slides/slide-1/slide.tex', 10_000);
  assert.ok(diagnostics.length > 0, 'expected chktex to flag the straight quotes');
  assert.equal(diagnostics[0].source, 'lint');
});
