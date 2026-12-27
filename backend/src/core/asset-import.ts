import { ProjectError } from './errors.js';
import { normalizeProjectPath } from './path-safety.js';
import type { ProjectStore } from './project-store.js';

export const MAX_ASSET_BYTES = 8 * 1024 * 1024;

const signatures = {
  png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  jpg: Buffer.from([0xff, 0xd8, 0xff]),
  pdf: Buffer.from('%PDF-'),
};

export function isBinaryAssetPath(path: string) {
  return path.startsWith('assets/') && /\.(?:png|jpe?g|pdf)$/i.test(path);
}

export async function importAsset(store: ProjectStore, filename: string, bytes: Buffer) {
  if (!filename || filename.length > 255 || /[/\\\0]/.test(filename) ||
      /^[a-z]:/i.test(filename) || filename === '.' || filename === '..') {
    throw new ProjectError('INVALID_PATH', 'Choose a single filename, not a path.');
  }
  const match = /^(.*)\.(png|jpe?g|pdf)$/is.exec(filename);
  const extension = match?.[2]?.toLowerCase();
  const format = extension === 'jpeg' ? 'jpg' : extension;
  const signature = signatures[format as keyof typeof signatures];
  if (!signature || !bytes.subarray(0, signature.length).equals(signature)) {
    throw new ProjectError('ASSET_INVALID', 'Choose a PNG, JPEG or PDF whose extension matches its contents.');
  }
  let stem = (match?.[1] ?? '').normalize('NFKD').replace(/\p{Mark}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 100).replace(/-$/, '') || 'image';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(stem)) stem = `image-${stem}`;
  const path = normalizeProjectPath(`assets/${stem}.${extension}`);
  await store.writeBinaryAtomic(path, bytes, { createOnly: true });
  return { path };
}
