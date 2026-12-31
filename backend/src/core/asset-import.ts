import { ProjectError } from './errors.js';
import { normalizeProjectPath } from './path-safety.js';
import type { ProjectStore } from './project-store.js';

export const MAX_ASSET_BYTES = 8 * 1024 * 1024;
export const MAX_VIDEO_ASSET_BYTES = 64 * 1024 * 1024;
export const MAX_ASSET_UPLOAD_BYTES = MAX_VIDEO_ASSET_BYTES;

const signatures = {
  png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  jpg: Buffer.from([0xff, 0xd8, 0xff]),
  pdf: Buffer.from('%PDF-'),
  webm: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
};

export function isBinaryAssetPath(path: string) {
  return path.toLowerCase().startsWith('assets/') && /\.(?:png|jpe?g|pdf|mp4|webm)$/i.test(path);
}

export async function importAsset(
  store: ProjectStore,
  filename: string,
  bytes: Buffer,
  mimeType?: string,
) {
  if (!filename || filename.length > 255 || /[/\\\0]/.test(filename) ||
      /^[a-z]:/i.test(filename) || filename === '.' || filename === '..') {
    throw new ProjectError('INVALID_PATH', 'Choose a single filename, not a path.');
  }
  const match = /^(.*)\.(png|jpe?g|pdf|mp4|webm)$/is.exec(filename);
  const extension = match?.[2]?.toLowerCase();
  const format = extension === 'jpeg' ? 'jpg' : extension === 'mp4' ? 'mp4' : extension;
  const expectedMime = ({
    png: 'image/png',
    jpg: 'image/jpeg',
    pdf: 'application/pdf',
    mp4: 'video/mp4',
    webm: 'video/webm',
  } as const)[format as 'png' | 'jpg' | 'pdf' | 'mp4' | 'webm'];
  const isMp4 = format === 'mp4' && bytes.length >= 12 &&
    bytes.subarray(4, 8).toString('ascii') === 'ftyp';
  const signature = signatures[format as keyof typeof signatures];
  const matchesSignature = Boolean(signature && bytes.subarray(0, signature.length).equals(signature));
  const isVideo = format === 'mp4' || format === 'webm';
  if (bytes.length > (isVideo ? MAX_VIDEO_ASSET_BYTES : MAX_ASSET_BYTES)) {
    throw new ProjectError('ASSET_TOO_LARGE', `Assets exceed the ${isVideo ? '64' : '8'} MiB upload limit.`);
  }
  if (
    !expectedMime ||
    (isVideo && mimeType !== expectedMime) ||
    (mimeType !== undefined && mimeType !== expectedMime) ||
    !(isMp4 || matchesSignature)
  ) {
    throw new ProjectError(
      'ASSET_INVALID',
      isVideo
        ? 'Choose an MP4 or WebM file whose extension, MIME type and contents match; videos are limited to 64 MiB.'
        : 'Choose a PNG, JPEG or PDF whose extension, MIME type and contents match; assets are limited to 8 MiB.',
    );
  }
  let stem = (match?.[1] ?? '').normalize('NFKD').replace(/\p{Mark}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 100).replace(/-$/, '') || (isVideo ? 'video' : 'image');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(stem)) stem = `image-${stem}`;
  const path = normalizeProjectPath(`assets/${stem}.${extension}`);
  await store.writeBinaryAtomic(path, bytes, { createOnly: true });
  return { path };
}
