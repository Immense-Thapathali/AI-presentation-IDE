/**
 * Real builds run project code with the user's permissions, so each project needs
 * explicit approval. Approvals live outside projects, where a package cannot ship them.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

function trustFile(): string {
  if (process.env.KERNOVA_TRUST_FILE) return resolve(process.env.KERNOVA_TRUST_FILE);
  const config = (process.platform === 'win32' ? process.env.APPDATA : process.env.XDG_CONFIG_HOME) ||
    join(homedir(), '.config');
  return join(config, 'kernova-slides', 'trusted-projects.json');
}

export async function directoryTrustKey(path: string): Promise<string> {
  return `dir:${await realpath(path)}`;
}

export function packageTrustKey(archiveHash: string): string {
  return `pos:${archiveHash}`;
}

/** Directory approvals follow the path; package approvals follow the exact file contents. */
export async function projectTrustKey(path: string): Promise<string> {
  if (!path.toLowerCase().endsWith('.pos')) return directoryTrustKey(path);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return packageTrustKey(hash.digest('hex'));
}

async function readTrusted(): Promise<string[]> {
  try {
    const value: unknown = JSON.parse(await readFile(trustFile(), 'utf8'));
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

export async function isProjectTrusted(key: string): Promise<boolean> {
  return process.env.KERNOVA_TRUST_ALL_PROJECTS === '1' || (await readTrusted()).includes(key);
}

export async function trustProject(key: string): Promise<void> {
  const entries = await readTrusted();
  if (entries.includes(key)) return;
  const file = trustFile();
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify([...entries, key], null, 2), { mode: 0o600 });
  await rename(temporary, file);
}

/** True when a project the user is about to create holds nothing from someone else. */
export async function isNewOrEmptyDirectory(path: string): Promise<boolean> {
  try {
    return (await readdir(path)).length === 0;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
}
