import { createDiagnostic } from '../core/diagnostic-store.js';
import type { Diagnostic } from '../core/model.js';
import { runProcess } from './process-runner.js';

export interface LatexLintOptions {
  /** Base names (without extension) that resolve via \includegraphics. */
  availableFigures: ReadonlySet<string>;
  /** Project-relative slide filenames that resolve via \input. */
  availableInputs: ReadonlySet<string>;
}

/**
 * Pure-TypeScript LaTeX lint: brace balance, `\begin`/`\end` environment
 * balance, and missing `\includegraphics`/`\input` targets. Runs before
 * every real build so authors see these issues even without chktex.
 */
export function lintLatexSource(
  source: string,
  slideId: string,
  file: string,
  options: LatexLintOptions,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const lines = source.split(/\r?\n/);

  const environmentStack: Array<{ name: string; line: number }> = [];
  let braceDepth = 0;
  let braceOpenLine = 0;

  lines.forEach((lineText, index) => {
    const line = index + 1;
    const withoutComments = stripLatexComment(lineText);

    for (let column = 0; column < withoutComments.length; column += 1) {
      const character = withoutComments[column];
      if (character === '\\' ) { column += 1; continue; }
      if (character === '{') {
        if (braceDepth === 0) braceOpenLine = line;
        braceDepth += 1;
      } else if (character === '}') {
        braceDepth -= 1;
        if (braceDepth < 0) {
          diagnostics.push(createDiagnostic(
            'error',
            'lint',
            'Unmatched closing brace `}`.',
            { slideId, file, line },
          ));
          braceDepth = 0;
        }
      }
    }

    for (const match of withoutComments.matchAll(/\\begin\{([^}]+)\}/g)) {
      environmentStack.push({ name: match[1] ?? '', line });
    }
    for (const match of withoutComments.matchAll(/\\end\{([^}]+)\}/g)) {
      const expected = environmentStack.pop();
      const name = match[1] ?? '';
      if (!expected) {
        diagnostics.push(createDiagnostic(
          'error',
          'lint',
          `\\end{${name}} has no matching \\begin{${name}}.`,
          { slideId, file, line },
        ));
      } else if (expected.name !== name) {
        diagnostics.push(createDiagnostic(
          'error',
          'lint',
          `\\begin{${expected.name}} on line ${String(expected.line)} was closed with \\end{${name}}.`,
          { slideId, file, line },
        ));
      }
    }

    for (const match of withoutComments.matchAll(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g)) {
      const name = (match[1] ?? '').trim();
      if (name.length > 0 && !options.availableFigures.has(name)) {
        diagnostics.push(createDiagnostic(
          'error',
          'lint',
          `\\includegraphics references "${name}", which has no matching figure source.`,
          { slideId, file, line },
        ));
      }
    }

    for (const match of withoutComments.matchAll(/\\input\{([^}]+)\}/g)) {
      const name = (match[1] ?? '').trim();
      if (
        name.length > 0 &&
        !name.startsWith('template/') &&
        !options.availableInputs.has(name)
      ) {
        diagnostics.push(createDiagnostic(
          'error',
          'lint',
          `\\input references "${name}", which does not exist.`,
          { slideId, file, line },
        ));
      }
    }
  });

  if (braceDepth > 0) {
    diagnostics.push(createDiagnostic(
      'error',
      'lint',
      'Unmatched opening brace `{`.',
      { slideId, file, line: braceOpenLine },
    ));
  }
  for (const unclosed of environmentStack) {
    diagnostics.push(createDiagnostic(
      'error',
      'lint',
      `\\begin{${unclosed.name}} is never closed.`,
      { slideId, file, line: unclosed.line },
    ));
  }

  return diagnostics;
}

function stripLatexComment(line: string): string {
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === '\\') { index += 1; continue; }
    if (line[index] === '%') return line.slice(0, index);
  }
  return line;
}

const CHKTEX_LINE = /^"(?<file>.*)", line (?<line>\d+): (?:(?:Warning|Error):\s*)?(?<message>.+)$/;

/**
 * Runs chktex against a temporary copy of the slide source (chktex only
 * accepts file paths, never shell strings) and maps its findings to
 * `lint`-sourced diagnostics.
 */
export async function runChktex(
  chktexPath: string,
  temporaryFilePath: string,
  slideId: string,
  file: string,
  timeoutMs: number,
): Promise<Diagnostic[]> {
  const result = await runProcess(
    chktexPath,
    ['-q', '-f', '"%f", line %l: %m\n', temporaryFilePath],
    { cwd: '.', timeoutMs },
  );
  const diagnostics: Diagnostic[] = [];
  for (const line of `${result.stdout}\n${result.stderr}`.split(/\r?\n/)) {
    const match = CHKTEX_LINE.exec(line);
    if (!match?.groups) continue;
    diagnostics.push(createDiagnostic('warning', 'lint', match.groups.message ?? line, {
      slideId,
      file,
      line: Number(match.groups.line),
      raw: line,
    }));
  }
  return diagnostics;
}

interface RuffMessage {
  filename?: string;
  location?: { row?: number; column?: number };
  code?: string;
  message?: string;
}

/**
 * Runs ruff (preferring a venv binary resolved by the caller via toolchain
 * detection, honoring `SLIDEFORGE_PYTHON`/`SLIDEFORGE_RUFF`) against a
 * figure script and maps its JSON findings to `lint`-sourced diagnostics.
 */
export async function runRuff(
  ruffPath: string,
  temporaryFilePath: string,
  slideId: string,
  file: string,
  timeoutMs: number,
): Promise<Diagnostic[]> {
  const result = await runProcess(
    ruffPath,
    ['check', '--output-format=json', '--no-fix', temporaryFilePath],
    { cwd: '.', timeoutMs },
  );
  const trimmed = result.stdout.trim();
  if (trimmed.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.map((entry: RuffMessage) => createDiagnostic(
    'warning',
    'lint',
    entry.code ? `${entry.code}: ${entry.message ?? ''}` : (entry.message ?? 'Ruff finding.'),
    {
      slideId,
      file,
      ...(entry.location?.row ? { line: entry.location.row } : {}),
      ...(entry.location?.column ? { column: entry.location.column } : {}),
    },
  ));
}
