import mockPdf from '../../assets/mock/mock-slide.pdf?url'
import mockVideo from '../../assets/mock/mock-slide.mp4?url'
import mockPoster from '../../assets/mock/poster.png?url'
import type { BuildMetadata, SlideType, VideoQuality } from '../../api'

export type ArtifactResolver = (slideId: string, file: string) => string

type BuildDetails = { mock: boolean; version: string }

export type BuildOutput = BuildDetails &
  (
    | { type: 'text'; file: 'slide.pdf'; pageCount: number }
    | {
        type: 'video'
        file: `scene.${VideoQuality}.mp4`
        quality: VideoQuality
      }
  )

export type BuildCheck = BuildOutput | 'unavailable' | null

export function resolveBuildOutput(
  type: SlideType,
  metadata: BuildMetadata | null,
): BuildOutput | null {
  if (!metadata) return null
  const { builderMode, builtAt, inputHash, pageCount, quality } = metadata
  const details = {
    mock: builderMode === 'mock',
    version: `${builderMode}:${builtAt}:${inputHash}:${quality ?? ''}`,
  }
  if (type === 'text' && pageCount !== null && pageCount > 0) {
    return { ...details, type, file: 'slide.pdf', pageCount }
  }
  if (type === 'video' && (quality === 'low' || quality === 'high')) {
    return { ...details, type, file: `scene.${quality}.mp4`, quality }
  }
  return null
}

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
