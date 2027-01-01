import { useMemo, useState, type KeyboardEvent } from 'react'
import { Search } from 'lucide-react'
import { Kbd } from '../../ui'
import { Dialog } from './Dialog'
import type { WorkspaceCommand } from './types'

function filterCommands(
  commands: WorkspaceCommand[],
  query: string,
): WorkspaceCommand[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return commands
  return commands.filter((c) => {
    const hay =
      `${c.title} ${c.group} ${(c.keywords ?? []).join(' ')}`.toLowerCase()
    return terms.every((t) => hay.includes(t))
  })
}

export function CommandPalette({
  commands,
  onClose,
  title = 'Command palette',
  placeholder = 'Type a command…',
}: {
  commands: WorkspaceCommand[]
  onClose: () => void
  title?: string
  placeholder?: string
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const results = useMemo(
    () => filterCommands(commands, query),
    [commands, query],
  )
  const index = Math.min(active, Math.max(results.length - 1, 0))

  const run = (c: WorkspaceCommand | undefined) => {
    if (!c || c.disabled) return
    onClose()
    c.run()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive(results.length ? (index + 1) % results.length : 0)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(
        results.length ? (index - 1 + results.length) % results.length : 0,
      )
    } else if (e.key === 'Home') {
      e.preventDefault()
      setActive(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      setActive(Math.max(results.length - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(results[index])
    }
  }

  return (
    <Dialog
      title={title}
      onClose={onClose}
      className="cmd-palette"
      align="top"
      initialFocus="input"
    >
      <div className="cmd-search-row">
        <Search size={17} aria-hidden="true" />
        <input
          className="cmd-search"
          role="combobox"
          aria-expanded="true"
          aria-controls="cmd-listbox"
          aria-activedescendant={
            results[index] ? `cmd-opt-${results[index].id}` : undefined
          }
          aria-label={title === 'Command palette' ? 'Search commands' : title}
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <ul id="cmd-listbox" role="listbox" className="cmd-list">
        {results.map((c, i) => (
          <li
            key={c.id}
            id={`cmd-opt-${c.id}`}
            role="option"
            aria-selected={i === index}
            aria-disabled={c.disabled || undefined}
            title={c.disabled ? c.disabledReason : undefined}
            className={`cmd-option${i === index ? ' is-active' : ''}${c.disabled ? ' is-disabled' : ''}`}
            ref={(el) => {
              if (el && i === index) el.scrollIntoView?.({ block: 'nearest' })
            }}
            onMouseMove={() => setActive(i)}
            onClick={() => run(c)}
          >
            <span className="cmd-group">{c.group}</span>
            <span className="cmd-title">{c.title}</span>
            {c.shortcut && <kbd>{c.shortcut}</kbd>}
          </li>
        ))}
        {results.length === 0 && (
          <li className="cmd-empty" role="presentation">
            No matching commands
          </li>
        )}
      </ul>
      <footer className="cmd-hints" aria-hidden="true">
        <span>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> Navigate
        </span>
        <span>
          <Kbd>↵</Kbd> Run
        </span>
        <span>
          <Kbd>Esc</Kbd> Close
        </span>
      </footer>
    </Dialog>
  )
}
