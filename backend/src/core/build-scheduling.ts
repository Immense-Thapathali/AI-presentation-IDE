/**
 * How many slides may compile at once, and which projects may do so.
 *
 * "Created here" is decided by this machine, never by project contents: creating a project in an
 * empty folder records its real path in the user's config directory. Opened `.pos` packages and
 * any other folder build linearly. This only affects speed; trust is a separate approval.
 */
import { availableParallelism, totalmem } from 'node:os';
import { configFile, directoryTrustKey, readUserJson, writeUserJson } from './project-trust.js';

export type Scheduling = 'linear' | 'concurrent';

export interface MachineProfile {
  cores: number;
  memoryGb: number;
}

export function machineProfile(): MachineProfile {
  return { cores: availableParallelism(), memoryGb: Math.round(totalmem() / 2 ** 30 * 10) / 10 };
}

/** Slides of each kind compiled at once by a concurrent "build all". */
export function concurrencyFor({ cores, memoryGb }: MachineProfile): { text: number; video: number } {
  const bounded = (value: number, max: number) => Math.max(1, Math.min(max, Math.floor(value)));
  return {
    // A LaTeX or Typst compile uses one core and rarely more than 1 GB.
    text: bounded(Math.min(cores, memoryGb), 6),
    // Manim renders are much heavier.
    video: bounded(Math.min(cores / 4, memoryGb / 4), 3),
  };
}

const localProjectsFile = () => configFile('local-projects.json', 'KERNOVA_LOCAL_PROJECTS_FILE');

async function readLocalProjects(): Promise<string[]> {
  const value = await readUserJson(localProjectsFile());
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

export async function recordLocalProject(path: string): Promise<void> {
  const key = await directoryTrustKey(path);
  const entries = await readLocalProjects();
  if (entries.includes(key)) return;
  await writeUserJson(localProjectsFile(), [...entries, key]);
}

export async function isLocalProject(path: string): Promise<boolean> {
  return (await readLocalProjects()).includes(await directoryTrustKey(path));
}
