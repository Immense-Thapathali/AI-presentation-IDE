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

vi.mock('./threeSources', () => ({
  threeModuleSource: 'var THREE = {};',
}))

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

describe('interactive presentation sync', () => {
  afterEach(() => {
    cleanup()
    setPresentation(null)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
    TestBroadcastChannel.instances = []
  })

  it('synchronizes WebGL parameters and presenter camera with both canvases', async () => {
    const metadata = JSON.stringify({
      renderer: 'webgl',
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
    const [audienceFrame, presenterFrame] = frames
    if (
      !(audienceFrame instanceof HTMLIFrameElement) ||
      !(presenterFrame instanceof HTMLIFrameElement) ||
      !audienceFrame.contentWindow ||
      !presenterFrame.contentWindow
    ) {
      throw new Error('Expected audience and presenter interactive iframes.')
    }
    act(() => {
      for (const frame of [audienceFrame, presenterFrame]) {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: 'null',
            source: frame.contentWindow,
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
    const audiencePostMessage = vi.spyOn(
      audienceFrame.contentWindow,
      'postMessage',
    )
    const camera = {
      position: [1, 2, 3],
      target: [0, 0, 0],
    }
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: presenterFrame.contentWindow,
          data: { type: 'interactive-camera', camera },
        }),
      )
    })
    await waitFor(() =>
      expect(audiencePostMessage).toHaveBeenCalledWith(
        { type: 'interactive-camera', camera },
        '*',
      ),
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
