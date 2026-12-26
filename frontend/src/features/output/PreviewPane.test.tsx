import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SlideSummary } from '../../api'
import { PreviewPane } from './PreviewPane'

const previewCases = [
  { output: 'landscape', size: 'narrow', width: 320, height: 300 },
  { output: 'landscape', size: 'wide', width: 960, height: 600 },
  { output: 'portrait', size: 'narrow', width: 320, height: 300 },
  { output: 'portrait', size: 'wide', width: 960, height: 600 },
  { output: 'high-resolution', size: 'narrow', width: 320, height: 300 },
  { output: 'high-resolution', size: 'wide', width: 960, height: 600 },
] as const

const slide: SlideSummary = {
  id: 'video-slide',
  title: 'Video preview',
  status: 'ready',
  type: 'video',
  depth: 'core',
  pageCount: null,
  verified: true,
}

describe('video preview containment', () => {
  afterEach(cleanup)

  it.each(previewCases)(
    'contains $output output in a $size preview',
    ({ width, height }) => {
      const onVerifyVideo = vi.fn()
      const onRenderVideo = vi.fn()
      const { container } = render(
        <div style={{ width, height }}>
          <PreviewPane
            slide={slide}
            output={{
              type: 'video',
              file: 'scene.low.mp4',
              quality: 'low',
              mock: false,
              version: 'build-1',
            }}
            resolveArtifact={(id, file) => `/${id}/${file}`}
            caption="A caption that remains available beside the video."
            onVerifyVideo={onVerifyVideo}
            onRenderVideo={onRenderVideo}
          />
        </div>,
      )

      const video = container.querySelector('video')
      const viewport = screen.getByTestId('preview-video-viewport')
      expect(video).not.toBeNull()
      expect(video).toHaveAttribute('controls')
      expect(video).toHaveAttribute(
        'src',
        '/video-slide/scene.low.mp4?v=build-1',
      )
      expect(video).toHaveAttribute(
        'poster',
        '/video-slide/poster.png?v=build-1',
      )
      expect(video).toHaveStyle({
        width: '100%',
        height: '100%',
        maxWidth: '100%',
        maxHeight: '100%',
        objectFit: 'contain',
      })
      expect(viewport).toHaveStyle({
        flex: '1 1 0%',
        minHeight: '120px',
        overflow: 'hidden',
      })
      expect(
        screen.getByText('A caption that remains available beside the video.'),
      ).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Unverify' }))
      fireEvent.click(
        screen.getByRole('button', { name: 'Render final quality' }),
      )
      expect(onVerifyVideo).toHaveBeenCalledWith('video-slide', false)
      expect(onRenderVideo).toHaveBeenCalledWith('video-slide', 'high')
    },
  )
})
