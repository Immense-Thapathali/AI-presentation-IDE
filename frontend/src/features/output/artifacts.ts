import mockPdf from '../../assets/mock/mock-slide.pdf?url'
import mockVideo from '../../assets/mock/mock-slide.mp4?url'
import mockPoster from '../../assets/mock/poster.png?url'

export type ArtifactResolver = (slideId: string, file: string) => string

export const defaultArtifactUrl: ArtifactResolver = (slideId, file) =>
  `/artifacts/${encodeURIComponent(slideId)}/build/${file}`

export const mockArtifactUrl: ArtifactResolver = (slideId, file) => {
  switch (file) {
    case 'slide.pdf':
      return mockPdf
    case 'scene.low.mp4':
    case 'scene.high.mp4':
      return mockVideo
    case 'poster.png':
      return mockPoster
    default:
      throw new Error(`No mock artifact for ${slideId}/${file}`)
  }
}

/** Appends a cache-busting token so rebuilt output is refetched. */
export function withVersion(url: string, version?: string | number): string {
  if (version === undefined || url.startsWith('data:')) return url
  return `${url}${url.includes('?') ? '&' : '?'}v=${encodeURIComponent(String(version))}`
}
