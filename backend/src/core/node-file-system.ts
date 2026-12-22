import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export interface TemporaryEntry {
  name: string;
  isDirectory: boolean;
}

export async function createTemporaryDirectory(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

export async function writeTemporaryFile(path: string, contents: Uint8Array): Promise<void> {
  await writeFile(path, contents, { flag: 'wx' });
}

/**
 * Writes a file inside a temporary directory, creating any missing parent
 * directories. Used to mirror the project-relative directory layout that
 * generated LaTeX wrappers expect (for example `template/preamble.tex`).
 */
export async function writeTemporaryFileRecursive(path: string, contents: Uint8Array | string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents, typeof contents === 'string' ? { encoding: 'utf8', flag: 'w' } : { flag: 'w' });
}

export async function makeTemporaryDirectoryRecursive(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export async function readTemporaryFile(path: string): Promise<Buffer> {
  return readFile(path);
}

export async function readTemporaryFileIfExists(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function temporaryFileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function temporaryFileSize(path: string): Promise<number> {
  return (await stat(path)).size;
}

export async function listTemporaryDirectory(path: string): Promise<TemporaryEntry[]> {
  const entries = await readdir(path, { withFileTypes: true });
  return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }));
}

export async function removeTemporaryDirectory(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}
