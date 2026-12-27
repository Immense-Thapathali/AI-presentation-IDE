import { posix } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

/** Minimal reader for the SyncTeX version 1 format written by pdfTeX, XeTeX and LuaTeX. */

const SP_PER_BP = 65781.76;
const MAX_SYNCTEX_BYTES = 32 * 1024 * 1024;
const RECORD = /^([([hvkgx$r])(\d+),(\d+)(?:,-?\d+)?:(-?\d+),(-?\d+|=)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?/;

interface Point {
  tag: number;
  line: number;
  x: number;
}

export interface SyncTexBox extends Point {
  /** Baseline, measured down from the top of the page. */
  y: number;
  width: number;
  height: number;
  depth: number;
  /** Positions recorded directly inside this box. */
  points: Point[];
}

export interface SyncTexDocument {
  inputs: Map<number, string>;
  /** Horizontal boxes per 1-based page, in PDF points from the top-left corner. */
  pages: Map<number, SyncTexBox[]>;
}

export function decodeSyncTex(compressed: Uint8Array): string {
  return gunzipSync(compressed, { maxOutputLength: MAX_SYNCTEX_BYTES }).toString('utf8');
}

/**
 * Replaces the temporary build workspace in `Input:` records with
 * project-relative paths. Files elsewhere (TeX distribution) stay absolute, so
 * lookup rejects them.
 */
export function relativizeSyncTex(
  compressed: Uint8Array,
  workspaceRoots: string[],
  caseInsensitive = process.platform === 'win32',
): Buffer {
  const fold = (path: string) => caseInsensitive ? path.toLowerCase() : path;
  const slashes = (path: string) => path.replaceAll('\\', '/');
  const roots = workspaceRoots.map((root) => `${posix.normalize(slashes(root)).replace(/\/$/, '')}/`);
  const text = decodeSyncTex(compressed).replace(/^(Input:\d+:)(.*?)(\r?)$/gm, (_all, prefix, raw: string, end) => {
    const path = posix.normalize(slashes(raw));
    const root = roots.find((candidate) => fold(path).startsWith(fold(candidate)));
    return `${prefix}${root ? path.slice(root.length) : path}${end}`;
  });
  return gzipSync(text);
}

export function parseSyncTex(text: string): SyncTexDocument {
  if (!text.startsWith('SyncTeX Version:1')) throw new Error('Unsupported SyncTeX data.');
  const inputs = new Map<number, string>();
  const pages = new Map<number, SyncTexBox[]>();
  const preamble = { Magnification: 1000, Unit: 1, 'X Offset': 0, 'Y Offset': 0 };
  let inContent = false;
  let inForm = false;
  let boxes: SyncTexBox[] | null = null;
  let stack: (SyncTexBox | null)[] = [];
  let lastV = 0;
  let scale = 1 / SP_PER_BP;

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('Input:')) {
      const match = /^Input:(\d+):(.*)$/.exec(line);
      if (match) inputs.set(Number(match[1]), match[2]!);
    } else if (!inContent) {
      const [key, value] = line.split(':');
      if (key! in preamble) preamble[key as keyof typeof preamble] = Number(value);
      if (key === 'Content') {
        inContent = true;
        scale = preamble.Unit * (preamble.Magnification / 1000) / SP_PER_BP;
      }
    } else if (line.startsWith('Postamble:')) {
      break;
    } else if (line.startsWith('<')) {
      inForm = true;
    } else if (line.startsWith('>')) {
      inForm = false;
    } else if (inForm) {
      continue;
    } else if (line.startsWith('{')) {
      boxes = [];
      stack = [];
      pages.set(Number(line.slice(1)), boxes);
    } else if (line.startsWith('}')) {
      boxes = null;
    } else if (line === ')' || line === ']') {
      stack.pop();
    } else if (boxes) {
      const match = RECORD.exec(line);
      if (!match) continue;
      const [, kind, tag, sourceLine, h, v, width, height, depth] = match;
      if (v !== '=') lastV = Number(v);
      const point = {
        tag: Number(tag),
        line: Number(sourceLine),
        x: (Number(h) + preamble['X Offset'] / preamble.Unit) * scale,
      };
      if (kind === '(' || kind === 'h') {
        const box: SyncTexBox = {
          ...point,
          y: (lastV + preamble['Y Offset'] / preamble.Unit) * scale,
          width: Number(width ?? 0) * scale,
          height: Number(height ?? 0) * scale,
          depth: Number(depth ?? 0) * scale,
          points: [],
        };
        boxes.push(box);
        if (kind === '(') stack.push(box);
        else stack.at(-1)?.points.push(point);
      } else if (kind === '[') {
        stack.push(null);
      } else {
        stack.at(-1)?.points.push(point);
      }
    }
  }
  return { inputs, pages };
}

/**
 * The source position of the smallest line-sized box under a point. Boxes taller
 * than `maxHeight` are page scaffolding, so blank areas stay unmapped.
 */
export function findSyncTexHit(
  document: SyncTexDocument,
  page: number,
  x: number,
  y: number,
  accepts: (input: string) => boolean,
  maxHeight = Infinity,
): { input: string; line: number } | null {
  const tolerance = 2;
  const accepted = (tag: number) => {
    const input = document.inputs.get(tag);
    return input !== undefined && accepts(input);
  };
  let best: SyncTexBox | null = null;
  let bestArea = Infinity;
  for (const box of document.pages.get(page) ?? []) {
    const left = Math.min(box.x, box.x + box.width);
    const width = Math.abs(box.width);
    const tall = box.height + box.depth;
    if (
      width === 0 || tall <= 0 || tall > maxHeight ||
      x < left - tolerance || x > left + width + tolerance ||
      y < box.y - box.height - tolerance || y > box.y + box.depth + tolerance ||
      !accepted(box.tag)
    ) continue;
    // Later boxes of equal size are nested deeper.
    if (width * tall <= bestArea) {
      best = box;
      bestArea = width * tall;
    }
  }
  if (!best) return null;
  let nearest: Point = best;
  let distance = Infinity;
  for (const point of best.points) {
    if (point.x <= x + tolerance && x - point.x < distance && accepted(point.tag)) {
      nearest = point;
      distance = x - point.x;
    }
  }
  return { input: document.inputs.get(nearest.tag)!, line: nearest.line };
}
