import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SlideSummary } from '../../api'
import { PreviewPane } from './PreviewPane'

vi.mock('./LazyPdfViewer', () => ({
  LazyPdfViewer: ({
    onPageClick,
    clickHint,
  }: {
    onPageClick?: (point: { page: number; x: number; y: number }) => void
    clickHint?: string
  }) => (
    <button
      title={clickHint}
      onClick={() => onPageClick?.({ page: 2, x: 10, y: 20 })}
    >
      PDF page
    </button>
  ),
}))

describe('click-to-source', () => {
  afterEach(cleanup)

  const text: SlideSummary = { ...slide, id: 'text-slide', type: 'text' }
  const unavailable = [
    { name: 'mock output', mock: true, reason: /mock builds/ },
    { name: 'a Typst deck', engine: 'typst' as const, reason: /Typst/ },
    { name: 'a stale preview', status: 'stale' as const, reason: /Rebuild/ },
  ]
  const open = ({
    mock = false,
    status = 'ready' as SlideSummary['status'],
    engine = 'beamer' as 'beamer' | 'typst',
  } = {}) => {
    const onLocateSource = vi.fn()
    const onNotice = vi.fn()
    render(
      <PreviewPane
        slide={{ ...text, status }}
        output={{
          type: 'text',
          file: 'slide.pdf',
          pageCount: 2,
          mock,
          version: '1',
        }}
        resolveArtifact={(id, file) => `/${id}/${file}`}
        engine={engine}
        onLocateSource={onLocateSource}
        onNotice={onNotice}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'PDF page' }))
    return { onLocateSource, onNotice }
  }

  it('looks up the clicked point of a current real build', () => {
    const { onLocateSource, onNotice } = open()
    expect(onLocateSource).toHaveBeenCalledWith('text-slide', {
      page: 2,
      x: 10,
      y: 20,
    })
    expect(onNotice).not.toHaveBeenCalled()
  })

  it.each(unavailable)(
    'explains instead for $name',
    ({ reason, ...options }) => {
      const { onLocateSource, onNotice } = open(options)
      expect(onLocateSource).not.toHaveBeenCalled()
      expect(onNotice).toHaveBeenCalledWith(expect.stringMatching(reason))
    },
  )
})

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
