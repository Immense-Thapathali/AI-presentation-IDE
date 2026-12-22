import assert from 'node:assert/strict';
import test from 'node:test';
import { parseLatexLog, parsePythonTraceback } from '../.build/builders/log-parsers.js';

test('LaTeX log parsing maps file:line errors, missing files and overfull warnings', () => {
  const log = [
    './slides/002-magnetic-flux/slide.tex:4: Undefined control sequence.',
    'l.4 \\badcommand',
    '! LaTeX Error: File `missing-figure.png\' not found.',
    'Overfull \\hbox (12.0pt too wide) in paragraph at lines 10--12',
  ].join('\n');

  const diagnostics = parseLatexLog(log, '002-magnetic-flux');

  const fileLineError = diagnostics.find((diagnostic) => diagnostic.file?.includes('slide.tex'));
  assert.ok(fileLineError, 'expected a file:line diagnostic');
  assert.equal(fileLineError.severity, 'error');
  assert.equal(fileLineError.source, 'latex');
  assert.equal(fileLineError.line, 4);
  assert.match(fileLineError.message, /Undefined control sequence/);

  const missingFile = diagnostics.find((diagnostic) => /Missing file/.test(diagnostic.message));
  assert.ok(missingFile, 'expected a missing-file diagnostic');
  assert.equal(missingFile.severity, 'error');

  const overfull = diagnostics.find((diagnostic) => /Overfull/.test(diagnostic.message));
  assert.ok(overfull, 'expected an overfull-box diagnostic');
  assert.equal(overfull.severity, 'warning');
});

test('LaTeX log parsing still reports a bare "!" failure line with no file:line match', () => {
  const diagnostics = parseLatexLog('! Emergency stop.', 'any-slide');
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].severity, 'error');
  assert.match(diagnostics[0].message, /Emergency stop/);
});

test('Python traceback parsing locates the innermost frame and final exception', () => {
  const traceback = [
    'Traceback (most recent call last):',
    '  File "figure.py", line 7, in <module>',
    '    plt.savefig(os.environ["FIG_OUT"])',
    '  File "figure.py", line 3, in helper',
    '    raise ValueError("boom")',
    'ValueError: boom',
  ].join('\n');

  const diagnostics = parsePythonTraceback(traceback, '003-faradays-law');
  assert.equal(diagnostics.length, 1);
  const [diagnostic] = diagnostics;
  assert.equal(diagnostic.source, 'python');
  assert.equal(diagnostic.severity, 'error');
  assert.equal(diagnostic.file, 'figure.py');
  assert.equal(diagnostic.line, 3);
  assert.match(diagnostic.message, /ValueError: boom/);
});

test('Non-traceback Python failure output still produces a diagnostic', () => {
  const diagnostics = parsePythonTraceback('SyntaxError: invalid syntax (figure.py, line 2)', 'slide');
  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0].message, /SyntaxError/);
});

test('Empty output produces no diagnostics', () => {
  assert.deepEqual(parsePythonTraceback('   \n', 'slide'), []);
});
