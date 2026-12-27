import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../api'
import { mockControls } from '../../api/MockApiClient'
import { useWorkspaceStore } from '../../store/workspace'
import { useSourceStore } from '../source/useSourceWorkspace'
import { AiPanel } from './AiPanel'
import { diffLines } from './diff'
import { fixPrompt, useAiStore } from './store'

const SLIDE = '002-magnetic-flux'

async function renderPanel(
  engine: 'beamer' | 'typst' = 'beamer',
  prompt = 'Add an example',
) {
  if (engine === 'typst') {
    await api.createProject({ path: './typst', title: 'Typst', engine })
    await api.createSlide({ type: 'text', title: 'Flux' })
  }
  const project = await api.project()
  const slide = project.slides.find((item) =>
    engine === 'typst' ? item.title === 'Flux' : item.id === SLIDE,
  )!
  useWorkspaceStore.setState({
    project,
    selectedId: slide.id,
    diagnostics: {},
  })
  useAiStore.getState().show(prompt)
  render(<AiPanel slide={slide} />)
  const path = `slides/${slide.id}/slide.${engine === 'typst' ? 'typ' : 'tex'}`
  return { path, source: async () => (await api.readFile(path)).content }
}

const sendButton = () => screen.getByRole('button', { name: 'Send' })
const consent = async () =>
  fireEvent.click(await screen.findByRole('checkbox', { name: /I agree/ }))

async function propose() {
  await consent()
  fireEvent.click(sendButton())
  return screen.findByRole('region', { name: 'Proposed edit' })
}

describe('AI panel', () => {
  beforeEach(() => {
    mockControls.reset()
    mockControls.setStepMs(1)
    sessionStorage.clear()
    useSourceStore.setState({ buffers: {}, externalChanges: {} })
    useAiStore.setState({ open: false, draft: '', applied: {} })
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('explains how to configure a key when no provider is configured', async () => {
    mockControls.setAiConfigured(false)
    await renderPanel()
    expect(await screen.findByText('OPENAI_API_KEY')).toBeVisible()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('shows what will be sent and requires consent first', async () => {
    const send = vi.spyOn(api, 'aiPropose')
    const { source } = await renderPanel()
    const content = await screen.findByLabelText(
      'Content sent to the AI provider',
    )
    expect(content.textContent).toContain(await source())
    expect(content.textContent).toContain('template/preamble.tex')
    expect(content.textContent).toContain('Current diagnostics')
    expect(sendButton()).toBeDisabled()
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['beamer', 'typst'] as const)(
    'writes a %s proposal only on Accept and can undo it',
    async (engine) => {
      const build = vi.spyOn(api, 'buildSlide')
      const { source } = await renderPanel(engine)
      const original = await source()
      const proposal = await propose()
      expect(proposal).toHaveTextContent(/Added: (\\par )?Mock AI edit/)
      expect(await source()).toBe(original)
      fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
      await screen.findByText(/Applied\. Build the slide/)
      expect(await source()).toContain('Mock AI edit')
      fireEvent.click(screen.getByRole('button', { name: 'Undo AI edit' }))
      await screen.findByText(/Undone/)
      expect(await source()).toBe(original)
      expect(build).not.toHaveBeenCalled()
    },
  )

  it('leaves the source alone on Reject', async () => {
    const { source } = await renderPanel()
    const original = await source()
    await propose()
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    expect(screen.getByText(/Rejected/)).toBeVisible()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    expect(await source()).toBe(original)
  })

  it('refuses a stale proposal', async () => {
    const { path, source } = await renderPanel()
    await propose()
    await api.writeFile({ path, content: 'changed elsewhere\n' })
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'source changed since',
    )
    expect(await source()).toBe('changed elsewhere\n')
  })

  it('never applies over unsaved editor changes', async () => {
    const accept = vi.spyOn(api, 'aiAccept')
    const { path } = await renderPanel()
    await propose()
    await useSourceStore.getState().openFile({ path })
    useSourceStore.getState().setContent(path, 'my unsaved words')
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled(),
    )
    expect(sendButton()).toBeDisabled()
    expect(accept).not.toHaveBeenCalled()
    expect(useSourceStore.getState().buffers[path].content).toBe(
      'my unsaved words',
    )
  })

  it('cancels generation without proposing anything', async () => {
    mockControls.setStepMs(20)
    await renderPanel()
    await consent()
    fireEvent.click(sendButton())
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText(/Cancelled/)).toBeVisible()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('shows provider errors', async () => {
    const { ApiClientError } = await import('../../api')
    vi.spyOn(api, 'aiPropose').mockRejectedValue(
      new ApiClientError('AI_RATE_LIMITED', 'Rate limited. Try again later.'),
    )
    await renderPanel()
    await consent()
    fireEvent.click(sendButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Rate limited')
  })

  it('builds a fix request and diffs collapsed context', () => {
    expect(
      fixPrompt({
        id: 'x',
        slideId: SLIDE,
        severity: 'error',
        source: 'latex',
        message: 'Undefined control sequence',
        file: 'slides/a/slide.tex',
        line: 3,
      }),
    ).toBe(
      'Fix this build error (slides/a/slide.tex, line 3):\nUndefined control sequence',
    )
    const lines = Array.from({ length: 10 }, (_, index) => `${index}`)
    expect(
      diffLines(lines.join('\n'), [...lines.slice(0, 9), 'x'].join('\n')),
    ).toEqual([
      { kind: 'skip', count: 6 },
      ...['6', '7', '8'].map((text) => ({ kind: 'same', text })),
      { kind: 'remove', text: '9' },
      { kind: 'add', text: 'x' },
    ])
  })
})
