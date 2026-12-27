import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PresentRoute } from './PresentRoute'
import { setPresentation } from './session'

describe('audience controls auto-hide', () => {
  afterEach(() => {
    cleanup()
    setPresentation(null)
    vi.useRealTimers()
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
