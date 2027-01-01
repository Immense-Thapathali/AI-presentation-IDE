import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PresentRoute } from './PresentRoute'
import type * as Output from '../output'
import { getPresentation, setPresentation } from './session'
import { SlideFrame } from './SlideFrame'

const press = (key: string, init: KeyboardEventInit = {}) =>
  act(async () => void fireEvent.keyDown(window, { key, ...init }))

// Text slides render a PDF, which jsdom cannot; navigation does not need it.
vi.mock('../output', async (original) => ({
  ...(await original<typeof Output>()),
  LazyPdfViewer: () => null,
  warmPdfPage: () => Promise.resolve(),
}))

describe('audience controls auto-hide', () => {
  afterEach(() => {
    cleanup()
    setPresentation(null)
    vi.useRealTimers()
  })

  describe('video playback lifecycle', () => {
    afterEach(() => {
      cleanup()
      setPresentation(null)
      vi.restoreAllMocks()
    })

    const deck = (videoAutoplay: boolean) => ({
      id: 'b'.repeat(32),
      title: 'Playback',
      startedAt: Date.now(),
      videoAutoplay,
      slides: [
        {
          id: 'one',
          type: 'video' as const,
          title: 'One',
          url: '/one.mp4',
          poster: '/one.png',
          mock: true,
        },
        {
          id: 'two',
          type: 'video' as const,
          title: 'Two',
          url: '/two.mp4',
          poster: '/two.png',
          mock: true,
        },
      ],
    })

    it('plays and pauses the video with K, and moves on with Space once started', async () => {
      const play = vi
        .spyOn(HTMLMediaElement.prototype, 'play')
        .mockResolvedValue()
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      setPresentation(deck(false))
      render(<PresentRoute onExit={() => {}} />)
      await act(async () => {})
      fireEvent.keyDown(window, { key: 'k' })
      await waitFor(() => expect(play).toHaveBeenCalledTimes(1))
      expect(screen.getByText('Slide 1 / 2')).toBeInTheDocument()
      fireEvent.play(screen.getByLabelText('One'))
      fireEvent.keyDown(window, { key: ' ' })
      expect(screen.getByText('Slide 2 / 2')).toBeInTheDocument()
    })

    it('plays the active video, pauses it, and does not autoplay when disabled', async () => {
      const play = vi
        .spyOn(HTMLMediaElement.prototype, 'play')
        .mockResolvedValue()
      const pause = vi
        .spyOn(HTMLMediaElement.prototype, 'pause')
        .mockImplementation(() => {})
      setPresentation(deck(true))
      render(<PresentRoute onExit={() => {}} />)
      await waitFor(() => expect(play).toHaveBeenCalledTimes(1))
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      await waitFor(() => expect(play).toHaveBeenCalledTimes(2))
      expect(pause).toHaveBeenCalled()

      cleanup()
      play.mockClear()
      pause.mockClear()
      setPresentation(deck(false))
      render(<PresentRoute onExit={() => {}} />)
      await act(async () => {})
      expect(play).not.toHaveBeenCalled()
    })

    it('pauses a stale autoplay request after rapid slide navigation', async () => {
      const requests: Array<{
        element: HTMLMediaElement
        resolve: () => void
      }> = []
      const paused: HTMLMediaElement[] = []
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
        this: HTMLMediaElement,
      ) {
        return new Promise<void>((resolve) =>
          requests.push({ element: this, resolve }),
        )
      })
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(
        function (this: HTMLMediaElement) {
          paused.push(this)
        },
      )
      setPresentation(deck(true))
      render(<PresentRoute onExit={() => {}} />)
      await waitFor(() => expect(requests).toHaveLength(1))
      const staleRequest = requests[0]
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      await waitFor(() => expect(requests).toHaveLength(2))
      const pausesBeforeResolution = paused.filter(
        (element) => element === staleRequest.element,
      ).length

      await act(async () => staleRequest.resolve())

      expect(
        paused.filter((element) => element === staleRequest.element).length,
      ).toBeGreaterThan(pausesBeforeResolution)
      await act(async () => requests[1].resolve())
    })

    it('shows a retry action when video media is unavailable', () => {
      render(
        <SlideFrame
          frame={{
            slide: {
              id: 'missing',
              type: 'video',
              title: 'Missing clip',
              url: '/missing.mp4',
              poster: '/missing.png',
              mock: false,
            },
            cursor: { index: 0, page: 1 },
            caption: '',
            pages: 1,
            autoplay: null,
            volume: 1,
          }}
        />,
      )

      fireEvent.error(screen.getByLabelText('Missing clip'))

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Build output could not be loaded',
      )
      fireEvent.click(screen.getByRole('button', { name: 'Retry output' }))
      expect(screen.getByLabelText('Missing clip')).toBeInTheDocument()
    })

    it('shows a manual Play fallback when browser autoplay is blocked', async () => {
      vi.spyOn(HTMLMediaElement.prototype, 'play')
        .mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'))
        .mockResolvedValue()
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      setPresentation(deck(true))
      render(<PresentRoute onExit={() => {}} />)
      expect(
        await screen.findByText(/Automatic playback was blocked/),
      ).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: 'Play' }))
      await waitFor(() =>
        expect(screen.queryByText(/Automatic playback was blocked/)).toBeNull(),
      )
    })

    it('uses each slide saved volume when the active video changes', () => {
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      const frame = (id: string, volume: number) => ({
        slide: {
          id,
          type: 'video' as const,
          title: id,
          url: `/${id}.mp4`,
          poster: `/${id}.png`,
          mock: true,
        },
        cursor: { index: 0, page: 1 },
        caption: '',
        pages: 1,
        autoplay: null,
        volume,
      })
      const { rerender } = render(
        <SlideFrame key="one" frame={frame('one', 0.3)} />,
      )
      expect(screen.getByRole('slider', { name: 'Video volume' })).toHaveValue(
        '0.3',
      )
      rerender(<SlideFrame key="two" frame={frame('two', 0.8)} />)
      expect(screen.getByRole('slider', { name: 'Video volume' })).toHaveValue(
        '0.8',
      )
    })
  })

  describe('video click-to-play and show keys', () => {
    afterEach(() => {
      cleanup()
      setPresentation(null)
      vi.restoreAllMocks()
    })

    const show = async (videoAutoplay = false) => {
      const play = vi
        .spyOn(HTMLMediaElement.prototype, 'play')
        .mockResolvedValue()
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      const text = (id: string) => ({
        id,
        type: 'text' as const,
        title: id,
        url: `/${id}.pdf`,
        pageCount: 1,
        mock: true,
      })
      setPresentation({
        id: 'c'.repeat(32),
        title: 'Flow',
        startedAt: Date.now(),
        videoAutoplay,
        slides: [
          text('intro'),
          {
            id: 'clip',
            type: 'video',
            title: 'Clip',
            url: '/clip.mp4',
            poster: '/clip.png',
            mock: true,
          },
          text('outro'),
        ],
      })
      const onExit = vi.fn()
      render(<PresentRoute onExit={onExit} />)
      await act(async () => {})
      return { play, onExit }
    }
    const at = (slide: number) =>
      expect(screen.getByText(`Slide ${slide} / 3`)).toBeInTheDocument()

    it('starts the video on next, moves on after it, and resets on return', async () => {
      const { play } = await show()
      await press('ArrowRight')
      at(2)
      expect(play).not.toHaveBeenCalled()
      await press('PageDown')
      at(2)
      expect(play).toHaveBeenCalledTimes(1)
      await press('Enter')
      at(3)
      await press('Backspace')
      at(2)
      expect(play).toHaveBeenCalledTimes(1)
      fireEvent.click(screen.getByRole('button', { name: 'Next step' }))
      at(2)
      expect(play).toHaveBeenCalledTimes(2)
      await press('p')
      at(1)
    })

    it('never lets a held key start or skip past a waiting video', async () => {
      const { play } = await show()
      await press('ArrowRight')
      await press('ArrowRight', { repeat: true })
      at(2)
      expect(play).not.toHaveBeenCalled()
      await press('ArrowRight')
      await press('ArrowRight', { repeat: true })
      at(2)
      expect(play).toHaveBeenCalledTimes(1)
      await press('ArrowRight')
      at(3)
    })

    it('moves on at once from an autoplaying or failed video', async () => {
      await show(true)
      await press('n')
      await press('n')
      at(3)
      await press('p')
      cleanup()
      vi.restoreAllMocks()

      const { play } = await show()
      await press('n')
      fireEvent.error(screen.getByLabelText('Clip'))
      await press('n')
      at(3)
      expect(play).not.toHaveBeenCalled()
    })

    it('starts a video whose autoplay the browser blocked', async () => {
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      const { play } = await show()
      cleanup()
      play.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
      setPresentation({ ...getPresentation()!, videoAutoplay: true })
      render(<PresentRoute onExit={() => {}} />)
      await press('n')
      await screen.findByText(/Automatic playback was blocked/)
      await press('n')
      at(2)
      expect(play).toHaveBeenCalledTimes(2)
    })

    it('jumps by number, blanks the screen and ends the show', async () => {
      const { onExit } = await show()
      const main = screen.getByRole('main')
      await press('3')
      await press('Enter')
      at(3)
      await press('.')
      expect(main).toHaveClass('is-blackout')
      await press(',')
      expect(main).toHaveClass('is-whiteout')
      await press('w')
      expect(main).not.toHaveClass('is-blackout')
      await press('-')
      expect(onExit).toHaveBeenCalled()
    })

    it('handles video speed and mute keys and keeps the chosen speed', async () => {
      await show()
      await press('n')
      const video = screen.getByLabelText<HTMLVideoElement>('Clip')
      const speed = screen.getByRole('combobox', { name: 'Playback speed' })
      await press('>')
      expect(video.playbackRate).toBe(1.25)
      await waitFor(() => expect(speed).toHaveValue('1.25'))
      await press('<')
      await press('<')
      expect(video.playbackRate).toBe(0.75)
      fireEvent.change(speed, { target: { value: '2' } })
      expect(video.playbackRate).toBe(2)
      fireEvent.click(screen.getByRole('button', { name: 'Replay' }))
      expect(video.playbackRate).toBe(2)
      await press('m')
      expect(video.muted).toBe(true)
    })

    it('toggles pen and laser with Ctrl without printing', async () => {
      await show()
      const pen = screen.getByRole('button', { name: 'Pen (Ctrl+P)' })
      expect(fireEvent.keyDown(window, { key: 'p', ctrlKey: true })).toBe(false)
      expect(pen).toHaveAttribute('aria-pressed', 'true')
      expect(fireEvent.keyDown(window, { key: 'l', metaKey: true })).toBe(false)
      expect(document.querySelector('.presenter-ink')).toHaveClass('is-laser')
      fireEvent.keyUp(window, { key: 'l' })
      expect(document.querySelector('.presenter-ink')).toHaveClass('is-laser')
    })

    it('leaves Enter and Space to a focused button', async () => {
      await show()
      const notes = screen.getByRole('button', { name: /^Notes/ })
      expect(fireEvent.keyDown(notes, { key: 'Enter' })).toBe(true)
      expect(fireEvent.keyDown(notes, { key: ' ' })).toBe(true)
      at(1)
      await press('3')
      expect(fireEvent.keyDown(notes, { key: 'Enter' })).toBe(false)
      at(3)
    })

    it('accepts next from the presenter view channel', async () => {
      const { play } = await show()
      const monitor = new BroadcastChannel(
        `slideforge-presenter:${'c'.repeat(32)}`,
      )
      const next = () =>
        monitor.postMessage({ type: 'move', direction: 1, repeat: false })
      next()
      await waitFor(() => at(2))
      next()
      await waitFor(() => expect(play).toHaveBeenCalledTimes(1))
      at(2)
      monitor.close()
    })
  })

  it('hides when idle, stays hidden on slide keys and returns on activity', () => {
    vi.useFakeTimers()
    const slide = {
      type: 'text' as const,
      title: 'Clip',
      url: '/clip.pdf',
      pageCount: 1,
      mock: true,
    }
    setPresentation({
      id: 'a'.repeat(32),
      title: 'Deck',
      startedAt: Date.now(),
      slides: [
        { ...slide, id: 'one' },
        { ...slide, id: 'two' },
      ],
    })
    render(<PresentRoute onExit={() => {}} />)
    const stage = screen.getByRole('main')
    const idle = () => stage.classList.contains('is-idle')

    expect(idle()).toBe(false)
    act(() => void vi.advanceTimersByTime(3000))
    expect(idle()).toBe(true)
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.getByText('Slide 2 / 2')).toBeTruthy()
    expect(idle()).toBe(true)
    fireEvent.pointerMove(window)
    expect(idle()).toBe(false)
    act(() => void vi.advanceTimersByTime(3000))
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(idle()).toBe(false)
  })
})
