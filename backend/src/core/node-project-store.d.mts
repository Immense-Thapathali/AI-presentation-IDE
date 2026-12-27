import type { ProjectStore } from './project-store.js';

export class NodeProjectStore implements ProjectStore {
  private constructor();

  static open(
    rootDirectory: string,
    options?: {
      createIfMissing?: boolean;
      beforeAtomicRename?: (temporaryPath: string, targetPath: string) => Promise<void>;
    },
  ): Promise<NodeProjectStore>;

  readText(path: string): Promise<string>;
  readBinary(path: string): Promise<Uint8Array>;
  fileSize(path: string): Promise<number>;
  resolveExistingFilePath(path: string): Promise<string>;
  writeTextAtomic(path: string, contents: string): Promise<void>;
  writeBinaryAtomic(path: string, contents: Uint8Array, options?: { createOnly?: boolean }): Promise<void>;
  exists(path: string): Promise<boolean>;
  listFiles(directory?: string, limit?: number, excludeName?: (name: string) => boolean): Promise<string[]>;
  removeFile(path: string): Promise<void>;
  removeEmptyDirectory(directory: string): Promise<void>;
  removeDirectory(directory: string): Promise<void>;
}
