import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Diagnostic, Job } from '../../api'
import { BuildConsole } from './BuildConsole'

const job: Job = {
  id: 'job-1',
  kind: 'build-all',
  slideId: null,
  quality: null,
  status: 'failed',
  progress: 0.4,
  startedAt: '2026-01-01T10:00:00.000Z',
  finishedAt: '2026-01-01T10:00:12.500Z',
  compiler: 'xelatex',
  builderMode: 'real',
  currentSlideId: '002-flux',
}

describe('build job visibility', () => {
  afterEach(cleanup)

  it('names the compiler, mode, slide, and duration and filters its log', () => {
    const onTabChange = vi.fn()
    const props = {
      jobs: [job],
      logs: [
        { id: 'a', jobId: 'job-1', line: 'own line' },
        { id: 'b', jobId: 'job-2', line: 'other line' },
      ],
      diagnostics: [],
      toolchain: null,
      onTabChange,
      onCancelJob: () => {},
      onJumpToProblem: () => {},
    }
    const view = render(<BuildConsole {...props} tab="jobs" />)
    const row = screen.getByRole('listitem')
    for (const text of ['XeLaTeX', 'Real', 'failed on 002-flux', '12.5s'])
      expect(row.textContent).toContain(text)

    fireEvent.click(screen.getByRole('button', { name: 'Show log for job-1' }))
    expect(onTabChange).toHaveBeenCalledWith('log')
    view.rerender(<BuildConsole {...props} tab="log" />)
    expect(screen.getByText('own line')).toBeTruthy()
    expect(screen.queryByText('other line')).toBeNull()
  })

  it('follows new log lines only while the reader is at the end', () => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    const lines = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        id: `${index}`,
        jobId: 'job-1',
        line: `line ${index}`,
      }))
    const props = { jobs: [job], diagnostics: [], toolchain: null }
    const view = render(<BuildConsole {...props} logs={lines(1)} />)
    const panel = screen.getByRole('tabpanel')
    Object.defineProperty(panel, 'scrollHeight', { value: 500 })
    Object.defineProperty(panel, 'clientHeight', { value: 100 })

    panel.scrollTop = 100
    fireEvent.scroll(panel)
    scroll.mockClear()
    view.rerender(<BuildConsole {...props} logs={lines(2)} />)
    expect(scroll).not.toHaveBeenCalled()

    panel.scrollTop = 395
    fireEvent.scroll(panel)
    view.rerender(<BuildConsole {...props} logs={lines(3)} />)
    expect(scroll).toHaveBeenCalled()
  })

  it('leaves info rows out of the count and names each fix by severity', () => {
    const row = { slideId: '1', file: null, line: null, source: 'latex' }
    const diagnostics = [
      { ...row, id: 'same', severity: 'info', message: 'note' },
      { ...row, id: 'same', severity: 'warning', message: 'overfull' },
    ] as unknown as Diagnostic[]
    const props = {
      jobs: [],
      logs: [],
      toolchain: null,
      tab: 'problems' as const,
      onFixProblem: () => {},
      canFixProblem: (item: Diagnostic) => item.severity === 'warning',
    }
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<BuildConsole {...props} diagnostics={diagnostics} />)
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
    expect(screen.getByRole('tab', { name: 'Problems (1)' })).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(
      screen.getByRole('button', { name: 'Fix this warning' }),
    ).toBeTruthy()
  })
})
