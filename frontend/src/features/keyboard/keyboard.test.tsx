import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sanitizeSettings } from '../commands/settingsStore'
import { ShortcutsHelp } from '../commands/ShortcutsHelp'
import {
  assignKey,
  conflictsFor,
  findConflicts,
  keysFor,
  resetKeys,
  shortcutFor,
} from './bindings'
import { comboFromEvent, matchesCombo } from './combos'
import { COMMAND_IDS, COMMANDS, type CommandId } from './commands'
import { useCommands, type CommandHandlers } from './manager'

afterEach(() => {
  cleanup()
  resetKeys()
})

/** The key event a browser sends for a shortcut string. */
function init(combo: string, mac = false): KeyboardEventInit {
  const parts = combo.split('+')
  const last = parts.pop()!
  const key =
    last === 'Space'
      ? ' '
      : last === 'plus'
        ? '+'
        : /^[A-Z]$/.test(last)
          ? last.toLowerCase()
          : last
  return {
    key,
    ctrlKey: parts.includes('Ctrl') || (!mac && parts.includes('Mod')),
    metaKey: mac && parts.includes('Mod'),
    altKey: parts.includes('Alt'),
    shiftKey: parts.includes('Shift'),
  }
}

function Host({ handlers }: { handlers: CommandHandlers }) {
  useCommands(handlers)
  return (
    <>
      <input aria-label="field" />
      <textarea aria-label="area" />
      <div contentEditable suppressContentEditableWarning aria-label="rich">
        text
      </div>
      <div className="cm-editor" data-key-context="editor">
        <span data-testid="code">code</span>
      </div>
      <div className="monaco-editor" data-testid="monaco" />
      <button data-key-context="navigator">row</button>
    </>
  )
}

const focusContext = (id: CommandId) => {
  const { context } = COMMANDS[id]
  if (context === 'navigator')
    return screen.getByRole('button', { name: 'row' })
  if (context === 'editor') return screen.getByTestId('code')
  return document.body
}

describe.each([false, true])('default mappings (mac: %s)', (mac) => {
  it('every default shortcut reaches its command', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(
      mac ? 'MacIntel' : 'Win32',
    )
    for (const id of COMMAND_IDS) {
      for (const combo of keysFor(id)) {
        const run = vi.fn()
        const view = render(<Host handlers={{ [id]: { run } }} />)
        fireEvent.keyDown(focusContext(id), init(combo, mac))
        expect(run, `${id} ${combo}`).toHaveBeenCalledOnce()
        view.unmount()
      }
    }
    vi.restoreAllMocks()
  })

  it('has no conflicting defaults', () => {
    expect(findConflicts(mac)).toEqual([])
  })
})

describe('platform variants', () => {
  it('labels and matches shortcuts for the platform', () => {
    expect(shortcutFor('file.save', false)).toBe('Ctrl+S')
    expect(shortcutFor('file.save', true)).toBe('⌘S')
    expect(shortcutFor('slide.new', true)).toBe('⌃M')
    const meta = new KeyboardEvent('keydown', { key: 's', metaKey: true })
    expect(matchesCombo(meta, 'Mod+S', true)).toBe(true)
    const control = new KeyboardEvent('keydown', { key: 's', ctrlKey: true })
    expect(matchesCombo(control, 'Mod+S', true)).toBe(false)
    expect(comboFromEvent(meta, true)).toBe('Mod+S')
  })
})

describe('typing and focus', () => {
  it('leaves keys to text fields and editors', () => {
    const run = vi.fn()
    render(
      <Host
        handlers={{
          'slide.delete': { run },
          'edit.copy': { run },
          'slide.selectAll': { run },
          'edit.undo': { run },
          'presenter.next': { run },
        }}
      />,
    )
    for (const target of [
      screen.getByRole('textbox', { name: 'field' }),
      screen.getByRole('textbox', { name: 'area' }),
      screen.getByLabelText('rich'),
      screen.getByTestId('code'),
      screen.getByTestId('monaco'),
    ])
      for (const combo of ['Delete', 'Mod+C', 'Mod+A', 'Mod+Z', 'Space', 'N']) {
        const event = new KeyboardEvent('keydown', {
          ...init(combo),
          bubbles: true,
          cancelable: true,
        })
        target.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(false)
      }
    expect(run).not.toHaveBeenCalled()
  })

  it('does nothing behind an open dialog', () => {
    const run = vi.fn()
    render(
      <>
        <Host handlers={{ 'slide.duplicate': { run } }} />
        <dialog open />
      </>,
    )
    fireEvent.keyDown(document.body, init('Mod+D'))
    expect(run).not.toHaveBeenCalled()
  })

  it('keeps editor and navigator commands inside their area', () => {
    const bold = vi.fn()
    const all = vi.fn()
    const alignCentre = vi.fn()
    const exportPdf = vi.fn()
    render(
      <Host
        handlers={{
          'format.bold': { run: bold },
          'slide.selectAll': { run: all },
          'format.alignCenter': { run: alignCentre },
          'file.export': { run: exportPdf },
        }}
      />,
    )
    fireEvent.keyDown(document.body, init('Mod+B'))
    fireEvent.keyDown(document.body, init('Mod+A'))
    expect(bold).not.toHaveBeenCalled()
    expect(all).not.toHaveBeenCalled()
    // The same keys mean "align centre" in the editor and "export" elsewhere.
    fireEvent.keyDown(screen.getByTestId('code'), init('Mod+Shift+E'))
    expect(alignCentre).toHaveBeenCalledOnce()
    expect(exportPdf).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, init('Mod+Shift+E'))
    expect(exportPdf).toHaveBeenCalledOnce()
  })
})

describe('customisation', () => {
  it('detects conflicts, reassigns and resets', () => {
    expect(conflictsFor('slide.new', 'Mod+D')).toEqual(['slide.duplicate'])
    assignKey('slide.new', 'Mod+D')
    expect(keysFor('slide.new')).toEqual(['Mod+D'])
    expect(keysFor('slide.duplicate')).toEqual([])
    resetKeys()
    expect(keysFor('slide.duplicate')).toEqual(['Mod+D'])
  })

  it('refuses a plain typing key for an editor command', () => {
    render(<ShortcutsHelp onClose={() => {}} />)
    const change = screen.getByRole('button', {
      name: 'Change shortcut for Bold',
    })
    fireEvent.click(change)
    fireEvent.keyDown(change, init('Shift+B'))
    expect(screen.getByRole('alert').textContent).toContain(
      'works while typing',
    )
    expect(keysFor('format.bold')).toEqual(['Mod+B'])
  })

  it('records a new shortcut in the reference, asking before replacing', () => {
    render(<ShortcutsHelp onClose={() => {}} />)
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'new slide' },
    })
    const change = screen.getByRole('button', {
      name: 'Change shortcut for New slide',
    })
    fireEvent.click(change)
    fireEvent.keyDown(change, init('Mod+D'))
    expect(screen.getByRole('alert').textContent).toContain('Duplicate slide')
    expect(keysFor('slide.new')).toEqual(['Mod+M'])
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }))
    expect(keysFor('slide.new')).toEqual(['Mod+D'])
    fireEvent.click(
      screen.getByRole('button', { name: 'Reset shortcut for New slide' }),
    )
    expect(keysFor('slide.new')).toEqual(['Mod+M'])
  })
})

it('opens a new user in the simple editor and keeps saved choices', () => {
  expect(sanitizeSettings({})).toMatchObject({
    view: 'preview',
    consoleOpen: false,
  })
  expect(sanitizeSettings({ view: 'split', consoleOpen: true })).toMatchObject({
    view: 'split',
    consoleOpen: true,
  })
})
