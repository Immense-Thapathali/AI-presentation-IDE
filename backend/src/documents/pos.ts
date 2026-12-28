import { createHash, randomUUID } from 'node:crypto';
import { close, constants, createReadStream, createWriteStream, fstat, open as openFd } from 'node:fs';
import { link, lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import * as yauzl from 'yauzl';
import * as yazl from 'yazl';
import { z } from 'zod';
import { getEngine } from '../engines/index.js';
import { isImportedVideoSlide } from '../core/model.js';
import { deckEngine, latexCompiler } from '../core/model.js';
import { TYPST_VERSION } from '../engines/typst-pins.js';
import { managedToolchainVersion } from '../server/toolchain.js';
import { parseManifest, parseSlideMetadata } from '../core/manifest.js';
import { normalizeProjectPath } from '../core/path-safety.js';

const MiB = 1024 * 1024;
const MAX_FILES = 4096;
const MAX_FILE = 128 * MiB;
const MAX_TOTAL = 512 * MiB;
const MAX_ARCHIVE = 544 * MiB;
const MAX_MANIFEST = 2 * MiB;
const MAX_SOURCE = 16 * MiB;
const ROOT = 'slideforge.json';
const MANIFEST = 'manifest.json';
const FORMAT = 'paper-os-slides';
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const partSchema = z.strictObject({
  path: z.string(),
  size: z.number().int().min(0).max(MAX_FILE),
  sha256: digest,
});
const manifestSchema = z.strictObject({
  format: z.literal(FORMAT),
  version: z.literal(1),
  id: z.uuid(),
  title: z.string().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  relationships: z.strictObject({ project: z.literal(ROOT) }),
  toolchain: z.strictObject({
    latex: z.literal('beamer'),
    python: z.literal('3'),
    manim: z.literal('community'),
  }),
  /** Records what the deck was authored against; optional so earlier version-1 packages still open. */
  buildLock: z.strictObject({
    engine: z.enum(['beamer', 'typst']),
    latexCompiler: z.enum(['pdflatex', 'xelatex', 'lualatex']).optional(),
    toolchainVersion: z.string().optional(),
    typstVersion: z.string().optional(),
    texPackagesPinned: z.literal(false),
  }).optional(),
  files: z.array(partSchema).min(1).max(MAX_FILES - 1),
});
type Part = z.infer<typeof partSchema>;
export type PosManifest = z.infer<typeof manifestSchema>;
type PosCode = 'POS_PATH' | 'POS_LIMIT' | 'POS_INVALID' | 'POS_VERSION' | 'POS_CONFLICT';

export class PosError extends Error {
  constructor(readonly code: PosCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'PosError';
  }
}

const openDescriptor = promisify(openFd);
const closeDescriptor = promisify(close);
const statDescriptor = promisify(fstat);
const readFlags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const utf8 = new TextDecoder('utf-8', { fatal: true });

function nodeCode(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

function safeName(path: string) {
  try {
    if (Buffer.byteLength(path) > 1024 || path.split('/').length > 32) {
      throw new Error('Path is too long or too deeply nested.');
    }
    if (path.includes('\ufffd') || normalizeProjectPath(path) !== path ||
      path.split('/').some((part) => Buffer.byteLength(part) > 255 || part !== part.normalize('NFC'))) {
      throw new Error('Path is not portable NFC Unicode.');
    }
  } catch (error) {
    throw new PosError('POS_PATH', `Unsafe package path: ${JSON.stringify(path)}.`, error);
  }
}

function skipPart(path: string, file: boolean) {
  const lower = path.toLowerCase();
  const segments = lower.split('/');
  const leaf = segments.at(-1) ?? '';
  return segments.some((part) => [
    '.git', '.hg', '.svn', 'node_modules', '__pycache__', '.cache', '.venv', 'venv',
    '.pytest_cache', '.mypy_cache', '.slideforge', '.paper-os', '.ds_store',
  ].includes(part) || part === '.env' || part.startsWith('.env.')) ||
    /^slides\/[^/]+\/build(?:\/|$)/.test(lower) ||
    /^(?:build|dist|previews)(?:\/|$)/.test(lower) ||
    (file && (leaf.endsWith('.pos') || leaf.endsWith('.pyc') || leaf.endsWith('.tmp')));
}

class Names {
  private readonly names = new Map<string, { path: string; file: boolean }>();

  add(path: string) {
    safeName(path);
    const parts = path.split('/');
    for (let index = 1; index <= parts.length; index++) {
      const segment = parts.slice(0, index).join('/');
      const file = index === parts.length;
      const key = segment.toUpperCase().normalize('NFC');
      const previous = this.names.get(key);
      if (previous && (previous.file || file || previous.path !== segment)) {
        throw new PosError('POS_PATH', `Duplicate or conflicting package path: ${JSON.stringify(path)}.`);
      }
      this.names.set(key, { path: segment, file });
    }
  }
}

function checkSize(count: number, total: number, size: number) {
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE || total > MAX_TOTAL || count > MAX_FILES) {
    throw new PosError('POS_LIMIT', 'The document exceeds the package size or file-count limits.');
  }
}

async function fileDigest(fd: number, path: string, maxBytes: number, size: number) {
  const hash = createHash('sha256');
  let length = 0;
  for await (const chunk of createReadStream(path, { fd, autoClose: false, start: 0 })) {
    length += chunk.length;
    if (length > maxBytes || length > size) throw new PosError('POS_LIMIT', 'A file grew beyond its package size limit.');
    hash.update(chunk);
  }
  if (length !== size) throw new PosError('POS_CONFLICT', 'A file changed while it was being read.');
  return hash.digest('hex');
}

async function portableFile(path: string) {
  const status = await lstat(path);
  if (!status.isFile()) {
    throw new PosError('POS_PATH', 'Only regular files without symbolic links can be packaged.');
  }
  const handle = await open(path, readFlags);
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || status.dev !== opened.dev || status.ino !== opened.ino) {
      throw new PosError('POS_CONFLICT', 'A file was replaced while it was being opened.');
    }
    return { handle, size: opened.size };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function inventory(workspace: string): Promise<Part[]> {
  const files: Part[] = [];
  const names = new Names();
  names.add(MANIFEST);
  let bytes = 0;
  let visited = 0;
  async function walk(prefix: string): Promise<void> {
    for (const entry of await readdir(join(workspace, prefix), { withFileTypes: true })) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (skipPart(path, !entry.isDirectory())) continue;
      if (++visited > MAX_FILES * 2) throw new PosError('POS_LIMIT', 'The project has too many filesystem entries.');
      safeName(path);
      if (entry.isDirectory()) {
        await walk(path);
      } else {
        names.add(path);
        const full = join(workspace, path);
        const { handle, size } = await portableFile(full);
        try {
          bytes += size;
          checkSize(files.length + 2, bytes, size);
          files.push({ path, size, sha256: await fileDigest(handle.fd, full, MAX_FILE, size) });
        } finally {
          await handle.close();
        }
      }
    }
  }
  await walk('');
  return ordered(files);
}

function ordered(parts: readonly Part[]) {
  return [...parts].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

export function manifestFingerprint(manifest: PosManifest) {
  return createHash('sha256').update(JSON.stringify(ordered(manifest.files))).digest('hex');
}

export async function projectFingerprint(workspace: string) {
  return createHash('sha256').update(JSON.stringify(await inventory(await realpath(workspace)))).digest('hex');
}

async function textFile(workspace: string, path: string, files: Map<string, Part>, limit = MAX_SOURCE) {
  const part = files.get(path);
  if (!part) throw new PosError('POS_INVALID', `Missing required project file: ${path}.`);
  if (part.size > limit) throw new PosError('POS_LIMIT', `Project text file exceeds its size limit: ${path}.`);
  const { handle, size } = await portableFile(join(workspace, path));
  try {
    if (size !== part.size) throw new PosError('POS_CONFLICT', 'A project source changed during package validation.');
    const bytes = Buffer.allocUnsafe(size);
    for (let offset = 0; offset < size;) {
      const { bytesRead } = await handle.read(bytes, offset, size - offset, offset);
      if (bytesRead === 0) throw new PosError('POS_CONFLICT', 'A project source changed during package validation.');
      offset += bytesRead;
    }
    const text = utf8.decode(bytes);
    if (text.includes('\0')) throw new Error('Text contains a NUL byte.');
    return text;
  } catch (error) {
    if (error instanceof PosError) throw error;
    throw new PosError('POS_INVALID', `Invalid UTF-8 project text: ${path}.`, error);
  } finally {
    await handle.close();
  }
}

async function validateProject(workspace: string, parts: Part[]) {
  const files = new Map(parts.map((part) => [part.path, part]));
  const lowerFiles = new Set(parts.map(({ path }) => path.toLowerCase()));
  const warnings = new Set<string>();
  try {
    const project = parseManifest(await textFile(workspace, ROOT, files, MAX_MANIFEST));
    const sources = new Set(Object.keys(getEngine(deckEngine(project)).templateFiles));
    for (const id of project.slides) {
      const path = `slides/${id}`;
      const slide = parseSlideMetadata(await textFile(workspace, `${path}/slide.json`, files, MAX_MANIFEST), id);
      if (slide.type === 'text') {
        sources.add(`${path}/${slide.source}`);
        if (slide.override) sources.add(`${path}/${slide.override}`);
      } else if (slide.type === 'interactive') {
        sources.add(`${path}/${slide.script}`);
        const fallbackPath = `${path}/${slide.fallback}`;
        const fallbackPart = files.get(fallbackPath);
        if (!fallbackPart || fallbackPart.size < 8 || fallbackPart.size > 16 * MiB) {
          throw new PosError('POS_INVALID', `Interactive slide fallback is missing: ${path}/${slide.fallback}`);
        }
        const { handle } = await portableFile(join(workspace, fallbackPath));
        try {
          const signature = Buffer.alloc(8);
          const { bytesRead } = await handle.read(signature, 0, signature.length, 0);
          if (bytesRead !== signature.length ||
            !signature.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
            throw new PosError('POS_INVALID', `Interactive slide fallback is not a PNG image: ${fallbackPath}`);
          }
        } finally {
          await handle.close();
        }
      } else if (!isImportedVideoSlide(slide)) {
        sources.add(`${path}/${slide.scene}`);
      } else {
        for (const asset of [slide.media, slide.poster]) {
          if (!files.has(asset)) {
            throw new PosError(
              'POS_INVALID',
              `Imported video asset is missing: ${asset}`,
            );
          }
        }
      }
    }
    for (const { path } of parts) {
      if (['.tex', '.typ', '.py'].includes(extname(path).toLowerCase())) sources.add(path);
    }
    for (const path of sources) {
      const source = await textFile(workspace, path, files);
      if (extname(path).toLowerCase() === '.tex') {
        const withoutComments = source.replace(/(?<!\\)%[^\r\n]*/g, '');
        for (const reference of withoutComments.matchAll(/\\(?:includegraphics\*?|input)\s*(?:\[[^\]\r\n]*\]\s*)?\{(assets\/[^{}\\#\r\n]+)\}/g)) {
          const asset = reference[1]?.trim();
          if (!asset) continue;
          const extensions = reference[0].startsWith('\\input') ? ['.tex'] : ['.pdf', '.png', '.jpg', '.jpeg', '.eps'];
          if (!files.has(asset) && (extname(asset) || !extensions.some((extension) => lowerFiles.has(`${asset.toLowerCase()}${extension}`))) &&
            asset.length <= 1024 && warnings.size < 32) {
            warnings.add(`Missing local asset ${asset}, referenced by ${path}.`);
          }
        }
      }
    }
    return { project, warnings: [...warnings] };
  } catch (error) {
    if (error instanceof PosError) throw error;
    throw new PosError('POS_INVALID', `Invalid directory project: ${error instanceof Error ? error.message : 'invalid metadata'}`, error);
  }
}

function readManifest(bytes: Buffer) {
  const value: unknown = JSON.parse(utf8.decode(bytes));
  if (typeof value === 'object' && value !== null && 'format' in value && value.format === FORMAT &&
    'version' in value && Number.isInteger(value.version) && value.version !== 1) {
    throw new PosError('POS_VERSION', `Kernova Slides does not support package version ${String(value.version)}.`);
  }
  const manifest = manifestSchema.safeParse(value);
  if (!manifest.success || Date.parse(manifest.data.updatedAt) < Date.parse(manifest.data.createdAt)) {
    throw new PosError('POS_INVALID', 'The document manifest is not valid Kernova Slides package metadata.');
  }
  const names = new Names();
  names.add(MANIFEST);
  for (const { path } of manifest.data.files) names.add(path);
  return manifest.data;
}

async function openArchive(path: string) {
  const before = await lstat(path);
  if (!before.isFile()) throw new PosError('POS_PATH', 'Choose a regular .pos file, not a link or special file.');
  if (before.size > MAX_ARCHIVE) throw new PosError('POS_LIMIT', 'The ZIP container exceeds the document size limit.');
  const fd = await openDescriptor(path, readFlags);
  let archive: yauzl.ZipFile | undefined;
  try {
    const stat = await statDescriptor(fd);
    if (!stat.isFile() || before.dev !== stat.dev || before.ino !== stat.ino || before.size !== stat.size) {
      throw new PosError('POS_CONFLICT', 'The document changed while it was being opened.');
    }
    archive = await yauzl.fromFdPromise(fd, { lazyEntries: true, autoClose: false, strictFileNames: true });
    return { archive, fd, stat };
  } finally {
    if (!archive) await closeDescriptor(fd);
  }
}

async function extract(archive: yauzl.ZipFile, workspace: string) {
  if (archive.entryCount > MAX_FILES) throw new PosError('POS_LIMIT', 'The document contains too many ZIP entries.');
  const names = new Names();
  const files: Part[] = [];
  let expanded = 0;
  let manifest: PosManifest | undefined;
  for await (const entry of archive.eachEntry()) {
    const path = entry.fileName;
    names.add(path);
    const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
    const flags = entry.generalPurposeBitFlag;
    if ((mode !== 0 && mode !== 0o100000) || (entry.externalFileAttributes & 0x18) ||
      (flags & ~0x80e) || !entry.canDecodeFileData() ||
      entry.extraFields.some(({ id }) => id === 0x7075) || skipPart(path, true)) {
      throw new PosError('POS_INVALID', `Unsupported archive entry: ${JSON.stringify(path)}.`);
    }
    if (flags & 0x800) {
      if (utf8.decode(entry.fileNameRaw) !== path) throw new PosError('POS_PATH', 'Invalid UTF-8 archive filename.');
    } else if (entry.fileNameRaw.some((byte) => byte > 0x7f)) {
      throw new PosError('POS_PATH', 'Non-ASCII archive filenames must declare UTF-8 encoding.');
    }
    const local = await archive.readLocalFileHeaderPromise(entry);
    if (!local.fileName.equals(entry.fileNameRaw) || local.generalPurposeBitFlag !== flags ||
      local.compressionMethod !== entry.compressionMethod ||
      (!(flags & 0x8) && local.crc32 !== entry.crc32)) {
      throw new PosError('POS_INVALID', 'ZIP local and central headers do not match.');
    }
    if (path === MANIFEST && entry.uncompressedSize > MAX_MANIFEST) {
      throw new PosError('POS_LIMIT', 'The package manifest exceeds its size limit.');
    }
    expanded += entry.uncompressedSize;
    checkSize(archive.entryCount, expanded, entry.uncompressedSize);
    if (path === MANIFEST) {
      const stream = await archive.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > MAX_MANIFEST) throw new PosError('POS_LIMIT', 'The package manifest exceeds its size limit.');
        chunks.push(chunk);
      }
      manifest = readManifest(Buffer.concat(chunks));
    } else {
      const target = join(workspace, path);
      const sha = createHash('sha256');
      let size = 0;
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length;
          if (size > entry.uncompressedSize) {
            callback(new PosError('POS_LIMIT', 'A ZIP entry expanded beyond its declared size.'));
            return;
          }
          sha.update(chunk);
          callback(null, chunk);
        },
      });
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      await pipeline(
        await archive.openReadStreamPromise(entry),
        meter,
        createWriteStream(target, { flags: 'wx', mode: 0o600 }),
      );
      files.push({ path, size, sha256: sha.digest('hex') });
    }
  }
  if (!manifest || JSON.stringify(ordered(manifest.files)) !== JSON.stringify(ordered(files))) {
    throw new PosError('POS_INVALID', 'The package file inventory or SHA-256 hashes do not match the ZIP contents.');
  }
  const { project, warnings } = await validateProject(workspace, files);
  if (project.title !== manifest.title) throw new PosError('POS_INVALID', 'The package and project titles do not match.');
  return { manifest, warnings };
}

export async function openPos(path: string, workspace: string) {
  if (!(await lstat(workspace)).isDirectory() || (await readdir(workspace)).length) {
    throw new PosError('POS_PATH', 'Package extraction requires an empty workspace directory.');
  }
  try {
    const { archive, fd, stat } = await openArchive(path);
    try {
      const result = await extract(archive, await realpath(workspace));
      const archiveHash = await fileDigest(fd, path, MAX_ARCHIVE, stat.size);
      const after = await statDescriptor(fd);
      if (stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs) {
        throw new PosError('POS_CONFLICT', 'The document changed while it was being opened.');
      }
      return { ...result, archiveHash };
    } finally {
      const closed = new Promise<void>((done) => archive.once('close', done));
      archive.close();
      await closed;
    }
  } catch (error) {
    if (error instanceof PosError || nodeCode(error) === 'ENOENT') throw error;
    throw new PosError('POS_INVALID', 'Cannot read this .pos document. Its ZIP container or contents are invalid.', error);
  }
}

async function writePackage(temp: string, workspace: string, manifest: PosManifest) {
  const metadata = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  if (metadata.length > MAX_MANIFEST) throw new PosError('POS_LIMIT', 'The generated manifest exceeds its size limit.');
  const zip = new yazl.ZipFile();
  const stream = createWriteStream(temp, { flags: 'wx', mode: 0o600 });
  zip.on('error', (error: Error) => stream.destroy(error));
  const written = pipeline(zip.outputStream, stream);
  zip.addBuffer(metadata, MANIFEST, { mode: 0o100600 });
  for (const { path, size } of manifest.files) {
    zip.addReadStreamLazy(path, { mode: 0o100600, size }, (callback) => {
      const full = join(workspace, path);
      void portableFile(full).then(({ handle }) => {
        callback(null, handle.createReadStream());
      }, (error: unknown) => stream.destroy(error instanceof Error ? error : new Error(String(error))));
    });
  }
  zip.end();
  await written;
  const handle = await open(temp, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function replaced(path: string, expected: string) {
  try {
    const { handle, size } = await portableFile(path);
    try {
      return size > MAX_ARCHIVE || await fileDigest(handle.fd, path, MAX_ARCHIVE, size) !== expected;
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (nodeCode(error) === 'ENOENT' || error instanceof PosError) return true;
    throw error;
  }
}

export async function savePos(
  workspace: string,
  path: string,
  options?: { previous: PosManifest; expectedArchiveHash: string },
) {
  workspace = await realpath(workspace);
  path = resolve(path);
  if (extname(path).toLowerCase() !== '.pos') throw new PosError('POS_PATH', 'Choose a destination ending in .pos.');
  const files = await inventory(workspace);
  const { project } = await validateProject(workspace, files);
  const previous = options?.previous;
  const engine = deckEngine(project);
  const toolchainVersion = await managedToolchainVersion();
  const now = new Date().toISOString();
  const manifest: PosManifest = {
    format: FORMAT,
    version: 1,
    id: previous?.id ?? randomUUID(),
    title: project.title,
    createdAt: previous?.createdAt ?? now,
    updatedAt: previous && Date.parse(previous.updatedAt) > Date.parse(now) ? previous.updatedAt : now,
    relationships: { project: ROOT },
    toolchain: { latex: 'beamer', python: '3', manim: 'community' },
    buildLock: {
      engine,
      ...(engine === 'beamer' ? { latexCompiler: latexCompiler(project) } : { typstVersion: TYPST_VERSION }),
      ...(toolchainVersion ? { toolchainVersion } : {}),
      texPackagesPinned: false,
    },
    files,
  };
  const tempDirectory = await mkdtemp(join(dirname(path), '.paper-pos-'));
  const temp = join(tempDirectory, 'document.pos');
  try {
    await writePackage(temp, workspace, manifest);
    const verification = await mkdtemp(join(tmpdir(), 'paper-pos-verify-'));
    let verified;
    try {
      verified = await openPos(temp, verification);
    } finally {
      await rm(verification, { recursive: true, force: true });
    }
    if (options) {
      if (await replaced(path, options.expectedArchiveHash)) {
        throw new PosError('POS_CONFLICT', 'The original document changed outside Kernova Slides. Save As to a new path.');
      }
      await rename(temp, path);
    } else {
      try {
        await link(temp, path);
      } catch (error) {
        if (nodeCode(error) === 'EEXIST') {
          throw new PosError('POS_CONFLICT', 'A document already exists at that path. Choose a new Save As path.', error);
        }
        if (['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV'].includes(nodeCode(error) ?? '')) {
          throw new PosError('POS_PATH', 'This destination does not support atomic package creation. Save to a local drive that supports hard links, then copy the document.', error);
        }
        throw error;
      }
    }
    return verified;
  } finally {
    await rm(tempDirectory, { recursive: true, force: true });
  }
}
