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
import { useWorkspaceStore } from '../../store/workspace'
import { InteractiveFrame } from './InteractiveFrame'

describe('InteractiveFrame', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useWorkspaceStore.setState({ diagnostics: {} })
  })

  it('uses a script-only opaque iframe and reports errors as diagnostics', async () => {
    const readFile = vi
      .spyOn(api, 'readFile')
      .mockImplementation(async (path) => ({
        path,
        content: path.endsWith('slide.js')
          ? 'ctx.fillRect(0, 0, 20, 20);'
          : JSON.stringify({
              parameters: {
                amplitude: { type: 'number', default: 1, min: 0, max: 2 },
              },
            }),
      }))
    render(
      <InteractiveFrame
        id="004-wave"
        title="Wave"
        fallback="/fallback.png"
        active
      />,
    )
    const frame = await screen.findByTitle('Wave interactive canvas')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(frame.getAttribute('srcdoc')).toContain("connect-src 'none'")
    expect(frame.getAttribute('srcdoc')).toContain('ctx.fillRect')
    const frameWindow =
      frame instanceof HTMLIFrameElement ? frame.contentWindow : null
    expect(frameWindow).not.toBeNull()

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: frameWindow,
          data: { type: 'interactive-error', message: 'Unexpected token' },
        }),
      )
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unexpected token',
    )
    expect(
      useWorkspaceStore.getState().diagnostics['004-wave']?.[0],
    ).toMatchObject({
      source: 'interactive',
      file: 'slides/004-wave/slide.js',
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Reset interactive slide' }),
    )
    expect(
      await screen.findByTitle('Wave interactive canvas'),
    ).toBeInTheDocument()
    expect(readFile).toHaveBeenCalledTimes(4)
  })

  it('does not start an inactive presenter preview', async () => {
    const readFile = vi.spyOn(api, 'readFile')
    render(
      <InteractiveFrame
        id="004-wave"
        title="Wave"
        fallback="/fallback.png"
        active={false}
      />,
    )
    expect(screen.getByAltText('Wave static fallback')).toBeVisible()
    expect(screen.queryByTitle('Wave interactive canvas')).toBeNull()
    expect(readFile).not.toHaveBeenCalled()
  })

  it('starts with the declared defaults before the show has them', async () => {
    vi.spyOn(api, 'readFile').mockImplementation(async (path) => ({
      path,
      content: path.endsWith('slide.js')
        ? ''
        : JSON.stringify({
            parameters: {
              amplitude: { type: 'number', default: 1, min: 0, max: 4 },
            },
          }),
    }))
    render(
      <InteractiveFrame
        id="004-wave"
        title="Wave"
        fallback="/fallback.png"
        active
        parameters={{}}
      />,
    )
    const frame = await screen.findByTitle<HTMLIFrameElement>(
      'Wave interactive canvas',
    )
    const postMessage = vi.spyOn(frame.contentWindow!, 'postMessage')
    fireEvent.load(frame)
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'interactive-init', parameters: { amplitude: 1 } },
      '*',
    )
  })

  it('sends presenter parameter updates to the active iframe', async () => {
    vi.spyOn(api, 'readFile').mockImplementation(async (path) => ({
      path,
      content: path.endsWith('slide.js')
        ? 'ctx.fillRect(0, 0, 20, 20);'
        : JSON.stringify({
            parameters: {
              amplitude: { type: 'number', default: 1, min: 0, max: 4 },
            },
          }),
    }))
    const { rerender } = render(
      <InteractiveFrame
        id="004-wave"
        title="Wave"
        fallback="/fallback.png"
        active
        parameters={{ amplitude: 1 }}
      />,
    )
    const frame = await screen.findByTitle('Wave interactive canvas')
    const frameWindow =
      frame instanceof HTMLIFrameElement ? frame.contentWindow : null
    expect(frameWindow).not.toBeNull()
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: frameWindow,
          data: { type: 'interactive-ready' },
        }),
      )
    })
    const postMessage = vi.spyOn(frameWindow!, 'postMessage')
    rerender(
      <InteractiveFrame
        id="004-wave"
        title="Wave"
        fallback="/fallback.png"
        active
        parameters={{ amplitude: 3 }}
      />,
    )

    await waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith(
        {
          type: 'interactive-parameters',
          parameters: { amplitude: 3 },
        },
        '*',
      ),
    )
  })
})
