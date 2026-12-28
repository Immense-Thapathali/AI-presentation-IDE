import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../api'
import { PresentRoute } from './PresentRoute'
import { PresenterViewRoute } from './PresenterViewRoute'
import { setPresentation } from './session'

type MessageListener = (event: MessageEvent) => void

class TestBroadcastChannel {
  static instances: TestBroadcastChannel[] = []
  readonly listeners = new Set<MessageListener>()

  constructor(readonly name: string) {
    TestBroadcastChannel.instances.push(this)
  }

  addEventListener(_type: 'message', listener: MessageListener) {
    this.listeners.add(listener)
  }

  removeEventListener(_type: 'message', listener: MessageListener) {
    this.listeners.delete(listener)
  }

  postMessage(data: unknown) {
    for (const channel of TestBroadcastChannel.instances) {
      if (channel === this || channel.name !== this.name) continue
      const event = new MessageEvent('message', { data })
      for (const listener of channel.listeners) listener(event)
    }
  }

  close() {
    TestBroadcastChannel.instances = TestBroadcastChannel.instances.filter(
      (channel) => channel !== this,
    )
  }
}

describe('interactive parameter presentation sync', () => {
  afterEach(() => {
    cleanup()
    setPresentation(null)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
    TestBroadcastChannel.instances = []
  })

  it('synchronizes presenter controls with both active interactive canvases', async () => {
    const metadata = JSON.stringify({
      parameters: {
        amplitude: { type: 'number', default: 1, min: 0, max: 4 },
        frequency: { type: 'number', default: 2, min: 1, max: 5 },
      },
    })
    vi.spyOn(api, 'readFile').mockImplementation(async (path) => ({
      path,
      content: path.endsWith('slide.json')
        ? metadata
        : 'ctx.clearRect(0, 0, 1, 1)',
    }))
    vi.stubGlobal('BroadcastChannel', TestBroadcastChannel)
    setPresentation({
      id: 'c'.repeat(32),
      title: 'Interactive deck',
      startedAt: Date.now(),
      slides: [
        {
          id: 'wave',
          title: 'Wave',
          type: 'interactive',
          fallback: '/fallback.png',
          url: '/fallback.png',
          mock: false,
        },
      ],
    })

    window.history.replaceState(
      {},
      '',
      `/presenter-view?session=${'c'.repeat(32)}`,
    )
    render(
      <>
        <PresentRoute onExit={() => {}} />
        <PresenterViewRoute />
      </>,
    )
    const controls = await screen.findByRole('slider', { name: 'amplitude' })
    const frequency = screen.getByRole('slider', { name: 'frequency' })
    await waitFor(() =>
      expect(screen.getAllByTitle('Wave interactive canvas')).toHaveLength(2),
    )
    const frames = screen.getAllByTitle('Wave interactive canvas')
    act(() => {
      for (const frame of frames) {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: 'null',
            source: (frame as HTMLIFrameElement).contentWindow,
            data: { type: 'interactive-ready' },
          }),
        )
      }
    })
    await waitFor(() =>
      expect(
        frames.every((frame) => frame.getAttribute('data-ready') === 'true'),
      ).toBe(true),
    )
    act(() => {
      fireEvent.change(controls, { target: { value: '2.5' } })
      fireEvent.change(frequency, { target: { value: '4' } })
    })
    await waitFor(() => {
      expect(screen.getByText('2.5')).toBeVisible()
      expect(screen.getByText('4')).toBeVisible()
    })
  })
})
