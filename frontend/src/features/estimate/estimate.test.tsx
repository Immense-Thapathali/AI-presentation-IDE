import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type BuildEstimate, type Job } from '../../api'
import { BuildEstimateDialog } from './BuildEstimateDialog'
import { BuildStatus } from './BuildStatus'

const job = (patch: Partial<Job>): Job => ({
  id: 'job-1',
  kind: 'build-all',
  slideId: null,
  quality: null,
  status: 'running',
  progress: 0,
  startedAt: null,
  finishedAt: null,
  ...patch,
})

const estimate: BuildEstimate = {
  builderMode: 'real',
  scheduling: 'linear',
  fromPackage: true,
  trusted: false,
  slides: {
    total: 90,
    text: 80,
    video: 10,
    importedVideo: 0,
    interactive: 0,
  },
  toBuild: { text: 80, video: 10 },
  upToDate: 0,
  estimatedSeconds: 900,
  confidence: 'low',
  heavy: true,
  warnings: ['10 videos need rendering.'],
  concurrency: { text: 1, video: 1 },
  machine: { cores: 4, memoryGb: 8 },
}

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function setup() {
  const handlers = {
    onSucceeded: vi.fn(),
    onFailed: vi.fn(),
    onCancel: vi.fn(),
    onShowLog: vi.fn(),
  }
  const view = render(<BuildStatus epoch={1} jobs={[]} {...handlers} />)
  const update = (jobs: Job[], epoch = 1) =>
    view.rerender(<BuildStatus epoch={epoch} jobs={jobs} {...handlers} />)
  return { handlers, update }
}

describe('console visibility', () => {
  it('stays out of the way while building and reports progress and done', () => {
    const { handlers, update } = setup()
    update([job({ slidesDone: 2, slidesTotal: 8, remainingSeconds: 90 })])
    expect(screen.getByRole('status').textContent).toBe(
      '2 of 8 slides compiled · about 2 min left (estimate)',
    )
    act(() => screen.getByRole('button', { name: 'Cancel build' }).click())
    expect(handlers.onCancel).toHaveBeenCalledWith('job-1')
    expect(handlers.onSucceeded).not.toHaveBeenCalled()

    update([job({ status: 'succeeded' })])
    expect(handlers.onSucceeded).toHaveBeenCalledTimes(1)
    expect(handlers.onFailed).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('Build done')
  })

  it('opens on failure, and ignores history from a newly loaded project', () => {
    const { handlers, update } = setup()
    update([job({ status: 'failed' })], 2)
    expect(handlers.onFailed).not.toHaveBeenCalled()
    update(
      [job({ id: 'job-2', status: 'failed' }), job({ status: 'failed' })],
      2,
    )
    expect(handlers.onFailed).toHaveBeenCalledTimes(1)
    expect(handlers.onSucceeded).not.toHaveBeenCalled()
    expect(screen.queryByText('Build done')).toBeNull()
  })
})

describe('estimate on opening a package', () => {
  it('warns about a heavy deck, lets it be declined, and blocks unapproved builds', async () => {
    vi.spyOn(api, 'buildEstimate').mockResolvedValue(estimate)
    const onBuild = vi.fn()
    render(
      <BuildEstimateDialog epoch={5} loaded busy={false} onBuild={onBuild} />,
    )
    await screen.findByText('10 videos need rendering.')
    expect(screen.getByText('90 slides · 10 videos')).toBeTruthy()
    const build = screen.getByRole('button', { name: 'Build all' })
    expect((build as HTMLButtonElement).disabled).toBe(true)
    act(() => screen.getByRole('button', { name: 'Not now' }).click())
    expect(screen.queryByText('Before you build')).toBeNull()
    expect(onBuild).not.toHaveBeenCalled()
  })
})
