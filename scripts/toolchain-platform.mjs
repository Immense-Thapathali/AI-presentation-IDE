import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import pins from '../toolchain/versions.json' with { type: 'json' };

export const windows = process.platform === 'win32';
const mac = process.platform === 'darwin';
export const key = `${windows ? 'windows' : mac ? 'macos' : process.platform}-${process.arch}`;
const target = pins.platforms[key];
if (!target) throw new Error(`Unsupported managed toolchain: ${key}. Supported: ${Object.keys(pins.platforms).join(', ')}.`);

export const versions = {
  ...pins,
  ...target,
  platform: `${process.platform}-${process.arch}`,
  uv: { ...pins.uv, ...target.uv },
  tinyTeX: { ...pins.tinyTeX, ...target.tinyTeX },
  typst: { ...pins.typst, ...target.typst },
};

const data = windows ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  : mac ? path.join(os.homedir(), 'Library', 'Application Support')
  : process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
const currentRoot = path.join(data, 'Kernova Slides', 'toolchains', key, versions.toolchainVersion);
const legacyRoot = path.join(data, 'SlideForge', 'toolchains', key, versions.toolchainVersion);
export const toolchainRoot = path.resolve(process.env.SLIDEFORGE_TOOLCHAIN_HOME ||
  (existsSync(path.join(legacyRoot, 'manifest.json')) && !existsSync(path.join(currentRoot, 'manifest.json'))
    ? legacyRoot
    : currentRoot));
