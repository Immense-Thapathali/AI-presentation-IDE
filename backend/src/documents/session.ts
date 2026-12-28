import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  manifestFingerprint,
  openPos,
  PosError,
  projectFingerprint,
  savePos,
} from './pos.js';

export function isPosPath(path: string): boolean {
  return extname(path).toLowerCase() === '.pos';
}

export async function inspectOrUnpackPos(source: string, target?: string) {
  const workspace = target ? resolve(target) : await mkdtemp(join(tmpdir(), 'paper-slides-inspect-'));
  if (target) await mkdir(workspace, { mode: 0o700 });
  let keep = false;
  try {
    const opened = await openPos(resolve(source), workspace);
    keep = target !== undefined;
    return opened;
  } finally {
    if (!keep) await rm(workspace, { recursive: true, force: true });
  }
}

type PackageIdentity = Awaited<ReturnType<typeof openPos>> & { path: string };

export interface DocumentState {
  workspace: string;
  package: PackageIdentity | null;
}

export class DocumentSessions {
  private workspaces = new Set<string>();
  private pending = Promise.resolve();

  serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }

  async open(path: string): Promise<DocumentState> {
    if (!isPosPath(path)) return { workspace: resolve(path), package: null };
    if (this.workspaces.size >= 16) {
      throw new PosError('POS_LIMIT', 'This session has opened 16 packages. Restart Kernova Slides before opening another.');
    }
    const absolute = resolve(path);
    const source = join(await realpath(dirname(absolute)), basename(absolute));
    const workspace = await mkdtemp(join(tmpdir(), 'paper-slides-'));
    this.workspaces.add(workspace);
    try {
      return { workspace, package: { path: source, ...await openPos(source, workspace) } };
    } catch (error) {
      await this.discard(workspace);
      throw error;
    }
  }

  async discard(workspace: string): Promise<void> {
    if (!this.workspaces.has(workspace)) return;
    await rm(workspace, { force: true, recursive: true });
    this.workspaces.delete(workspace);
  }

  async status(document: DocumentState) {
    const current = document.package;
    return {
      path: current?.path ?? null,
      id: current?.manifest.id ?? null,
      dirty: current !== null &&
        await projectFingerprint(document.workspace) !== manifestFingerprint(current.manifest),
      ...(current?.warnings.length ? { warnings: current.warnings } : {}),
    };
  }

  async save(document: DocumentState, path?: string) {
    const current = document.package;
    const destination = path ?? current?.path;
    if (!destination || !isPosPath(destination)) {
      throw new PosError('POS_PATH', 'Choose a destination ending in .pos.');
    }
    const target = join(await realpath(dirname(resolve(destination))), basename(destination));
    for (const workspace of this.workspaces) {
      const within = relative(await realpath(workspace), target);
      if (within === '' || (!isAbsolute(within) && within !== '..' && !within.startsWith(`..${sep}`))) {
        throw new PosError('POS_PATH', 'Save the package outside the temporary document workspace.');
      }
    }
    const attached = current && target === current.path ? current : null;
    if (path !== undefined && attached) {
      throw new PosError('POS_CONFLICT', 'Choose a new Save As path, or use Save to update this document.');
    }
    const saved = await savePos(document.workspace, target, attached ? {
      previous: attached.manifest,
      expectedArchiveHash: attached.archiveHash,
    } : undefined);
    document.package = { path: target, ...saved };
    return this.status(document);
  }

  async close(): Promise<void> {
    await this.pending;
    await Promise.all([...this.workspaces].map((workspace) => this.discard(workspace)));
  }
}
