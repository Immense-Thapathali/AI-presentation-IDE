import { randomUUID } from 'node:crypto';
import { ProjectError } from '../core/errors.js';
import { normalizeProjectPath, validateSlideId } from '../core/path-safety.js';
import type { ProjectStore } from '../core/project-store.js';

const CHECKPOINT_DIRECTORY = '.slideforge/checkpoints';
const MAX_CHECKPOINTS = 100;
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const CHECKPOINT_FILE_LIMIT = 48 * 1024 * 1024;
const CHECKPOINT_ID = /^[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface CheckpointFile {
  path: string;
  content: string | null;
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
    let totalBytes = 0;
    for (const path of [...paths].sort()) {
      if (!(await this.store.exists(path))) {
        files.push({ path, content: null });
        continue;
      }
      const size = await this.store.fileSize(path);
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
      totalBytes,
    };
    await this.store.writeTextAtomic(
      `${CHECKPOINT_DIRECTORY}/${id}.json`,
      JSON.stringify(checkpoint),
    );
    await this.prune();
    return summary(checkpoint);
  }

  async list(limit = 50): Promise<CheckpointSummary[]> {
    if (!(await this.store.exists(CHECKPOINT_DIRECTORY))) return [];
    const files = (await this.store.listFiles(CHECKPOINT_DIRECTORY))
      .filter((path) => /^[0-9]{13}-[0-9a-f-]{36}\.json$/.test(path))
      .sort()
      .reverse()
      .slice(0, Math.min(limit, MAX_CHECKPOINTS));
    const checkpoints: CheckpointSummary[] = [];
    for (const file of files) {
      const id = file.slice(0, -'.json'.length);
      checkpoints.push(summary(await this.read(id)));
    }
    return checkpoints;
  }

  async restore(id: string): Promise<{ restored: CheckpointSummary; safetyCheckpoint: string }> {
    const checkpoint = await this.read(id);
    const paths = checkpoint.files.map((file) => safeFilePath(file.path));
    const safety = await this.create(
      `before_restore:${checkpoint.operation}`,
      paths,
      checkpoint.replaceDirectories,
    );

    for (const directory of checkpoint.replaceDirectories) {
      if (await this.store.exists(directory)) await this.store.removeDirectory(directory);
    }
    for (const file of checkpoint.files) {
      const path = safeFilePath(file.path);
      if (file.content === null) {
        if (await this.store.exists(path)) await this.store.removeFile(path);
        continue;
      }
      const bytes = Buffer.from(file.content, 'base64');
      if (bytes.toString('base64') !== file.content || bytes.byteLength > MAX_FILE_BYTES) {
        throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint contains invalid or oversized file data.');
      }
      await this.store.writeBinaryAtomic(path, bytes);
    }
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
      if (!file || typeof file !== 'object' || typeof file.path !== 'string' ||
        !(file.content === null || typeof file.content === 'string')) {
        throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint contains an invalid file record.');
      }
      const content = file.content;
      if (content !== null) {
        const bytes = Buffer.from(content, 'base64');
        if (bytes.toString('base64') !== content || bytes.byteLength > MAX_FILE_BYTES) {
          throw new ProjectError('INVALID_CHECKPOINT', 'The checkpoint contains invalid or oversized file data.');
        }
      }
      return { path: safeFilePath(file.path), content };
    });
    const replaceDirectories = value.replaceDirectories.map(safeSlideDirectory);
    if (
      new Set(files.map((file) => file.path)).size !== files.length ||
      new Set(replaceDirectories).size !== replaceDirectories.length ||
      files.reduce((sum, file) => sum + (file.content === null ? 0 : Buffer.byteLength(file.content, 'base64')), 0) > MAX_TOTAL_BYTES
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
    const allFiles = (await this.store.listFiles(CHECKPOINT_DIRECTORY))
      .filter((path) => /^[0-9]{13}-[0-9a-f-]{36}\.json$/.test(path))
      .sort()
      .reverse();
    for (const old of allFiles.slice(MAX_CHECKPOINTS)) {
      await this.store.removeFile(`${CHECKPOINT_DIRECTORY}/${old}`);
    }
  }
}
