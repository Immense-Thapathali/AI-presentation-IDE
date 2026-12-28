import { ApiClientError } from './client'

const signatures: Record<string, number[]> = {
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  jpg: [0xff, 0xd8, 0xff],
  pdf: [0x25, 0x50, 0x44, 0x46, 0x2d],
  webm: [0x1a, 0x45, 0xdf, 0xa3],
}

export async function mockAssetPath(file: File) {
  const video = /^video\/(?:mp4|webm)$/i.test(file.type)
  if (file.size > (video ? 64 : 8) * 1024 * 1024) {
    throw new ApiClientError(
      'REQUEST_TOO_LARGE',
      `The maximum ${video ? 'video' : 'asset'} size is ${video ? 64 : 8} MiB.`,
    )
  }
  const filename = file.name
  if (
    !filename ||
    filename.length > 255 ||
    /[/\\\0]/.test(filename) ||
    /^[a-z]:/i.test(filename) ||
    filename === '.' ||
    filename === '..'
  ) {
    throw new ApiClientError(
      'INVALID_PATH',
      'Choose a single filename, not a path.',
    )
  }
  const match = /^(.*)\.(png|jpe?g|pdf|mp4|webm)$/is.exec(filename)
  const extension = match?.[2]?.toLowerCase()
  const signature = signatures[extension === 'jpeg' ? 'jpg' : (extension ?? '')]
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const expectedMime = (
    {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      pdf: 'application/pdf',
      mp4: 'video/mp4',
      webm: 'video/webm',
    } as Record<string, string>
  )[extension ?? '']
  const signatureMatches =
    extension === 'mp4'
      ? String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp'
      : Boolean(signature?.every((byte, index) => bytes[index] === byte))
  if (!expectedMime || file.type !== expectedMime || !signatureMatches) {
    throw new ApiClientError(
      'ASSET_INVALID',
      'Choose an image, PDF, MP4 or WebM whose extension and MIME type match its contents.',
    )
  }
  let stem =
    (match?.[1] ?? '')
      .normalize('NFKD')
      .replace(/\p{Mark}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 100)
      .replace(/-$/, '') || (video ? 'video' : 'image')
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(stem)) stem = `image-${stem}`
  return `assets/${stem}.${extension}`
}
