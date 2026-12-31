import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { api, type BuildMetadata, type Project } from '../../api'
import { PresentPreflight } from './PresentPreflight'
import { getPresentation, setPresentation } from './session'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('cannot start until every slide has been checked', async () => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  const slide = { type: 'text', depth: 'core', status: 'ready', pageCount: 1 }
  const project = {
    manifest: { title: 'Deck', settings: {}, slides: [] },
    slides: [
      // Interactive slides need no check, so they are available at once.
      { ...slide, id: 'live', title: 'Live', type: 'interactive' },
      { ...slide, id: 'text', title: 'Text' },
    ],
  } as unknown as Project
  let finish!: (value: BuildMetadata) => void
  const metadata = new Promise<BuildMetadata>((resolve) => (finish = resolve))
  vi.spyOn(api, 'buildMetadata').mockReturnValue(metadata)
  vi.spyOn(api, 'artifactUrl').mockReturnValue('/slide.pdf')
  vi.spyOn(api, 'interactiveFallbackUrl').mockReturnValue('/fallback.png')
  render(
    <PresentPreflight
      open
      project={project}
      jobs={[]}
      onClose={() => {}}
      onStart={() => {}}
    />,
  )
  const start = screen.getByRole('button', {
    name: 'Start presentation',
    hidden: true,
  })
  expect(start).toBeDisabled()

  finish({
    builderMode: 'mock',
    inputHash: 'hash',
    builtAt: '1',
    pageCount: 1,
    quality: null,
  } as BuildMetadata)
  await waitFor(() => expect(start).toBeEnabled())
  expect(screen.getByText('2 of 2 slides available')).toBeInTheDocument()
})

it('says so and opens on the next slide when the depth filter drops the current one', async () => {
  const slide = { type: 'interactive', depth: 'core', status: 'ready' }
  const project = {
    manifest: { title: 'Deck', settings: {}, slides: [] },
    slides: [
      { ...slide, id: 'a', title: 'First' },
      { ...slide, id: 'b', title: 'Extra', depth: 'appendix' },
      { ...slide, id: 'c', title: 'Third' },
    ],
  } as unknown as Project
  vi.spyOn(api, 'interactiveFallbackUrl').mockReturnValue('/fallback.png')
  const onStart = vi.fn()
  render(
    <PresentPreflight
      open
      project={project}
      jobs={[]}
      startId="b"
      onClose={() => {}}
      onStart={onStart}
    />,
  )
  expect(await screen.findByText('Starts at “Extra”.')).toBeInTheDocument()

  fireEvent.change(screen.getByLabelText('Slide depth'), {
    target: { value: 'core' },
  })
  expect(
    await screen.findByText(
      '“Extra” is outside this slide depth. Starts at “Third” instead.',
    ),
  ).toBeInTheDocument()

  fireEvent.click(
    screen.getByRole('button', { name: 'Start presentation', hidden: true }),
  )
  expect(onStart).toHaveBeenCalled()
  expect(getPresentation()?.slides[getPresentation()!.startIndex!].id).toBe('c')
  setPresentation(null)
})
