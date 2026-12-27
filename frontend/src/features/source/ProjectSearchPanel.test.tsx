import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { api, type FileSearchResult } from '../../api'
import { ProjectSearchPanel } from './ProjectSearchPanel'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function searchFor(query: string) {
  const input = screen.getByRole('searchbox')
  fireEvent.change(input, { target: { value: query } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  return input
}

it('searches saved text, reports truncation and opens the focused match', async () => {
  const match = {
    path: 'template/deck.typ',
    line: 7,
    column: 3,
    text: '…#figure',
  }
  const search = vi
    .spyOn(api, 'searchFiles')
    .mockResolvedValue({ matches: [match], truncated: true })
  const onOpen = vi.fn()
  const onClose = vi.fn()
  render(<ProjectSearchPanel onOpen={onOpen} onClose={onClose} />)
  expect(screen.getByRole('searchbox')).toHaveFocus()
  const input = searchFor('#figure')
  const result = await screen.findByRole('button', {
    name: /template\/deck\.typ:7:3/,
  })
  expect(search).toHaveBeenCalledWith(
    { query: '#figure' },
    expect.any(AbortSignal),
  )
  expect(screen.getByRole('status')).toHaveTextContent(
    'results may be incomplete',
  )
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(result).toHaveFocus()
  fireEvent.click(result)
  expect(onClose).toHaveBeenCalledOnce()
  expect(onOpen).toHaveBeenCalledWith(match)
})

it('ignores a superseded response and displays empty and failed searches', async () => {
  let resolveOld!: (result: FileSearchResult) => void
  const search = vi
    .spyOn(api, 'searchFiles')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve
        }),
    )
    .mockResolvedValueOnce({ matches: [], truncated: false })
    .mockRejectedValueOnce(new Error('Search unavailable'))
  render(<ProjectSearchPanel onOpen={vi.fn()} onClose={vi.fn()} />)
  searchFor('old')
  expect(screen.getByRole('status')).toHaveTextContent('Searching')
  searchFor('new')
  expect(search.mock.calls[0][1]?.aborted).toBe(true)
  expect(await screen.findByText('No matches found.')).toBeVisible()
  resolveOld({
    matches: [{ path: 'old.tex', line: 1, column: 1, text: 'old' }],
    truncated: false,
  })
  searchFor('unavailable')
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Search unavailable',
  )
  expect(screen.queryByRole('button', { name: /old\.tex/ })).toBeNull()
})
