export function imageSource(path: string | null) {
  if (path?.endsWith('.tex')) return 'beamer'
  if (path?.endsWith('.typ')) return 'typst'
  return null
}
