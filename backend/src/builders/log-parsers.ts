import { createDiagnostic } from '../core/diagnostic-store.js';
import type { Diagnostic } from '../core/model.js';

const MAX_DIAGNOSTICS = 50;

/**
 * Parses a pdflatex/latexmk log produced with `-file-line-error` into
 * Diagnostics. Each matched `file:line: message` line becomes one error;
 * "Overfull \hbox" and similar box warnings become warnings; a bare
 * "! LaTeX Error:" or "! Undefined control sequence" without a captured
 * file/line still produces an error so failures are never silently dropped.
 */
export function parseLatexLog(log: string, slideId: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const lines = log.split(/\r?\n/);

  for (const [index, line] of lines.entries()) {
    if (diagnostics.length >= MAX_DIAGNOSTICS) break;

    const fileLineError = /^(.+?):(\d+):\s*(.+)$/.exec(line);
    if (fileLineError) {
      const [, file, lineNumber, messageHead] = fileLineError;
      const continuation = lines[index + 1]?.trim();
      const message = continuation && !/^l\.\d+/.test(continuation) && continuation.length > 0
        ? `${messageHead} ${continuation}`
        : messageHead;
      diagnostics.push(createDiagnostic('error', 'latex', message ?? 'LaTeX error.', {
        slideId,
        file: normalizeLogPath(file ?? ''),
        line: Number(lineNumber),
        raw: line,
      }));
      continue;
    }

    const overfull = /^(Overfull|Underfull) \\hbox .*$/.exec(line);
    if (overfull) {
      diagnostics.push(createDiagnostic('warning', 'latex', line.trim(), { slideId, raw: line }));
      continue;
    }

    const missingFile = /^! LaTeX Error: File `(.+)' not found\.$/.exec(line);
    if (missingFile) {
      diagnostics.push(createDiagnostic(
        'error',
        'latex',
        `Missing file: ${missingFile[1] ?? ''}`,
        { slideId, raw: line },
      ));
      continue;
    }

    if (line.startsWith('! ')) {
      diagnostics.push(createDiagnostic('error', 'latex', line.slice(2).trim(), { slideId, raw: line }));
    }
  }

  return diagnostics;
}

function normalizeLogPath(file: string): string {
  return file.replace(/^\.\//, '');
}

/**
 * Parses a Python traceback into a single Diagnostic that carries the file
 * and line of the innermost (last) stack frame plus the final exception
 * message, which is what a lecturer needs to fix a figure script.
 */
export function parsePythonTraceback(output: string, slideId: string): Diagnostic[] {
  if (!/Traceback \(most recent call last\):/.test(output)) {
    const trimmed = output.trim();
    return trimmed.length === 0
      ? []
      : [createDiagnostic('error', 'python', trimmed.split(/\r?\n/).pop() ?? trimmed, { slideId, raw: output })];
  }

  const frames = [...output.matchAll(/File "(.+?)", line (\d+), in (.+)/g)];
  const lastFrame = frames.at(-1);
  const lines = output.trim().split(/\r?\n/);
  const exceptionLine = lines.at(-1) ?? 'Python figure script failed.';

  return [createDiagnostic('error', 'python', exceptionLine, {
    slideId,
    ...(lastFrame ? { file: lastFrame[1], line: Number(lastFrame[2]) } : {}),
    raw: output,
  })];
}
