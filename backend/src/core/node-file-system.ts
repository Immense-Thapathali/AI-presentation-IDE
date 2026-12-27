import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export async function createTemporaryDirectory(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

export async function ensureTemporaryDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export async function writeTemporaryFile(path: string, contents: Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents, { flag: 'wx' });
}

export async function readTemporaryFile(path: string): Promise<Buffer> {
  return readFile(path);
}

export async function removeTemporaryDirectory(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}

export async function accessPath(path: string): Promise<void> {
  await access(path);
}

export async function resolveRealPath(path: string): Promise<string> {
  return realpath(path);
}

export async function isDirectoryPath(path: string): Promise<boolean> {
  return (await stat(path)).isDirectory();
}

export async function readRegularTextFile(path: string): Promise<string> {
  const stats = await lstat(path);
  if (!stats.isFile()) throw new Error(`Expected a regular file at ${path}.`);
  return readFile(path, 'utf8');
}

export async function readRegularFile(path: string): Promise<Buffer> {
  const stats = await lstat(path);
  if (!stats.isFile()) throw new Error(`Expected a regular file at ${path}.`);
  return readFile(path);
}

export async function listDirectories(path: string): Promise<string[]> {
  return (await readdir(path, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

export async function findTemporaryFiles(path: string, extension: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.name === 'partial_movie_files') continue;
    const entryPath = join(path, entry.name);
    if (entry.isDirectory()) files.push(...await findTemporaryFiles(entryPath, extension));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(extension)) files.push(entryPath);
  }
  return files;
}
