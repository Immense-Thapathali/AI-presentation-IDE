import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CommandSurface } from './CommandSurface'
import { createSettingsStore, sanitizeSettings } from './settingsStore'

const memory = () => {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  }
}

describe('settings store', () => {
  it('persists, clamps, notifies and ignores bad data', () => {
    const storage = memory()
    const s = createSettingsStore(storage)
    const fn = vi.fn()
    s.subscribe(fn)
    s.update({ editorFontSize: 99, theme: 'paper' })
    expect(s.get().editorFontSize).toBe(24)
    expect(fn).toHaveBeenCalledOnce()
    expect(createSettingsStore(storage).get().theme).toBe('paper')
    expect(sanitizeSettings({ apiBaseUrl: 'javascript:x' }).apiBaseUrl).toBe('')
  })
})

describe('CommandSurface', () => {
  it('opens palette with Ctrl+K, runs via keyboard, help via ?', () => {
    const buildAll = vi.fn()
    render(<CommandSurface actions={{ buildAll }} />)
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'build all' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(buildAll).toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(window, { key: '?' })
    expect(
      screen.getByRole('dialog', { name: 'Keyboard shortcuts' }),
    ).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not report success for an unaccepted export', async () => {
    const onExport = vi.fn().mockRejectedValue(new Error('boom'))
    render(<CommandSurface dialog="export" onExport={onExport} />)
    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }))
    await waitFor(() => expect(screen.getByText('boom')).toBeTruthy())
    expect(screen.queryByText(/complete/i)).toBeNull()
    expect(onExport).toHaveBeenCalledWith({
      depthFilter: 'full',
      videoSlides: 'placeholder',
    })
  })
})
