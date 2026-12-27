import { inspectPdfPoint } from './pdf-text.js';
import { ProjectError } from './errors.js';
import { normalizeProjectPath } from './path-safety.js';
import type { ProjectStore } from './project-store.js';
import { decodeSyncTex, findSyncTexHit, parseSyncTex } from './synctex.js';

export interface SourceLocation {
  found: boolean;
  path?: string;
  line?: number;
  /** `frame` means only the enclosing Beamer frame could be identified. */
  precision?: 'line' | 'frame';
}

export interface SourceQuery {
  page: number;
  x: number;
  y: number;
}

interface Frame {
  begin: number;
  end: number;
}

const stripComment = (line: string) => line.replace(/(?<!\\)((?:\\\\)*)%.*$/, '$1');

function findFrames(lines: string[]): Frame[] {
  const frames: Frame[] = [];
  let begin: number | null = null;
  lines.forEach((line, index) => {
    for (const match of line.matchAll(/\\(begin|end)\s*\{frame\}/g)) {
      if (match[1] === 'begin') begin = index + 1;
      else if (begin !== null) {
        frames.push({ begin, end: index + 1 });
        begin = null;
      }
    }
  });
  return frames;
}

/**
 * Beamer reads a whole frame before typesetting it, so SyncTeX only knows the
 * `\end{frame}` line (or a temporary `.vrb` file for fragile frames). The word
 * under the click is searched for within the frame to recover the real line.
 */
export function refineFrameLine(
  source: string,
  syncLine: number | null,
  word: { text: string; ordinal: number } | null,
): { line: number; precision: 'line' | 'frame' } | null {
  const lines = source.split('\n').map(stripComment);
  const frames = findFrames(lines);
  let range: Frame;
  if (syncLine === null) {
    if (!frames.length) return null;
    range = { begin: frames[0]!.begin, end: lines.length };
  } else {
    const frame = frames.find((item) => item.end === syncLine);
    if (!frame) return { line: syncLine, precision: 'line' };
    range = frame;
  }
  if (word && word.text.length > 1) {
    // The lookbehind skips command names such as \item.
    const pattern = new RegExp(`(?<![\\p{L}\\\\])${word.text}(?!\\p{L})`, 'gu');
    const matches: number[] = [];
    for (let line = range.begin; line <= range.end; line += 1) {
      for (const _match of lines[line - 1]!.normalize('NFKC').matchAll(pattern)) matches.push(line);
    }
    if (matches.length) {
      return { line: matches[Math.min(word.ordinal, matches.length - 1)]!, precision: 'line' };
    }
  }
  return { line: range.begin, precision: 'frame' };
}

export async function locateSource(options: {
  store: ProjectStore;
  slideDirectory: string;
  sourceFilename: string;
  syncTex: Uint8Array;
  pdf: Uint8Array;
  query: SourceQuery;
}): Promise<SourceLocation> {
  const { store, slideDirectory, sourceFilename, query } = options;
  const point = await inspectPdfPoint(options.pdf, query.page, query.x, query.y);
  if (query.page > point.pageCount) {
    throw new ProjectError('INVALID_REQUEST', `Page ${query.page} does not exist.`);
  }
  const document = parseSyncTex(decodeSyncTex(options.syncTex));
  // Generated wrapper and fragile-frame files stand in for the slide source.
  const generated = new Set([`${slideDirectory}/build/_wrapper.tex`, `${slideDirectory}/build/_wrapper.vrb`]);
  const isProjectPath = (input: string) => {
    try {
      const path = normalizeProjectPath(input);
      return generated.has(path) || !/^slides\/[^/]+\/build\//.test(path);
    } catch {
      return false;
    }
  };
  const hit = findSyncTexHit(document, query.page, query.x, query.y, isProjectPath, point.pageHeight / 2);
  if (!hit) return { found: false };

  const isGenerated = generated.has(hit.input);
  const path = isGenerated ? `${slideDirectory}/${sourceFilename}` : normalizeProjectPath(hit.input);
  if (!(await store.exists(path))) return { found: false };
  // Also rejects symlinks that leave the project.
  await store.resolveExistingFilePath(path);
  if (path !== `${slideDirectory}/${sourceFilename}`) {
    return hit.line > 0 ? { found: true, path, line: hit.line, precision: 'line' } : { found: false };
  }
  const refined = refineFrameLine(await store.readText(path), isGenerated ? null : hit.line, point.word);
  return refined && refined.line > 0 ? { found: true, path, ...refined } : { found: false };
}
