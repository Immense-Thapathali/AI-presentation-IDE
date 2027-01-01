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
import { setPresentation } from './session'
import { SlideFrame } from './SlideFrame'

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

    it('plays and pauses the video with Space instead of moving on', async () => {
      const play = vi
        .spyOn(HTMLMediaElement.prototype, 'play')
        .mockResolvedValue()
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      setPresentation(deck(false))
      render(<PresentRoute onExit={() => {}} />)
      await act(async () => {})
      fireEvent.keyDown(window, { key: ' ' })
      await waitFor(() => expect(play).toHaveBeenCalledTimes(1))
      expect(screen.getByText('Slide 1 / 2')).toBeInTheDocument()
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

  it('hides when idle, stays hidden on slide keys and returns on activity', () => {
    vi.useFakeTimers()
    const slide = {
      type: 'video' as const,
      title: 'Clip',
      url: '/clip.mp4',
      poster: '/poster.png',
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
