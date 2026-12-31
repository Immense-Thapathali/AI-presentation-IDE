import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBuildDiagnostics } from '../.build/core/build-diagnostics.js';

const sourceFiles = {
  'slides/001-test/slide.tex': [
    '\\begin{frame}',
    'A source line',
    '\\badcommand',
    'Some overfull content here',
    '\\end{frame}',
  ].join('\n'),
  'slides/001-test/scene.py': [
    'from manim import *',
    'class TestScene(Scene):',
    '    def construct(self):',
    '        missing_name()',
  ].join('\n'),
};

function createStore() {
  return {
    async exists(path) {
      return Object.hasOwn(sourceFiles, path);
    },
    async readText(path) {
      if (!Object.hasOwn(sourceFiles, path)) throw new Error('missing');
      return sourceFiles[path];
    },
  };
}

const textSlide = {
  id: '001-test',
  type: 'text',
  source: 'slide.tex',
};

test('LaTeX file-line errors include normalized locations and source snippets', async () => {
  const diagnostics = await parseBuildDiagnostics(
    'C:\\\\build\\\\slides\\\\001-test\\\\slide.tex:3:7: Undefined control sequence.',
    textSlide,
    createStore(),
  );
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].severity, 'error');
  assert.equal(diagnostics[0].source, 'latex');
  assert.equal(diagnostics[0].file, 'slides/001-test/slide.tex');
  assert.equal(diagnostics[0].line, 3);
  assert.equal(diagnostics[0].column, 7);
  assert.equal(diagnostics[0].message, 'Undefined control sequence.');
  assert.equal(diagnostics[0].snippet, '\\badcommand');
});

test('Beamer undefined commands point at the line that uses them, not \\end{frame}', async () => {
  const diagnostics = await parseBuildDiagnostics(
    [
      './slides/001-test/slide.tex:5: Undefined control sequence.',
      '\\beamer@doifinframe ...] \\badcommand ',
      'l.5 \\end{frame}',
      './slides/001-test/slide.tex:5:  ==> Fatal error occurred, no output PDF file produced!',
    ].join('\n'),
    textSlide,
    createStore(),
  );
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].line, 3);
  assert.equal(diagnostics[0].message, 'Undefined control sequence: \\badcommand');
});

test('LaTeX transcript errors without file names use the slide source line', async () => {
  const diagnostics = await parseBuildDiagnostics(
    '! Undefined control sequence.\nl.3 \\badcommand',
    textSlide,
    createStore(),
  );
  assert.equal(diagnostics[0].file, 'slides/001-test/slide.tex');
  assert.equal(diagnostics[0].line, 3);
  assert.equal(diagnostics[0].snippet, '\\badcommand');
});

test('overfull box reports a warning with the source excerpt', async () => {
  const diagnostics = await parseBuildDiagnostics(
    'Overfull \\hbox (12.0pt too wide) in paragraph at lines 4--5',
    textSlide,
    createStore(),
  );
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].severity, 'warning');
  assert.equal(diagnostics[0].line, 4);
  assert.equal(diagnostics[0].snippet, 'Some overfull content here\n\\end{frame}');
});

test('Manim Python tracebacks are mapped to project-relative source locations', async () => {
  const slide = { id: '001-test', type: 'video', scene: 'scene.py' };
  const diagnostics = await parseBuildDiagnostics(
    'Traceback (most recent call last):\n  File "C:\\\\build\\\\slides\\\\001-test\\\\scene.py", line 4, in construct\nNameError: name not defined',
    slide,
    createStore(),
  );
  assert.equal(diagnostics[0].source, 'manim');
  assert.equal(diagnostics[0].file, 'slides/001-test/scene.py');
  assert.equal(diagnostics[0].line, 4);
  assert.equal(diagnostics[0].message, 'NameError: name not defined');
  assert.equal(diagnostics[0].snippet, 'missing_name()');
});

test('diagnostics without source locations still provide a stable file and message', async () => {
  const diagnostics = await parseBuildDiagnostics(
    'LaTeX exited with code 1.',
    textSlide,
    createStore(),
  );
  assert.equal(diagnostics[0].file, 'slides/001-test/slide.tex');
  assert.equal(diagnostics[0].line, undefined);
  assert.equal(diagnostics[0].message, 'LaTeX exited with code 1.');
  assert.equal(diagnostics[0].snippet, undefined);
});
