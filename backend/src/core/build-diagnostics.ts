import type { Diagnostic, DiagnosticSource, SlideMetadata } from './model.js';
import type { ProjectStore } from './project-store.js';
import { createDiagnostic } from './diagnostic-store.js';
import { isImportedVideoSlide } from './model.js';

const MAX_MESSAGE_LENGTH = 500;
const MAX_SNIPPET_LENGTH = 240;

export async function parseBuildDiagnostics(
  log: string,
  slide: SlideMetadata,
  store: ProjectStore,
  textSource: 'latex' | 'typst' = 'latex',
): Promise<Diagnostic[]> {
  const source: DiagnosticSource = slide.type === 'text'
    ? textSource
    : slide.type === 'video' ? 'manim' : 'project';
  const defaultFile = `slides/${slide.id}/${
    slide.type === 'text'
      ? slide.source
      : slide.type === 'interactive'
        ? slide.script
        : isImportedVideoSlide(slide) ? 'slide.json' : slide.scene
  }`;
  const lines = log.split(/\r?\n/);
  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();
  let pendingLatexError: string | null = null;

  const add = async (
    severity: 'error' | 'warning',
    message: string,
    file: string,
    line?: number,
    column?: number,
  ): Promise<void> => {
    const cleanMessage = message.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!cleanMessage) return;
    const safeFile = await resolveSourceFile(file, defaultFile, slide, store);
    const snippet = line === undefined ? undefined : await sourceSnippet(safeFile, line, store);
    const key = `${severity}:${safeFile}:${line ?? ''}:${column ?? ''}:${cleanMessage}`;
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push(createDiagnostic(severity, source, cleanMessage, {
      slideId: slide.id,
      file: safeFile,
      ...(line === undefined ? {} : { line }),
      ...(column === undefined ? {} : { column }),
      ...(snippet ? { snippet } : {}),
    }));
  };

  for (let index = 0; index < lines.length; index += 1) {
    const entry = lines[index] ?? '';
    const overfull = /Overfull \\[hv]box\b.*?at lines?\s+(\d+)(?:--(\d+))?/i.exec(entry);
    if (overfull) {
      const firstLine = Number(overfull[1]);
      const lastLine = overfull[2] ? Number(overfull[2]) : firstLine;
      await add(
        'warning',
        entry.trim(),
        defaultFile,
        firstLine,
      );
      if (lastLine > firstLine) {
        for (let rangeLine = firstLine + 1; rangeLine <= Math.min(lastLine, firstLine + 2); rangeLine += 1) {
          const rangeSnippet = await sourceSnippet(defaultFile, rangeLine, store);
          if (rangeSnippet) {
            const warning = diagnostics.at(-1);
            if (warning && warning.file === defaultFile && warning.line === firstLine) {
              warning.snippet = `${warning.snippet ?? ''}\n${rangeSnippet}`.slice(0, MAX_SNIPPET_LENGTH);
            }
          }
        }
      }
      continue;
    }

    // Typst --diagnostic-format short: path:line:col: error|warning: message
    const typstLocation = /^(.+?\.typ):(\d+):(\d+):\s*(error|warning):\s*(.*)$/i.exec(entry);
    if (typstLocation?.[1]?.startsWith('@')) {
      // Errors raised inside a vendored package are reported against the slide that called it.
      await add(
        typstLocation[4]?.toLowerCase() === 'warning' ? 'warning' : 'error',
        `${typstLocation[5] ?? entry.trim()} (in ${typstLocation[1]}:${typstLocation[2]})`,
        defaultFile,
      );
      continue;
    }
    if (typstLocation) {
      await add(
        typstLocation[4]?.toLowerCase() === 'warning' ? 'warning' : 'error',
        typstLocation[5] ?? entry.trim(),
        typstLocation[1] ?? defaultFile,
        Number(typstLocation[2]),
        Number(typstLocation[3]),
      );
      continue;
    }

    const fileLocation = /((?:[A-Za-z]:)?[^:\r\n]*?\.(?:tex|py)):(\d+)(?::(\d+))?:\s*(.*)$/i.exec(entry);
    if (fileLocation) {
      const message = (fileLocation[4] ?? '').trim() || pendingLatexError;
      pendingLatexError = null;
      // TeX repeats every fatal run as a second "error"; the first one already explains it.
      if (message && !(/==> Fatal error occurred/.test(message) && diagnostics.some((d) => d.severity === 'error'))) {
        const file = fileLocation[1] ?? defaultFile;
        let line = Number(fileLocation[2]);
        let text = normalizeLatexMessage(message);
        // TeX's first context line ends with the unknown command.
        const command = /^Undefined control sequence/.test(text)
          ? /(\\[A-Za-z@]+)\s*$/.exec(lines[index + 1] ?? '')?.[1]
          : undefined;
        if (command) {
          text = `Undefined control sequence: ${command}`;
          line = await commandLine(await resolveSourceFile(file, defaultFile, slide, store), command, line, store);
        }
        await add('error', text, file, line, fileLocation[3] ? Number(fileLocation[3]) : undefined);
      }
      continue;
    }

    const pythonLocation = /^\s*File ["'](.+?\.py)["'], line (\d+)(?:, in .*)?$/i.exec(entry);
    if (pythonLocation) {
      const errorLine = lines.slice(index + 1).find((candidate) => /^\w+(?:Error|Exception):/.test(candidate.trim()));
      await add(
        'error',
        errorLine?.trim() ?? 'Manim scene failed on this source line.',
        pythonLocation[1] ?? defaultFile,
        Number(pythonLocation[2]),
      );
      continue;
    }

    const latexLine = /^\s*l\.(\d+)\s*(.*)$/.exec(entry);
    if (latexLine && pendingLatexError) {
      await add(
        'error',
        normalizeLatexMessage(pendingLatexError),
        defaultFile,
        Number(latexLine[1]),
      );
      pendingLatexError = null;
      continue;
    }

    if (/^\s*!/.test(entry)) {
      pendingLatexError = entry.replace(/^\s*!\s*/, '').trim();
      continue;
    }

    const latexWarning = /LaTeX Warning:\s*(.*?)\s+on input line\s+(\d+)\./i.exec(entry);
    if (latexWarning) {
      await add('warning', latexWarning[1] ?? entry.trim(), defaultFile, Number(latexWarning[2]));
    }
  }

  if (diagnostics.length === 0 && log.trim()) {
    // Prefer the most recent error-looking line over progress chatter at the top of the log.
    const candidates = log.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const message = [...candidates].reverse().find((line) => /\b(?:error|exception|failed|exited with)\b/i.test(line))
      ?? candidates.at(-1);
    if (message) await add('error', message, defaultFile);
  }
  return diagnostics;
}

function normalizeLatexMessage(message: string): string {
  return message.replace(/^LaTeX Error:\s*/i, '').replace(/\s+/g, ' ').trim();
}

async function resolveSourceFile(
  candidate: string,
  defaultFile: string,
  slide: SlideMetadata,
  store: ProjectStore,
): Promise<string> {
  const normalized = candidate.replaceAll('\\', '/');
  const slidePrefix = `slides/${slide.id}/`;
  const slideMarker = `/slides/${slide.id}/`;
  const slideIndex = normalized.lastIndexOf(slideMarker);
  const templateMarker = '/template/';
  const templateIndex = normalized.lastIndexOf(templateMarker);
  const candidatePaths = [
    normalized.startsWith(slidePrefix) ? normalized : null,
    slideIndex >= 0 ? slidePrefix + normalized.slice(slideIndex + slideMarker.length) : null,
    normalized.startsWith('template/') ? normalized : null,
    templateIndex >= 0 ? `template/${normalized.slice(templateIndex + templateMarker.length)}` : null,
  ];
  for (const projectPath of candidatePaths) {
    if (
      projectPath &&
      !projectPath.split('/').some((part) => part === '..') &&
      await store.exists(projectPath)
    ) {
      return projectPath;
    }
  }
  return defaultFile;
}

/** Beamer reports errors at \end{frame}; find the line that really uses the command. */
async function commandLine(
  file: string,
  command: string,
  reported: number,
  store: ProjectStore,
): Promise<number> {
  try {
    const uses = new RegExp(`\\${command}(?![A-Za-z@])`);
    const lines = (await store.readText(file))
      .split(/\r?\n/)
      .map((line) => line.replace(/(?<!\\)%.*/, ''));
    if (uses.test(lines[reported - 1] ?? '')) return reported;
    const found = lines.findIndex((line) => uses.test(line));
    return found < 0 ? reported : found + 1;
  } catch {
    return reported;
  }
}

async function sourceSnippet(
  file: string,
  line: number,
  store: ProjectStore,
): Promise<string | undefined> {
  if (!Number.isInteger(line) || line < 1) return undefined;
  try {
    const source = await store.readText(file);
    const excerpt = source.split(/\r?\n/)[line - 1]?.trim();
    if (!excerpt) return undefined;
    return excerpt.slice(0, MAX_SNIPPET_LENGTH);
  } catch {
    return undefined;
  }
}
