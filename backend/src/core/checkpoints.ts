import { createHash, randomUUID } from 'node:crypto';
import { MAX_VIDEO_ASSET_BYTES } from '../core/asset-import.js';
import { ProjectError } from '../core/errors.js';
import { normalizeProjectPath, validateSlideId } from '../core/path-safety.js';
import type { ProjectStore } from '../core/project-store.js';

const CHECKPOINT_DIRECTORY = '.slideforge/checkpoints';
const MAX_CHECKPOINTS = 100;
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const CHECKPOINT_FILE_LIMIT = 48 * 1024 * 1024;
const MAX_BLOB_TOTAL_BYTES = 4 * MAX_VIDEO_ASSET_BYTES;
const CHECKPOINT_ID = /^[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * `content` is base64, or null when the file did not exist. A large file kept by a
 * restore has `blob` instead, stored beside the checkpoint as `<id>.<index>.bin`.
 */
interface CheckpointFile {
  path: string;
  content?: string | null;
  blob?: { size: number; sha256: string };
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function blobPath(id: string, index: number): string {
  return `${CHECKPOINT_DIRECTORY}/${id}.${index}.bin`;
}

interface StoredCheckpoint {
  id: string;
  createdAt: string;
  operation: string;
  files: CheckpointFile[];
  replaceDirectories: string[];
  totalBytes: number;
}

export interface CheckpointSummary {
  id: string;
  createdAt: string;
  operation: string;
  fileCount: number;
  totalBytes: number;
}

function isReserved(path: string): boolean {
  return path.split('/').some((segment) => {
    const part = segment.toLowerCase();
    return part === '.git' || part === 'node_modules' || part === '.slideforge' || part === 'build';
  });
}

function safeFilePath(path: string): string {
  const normalized = normalizeProjectPath(path);
  if (isReserved(normalized)) {
    throw new ProjectError('INVALID_PATH', 'Checkpoints cannot access generated or internal project files.');
  }
  return normalized;
}

function safeSlideDirectory(path: string): string {
  const normalized = normalizeProjectPath(path);
  const match = /^slides\/([^/]+)$/.exec(normalized);
  if (!match?.[1]) {
    throw new ProjectError('INVALID_PATH', 'Checkpoints can only replace an individual slide directory.');
  }
  return `slides/${validateSlideId(match[1])}`;
}

function summary(checkpoint: StoredCheckpoint): CheckpointSummary {
  return {
    id: checkpoint.id,
    createdAt: checkpoint.createdAt,
    operation: checkpoint.operation,
    fileCount: checkpoint.files.length,
    totalBytes: checkpoint.totalBytes,
  };
}

export class CheckpointService {
  constructor(private readonly store: ProjectStore) {}

  async create(
    operation: string,
    filePaths: string[],
    replaceDirectories: string[] = [],
    { keepLargeFiles = false, prune = true } = {},
  ): Promise<CheckpointSummary> {
    const directories = [...new Set(replaceDirectories.map(safeSlideDirectory))];
    const paths = new Set(filePaths.map(safeFilePath));
    for (const directory of directories) {
      if (await this.store.exists(directory)) {
        for (const relativePath of await this.store.listFiles(directory)) {
          const fullPath = `${directory}/${relativePath}`;
          if (isReserved(fullPath)) continue;
          safeFilePath(fullPath);
          paths.add(fullPath);
        }
      }
    }

    const files: CheckpointFile[] = [];
    const blobs: Array<{ index: number; bytes: Uint8Array }> = [];
    let totalBytes = 0;
    let blobBytes = 0;
    for (const path of [...paths].sort()) {
      if (!(await this.store.exists(path))) {
        files.push({ path, content: null });
        continue;
      }
      const size = await this.store.fileSize(path);
      if (keepLargeFiles && size > MAX_FILE_BYTES && size <= MAX_VIDEO_ASSET_BYTES &&
        blobBytes + size <= MAX_BLOB_TOTAL_BYTES) {
        const bytes = await this.store.readBinary(path);
        blobBytes += bytes.byteLength;
        blobs.push({ index: files.length, bytes });
        files.push({ path, blob: { size: bytes.byteLength, sha256: sha256(bytes) } });
        continue;
      }
      if (size > MAX_FILE_BYTES || totalBytes + size > MAX_TOTAL_BYTES) {
        throw new ProjectError(
          'CHECKPOINT_LIMIT',
          'The change is too large to checkpoint safely; no project files were changed.',
          { details: { path, fileBytes: size, totalBytes, maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: MAX_TOTAL_BYTES } },
        );
      }
      const content = Buffer.from(await this.store.readBinary(path));
      totalBytes += content.byteLength;
      files.push({ path, content: content.toString('base64') });
    }

    const createdAt = new Date().toISOString();
    const id = `${Date.now()}-${randomUUID()}`;
    const checkpoint: StoredCheckpoint = {
      id,
      createdAt,
      operation,
      files,
      replaceDirectories: directories,
      totalBytes: totalBytes + blobBytes,
    };
    for (const { index, bytes } of blobs) {
      await this.store.writeBinaryAtomic(blobPath(id, index), bytes);
    }
    await this.store.writeTextAtomic(
      `${CHECKPOINT_DIRECTORY}/${id}.json`,
      JSON.stringify(checkpoint),
    );
    if (prune) await this.prune();
    return summary(checkpoint);
  }

  async list(limit = 50): Promise<CheckpointSummary[]> {
    if (!(await this.store.exists(CHECKPOINT_DIRECTORY))) return [];
    const files = (await this.store.listFiles(CHECKPOINT_DIRECTORY))
      .filter((path) => /^[0-9]{13}-[0-9a-f-]{36}\.json$/.test(path))
      .sort()
      .reverse();
    const checkpoints: CheckpointSummary[] = [];
    for (const file of files) {
      if (checkpoints.length >= Math.min(limit, MAX_CHECKPOINTS)) break;
      const id = file.slice(0, -'.json'.length);
      try {
        checkpoints.push(summary(await this.read(id)));
      } catch (error) {
        // A damaged record is left out; restoring it by id still reports why.
        if (!(error instanceof ProjectError)) throw error;
      }
    }
    return checkpoints;
  }

  async restore(id: string): Promise<{ restored: CheckpointSummary; safetyCheckpoint: string }> {
    const checkpoint = await this.read(id);
    const paths = checkpoint.files.map((file) => safeFilePath(file.path));
    // Verified before anything changes, so a damaged copy cannot leave a partial restore.
    const blobs = new Map<string, Uint8Array>();
    for (const [index, file] of checkpoint.files.entries()) {
      if (!file.blob) continue;
      const source = blobPath(id, index);
      const bytes = await this.store.exists(source) ? await this.store.readBinary(source) : null;
      if (!bytes || bytes.byteLength !== file.blob.size || sha256(bytes) !== file.blob.sha256) {
        throw new ProjectError('INVALID_CHECKPOINT', 'A stored checkpoint file is missing or damaged.');
      }
      blobs.set(file.path, bytes);
    }
    const safety = await this.create(
      `before_restore:${checkpoint.operation}`,
      paths,
      checkpoint.replaceDirectories,
      { keepLargeFiles: true, prune: false },
    );

    for (const directory of checkpoint.replaceDirectories) {
      if (await this.store.exists(directory)) await this.store.removeDirectory(directory);
    }
    for (const file of checkpoint.files) {
      const path = safeFilePath(file.path);
      const blob = blobs.get(path);
      if (blob) {
        await this.store.writeBinaryAtomic(path, blob);
        continue;
      }
      if (typeof file.content !== 'string') {
        if (await this.store.exists(path)) await this.store.removeFile(path);
        continue;
      }
      await this.store.writeBinaryAtomic(path, Buffer.from(file.content, 'base64'));
    }
    await this.prune();
    return { restored: summary(checkpoint), safetyCheckpoint: safety.id };
  }

  private async read(id: string): Promise<StoredCheckpoint> {
    if (!CHECKPOINT_ID.test(id)) {
      throw new ProjectError('CHECKPOINT_NOT_FOUND', 'The requested checkpoint does not exist.');
    }
    const path = `${CHECKPOINT_DIRECTORY}/${id}.json`;
    if (!(await this.store.exists(path))) {
      throw new ProjectError('CHECKPOINT_NOT_FOUND', 'The requested checkpoint does not exist.');
    }
    const size = await this.store.fileSize(path);
    if (size > CHECKPOINT_FILE_LIMIT) {
      throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint metadata exceeds its size limit.');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await this.store.readText(path));
    } catch {
      throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint metadata is not valid JSON.');
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint metadata has an invalid structure.');
    }
    const value = parsed as Partial<StoredCheckpoint>;
    if (
      value.id !== id ||
      typeof value.createdAt !== 'string' ||
      typeof value.operation !== 'string' ||
      !Array.isArray(value.files) ||
      value.files.length > 10_000 ||
      !Array.isArray(value.replaceDirectories) ||
      typeof value.totalBytes !== 'number'
    ) {
      throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint metadata has an invalid structure.');
    }
    const files = value.files.map((file) => {
      if (!file || typeof file !== 'object' || typeof file.path !== 'string') {
        throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint contains an invalid file record.');
      }
      const { content, blob } = file;
      if (content === undefined && blob && typeof blob.sha256 === 'string' &&
        Number.isInteger(blob.size) && blob.size >= 0 && blob.size <= MAX_VIDEO_ASSET_BYTES) {
        return { path: safeFilePath(file.path), blob: { size: blob.size, sha256: blob.sha256 } };
      }
      if (!(content === null || typeof content === 'string')) {
        throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint contains an invalid file record.');
      }
      if (content !== null) {
        const bytes = Buffer.from(content, 'base64');
        if (bytes.toString('base64') !== content || bytes.byteLength > MAX_FILE_BYTES) {
          throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint contains invalid or oversized file data.');
        }
      }
      return { path: safeFilePath(file.path), content };
    });
    if (!value.replaceDirectories.every((directory) => typeof directory === 'string')) {
      throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint metadata has an invalid structure.');
    }
    const replaceDirectories = value.replaceDirectories.map(safeSlideDirectory);
    if (
      new Set(files.map((file) => file.path)).size !== files.length ||
      new Set(replaceDirectories).size !== replaceDirectories.length ||
      files.reduce((sum, file) => sum + (file.content ? Buffer.byteLength(file.content, 'base64') : 0), 0) > MAX_TOTAL_BYTES ||
      files.reduce((sum, file) => sum + (file.blob?.size ?? 0), 0) > MAX_BLOB_TOTAL_BYTES
    ) {
      throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint contains duplicate or oversized records.');
    }
    return {
      id,
      createdAt: value.createdAt,
      operation: value.operation.slice(0, 128),
      files,
      replaceDirectories,
      totalBytes: value.totalBytes,
    };
  }

  private async prune(): Promise<void> {
    const stored = await this.store.listFiles(CHECKPOINT_DIRECTORY);
    const allFiles = stored
      .filter((path) => /^[0-9]{13}-[0-9a-f-]{36}\.json$/.test(path))
      .sort()
      .reverse();
    for (const old of allFiles.slice(MAX_CHECKPOINTS)) {
      const prefix = old.slice(0, -'json'.length);
      for (const file of stored.filter((path) => path.startsWith(prefix))) {
        await this.store.removeFile(`${CHECKPOINT_DIRECTORY}/${file}`);
      }
    }
  }
}
