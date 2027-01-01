/**
 * The shortcut reference: every command, searchable, with the keys of this
 * platform, and the place to change them.
 */
import { useState, type KeyboardEvent } from 'react'
import { Button } from '../../ui'
import {
  assignKey,
  conflictsFor,
  reservedNote,
  resetKeys,
  setKeys,
  shortcutFor,
  useBindings,
} from '../keyboard/bindings'
import { comboFromEvent, formatCombo, parseCombo } from '../keyboard/combos'
import {
  COMMAND_IDS,
  COMMANDS,
  NOT_APPLICABLE,
  type CommandId,
} from '../keyboard/commands'
import { Dialog, DialogHeader } from './Dialog'
import { fixedShortcuts, isMac } from './shortcuts'
import type { ShortcutEntry } from './types'

const label = (id: CommandId) =>
  id === 'presenter.digit' ? '0–9, Enter' : shortcutFor(id) || 'None'

/** Why a key cannot be given to a command, or null. */
function refusal(id: CommandId, combo: string) {
  const { mod, ctrl, alt, key } = parseCombo(combo)
  const typed = !mod && !ctrl && !alt && !/^f\d+$/.test(key) && key !== 'escape'
  const { input, context } = COMMANDS[id]
  return typed && (input || context === 'editor')
    ? 'This command works while typing, so it needs Ctrl, ⌘ or Alt.'
    : null
}

interface Pending {
  id: CommandId
  combo: string | null
  message: string
}

export function ShortcutsHelp({
  shortcuts = [],
  onClose,
}: {
  /** Extra read-only entries from the host. */
  shortcuts?: ShortcutEntry[]
  onClose: () => void
}) {
  const overrides = useBindings((state) => state.overrides)
  const [query, setQuery] = useState('')
  const [recording, setRecording] = useState<CommandId | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)

  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (...text: string[]) => {
    const hay = text.join(' ').toLowerCase()
    return terms.every((term) => hay.includes(term))
  }
  const commands = COMMAND_IDS.filter((id) => {
    const { name, group, description } = COMMANDS[id]
    return matches(name, group, description, label(id))
  })
  const fixed = [...fixedShortcuts(), ...shortcuts].filter((entry) =>
    matches(entry.label, entry.group, entry.keys),
  )
  const unavailable = NOT_APPLICABLE.filter((entry) =>
    matches(entry.name, entry.keys, entry.reason, 'not applicable'),
  )
  const groups = [...new Set(commands.map((id) => COMMANDS[id].group))]

  const record = (id: CommandId, event: KeyboardEvent) => {
    if (recording !== id || event.key === 'Tab') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') return setRecording(null)
    const combo = comboFromEvent(event.nativeEvent, isMac())
    if (!combo) return
    setRecording(null)
    const refused = refusal(id, combo)
    if (refused) return setPending({ id, combo: null, message: refused })
    const others = conflictsFor(id, combo)
    if (others.length)
      return setPending({
        id,
        combo,
        message: `${formatCombo(combo, isMac())} is used by ${others
          .map((other) => COMMANDS[other].name)
          .join(', ')}.`,
      })
    setKeys(id, [combo])
    const note = reservedNote(combo)
    setPending(note ? { id, combo: null, message: note } : null)
  }

  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} initialFocus="input">
      <DialogHeader title="Keyboard shortcuts" onClose={onClose} />
      <div className="cmd-body">
        <input
          type="search"
          aria-label="Search shortcuts"
          placeholder="Search by name or key…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {groups.map((group) => (
          <section key={group}>
            <h3 className="cmd-group-title">{group}</h3>
            <dl className="cmd-shortcuts">
              {commands
                .filter((id) => COMMANDS[id].group === group)
                .map((id) => {
                  const { name, description, fixed } = COMMANDS[id]
                  return (
                    <div key={id} data-command={id}>
                      <dt title={description}>{name}</dt>
                      <dd>
                        <kbd>{label(id)}</kbd>
                        {!fixed && (
                          <Button
                            size="small"
                            aria-label={`Change shortcut for ${name}`}
                            data-key-recorder={recording === id || undefined}
                            onClick={() => {
                              setPending(null)
                              setRecording(id)
                            }}
                            onBlur={() =>
                              setRecording((now) => (now === id ? null : now))
                            }
                            onKeyDown={(event) => record(id, event)}
                          >
                            {recording === id ? 'Press keys…' : 'Change'}
                          </Button>
                        )}
                        {overrides[id] && (
                          <Button
                            size="small"
                            aria-label={`Reset shortcut for ${name}`}
                            onClick={() => {
                              setPending(null)
                              resetKeys(id)
                            }}
                          >
                            Reset
                          </Button>
                        )}
                      </dd>
                      {pending?.id === id && (
                        <p className="cmd-warn" role="alert">
                          {pending.message}{' '}
                          {pending.combo && (
                            <Button
                              size="small"
                              onClick={() => {
                                assignKey(id, pending.combo!)
                                setPending(null)
                              }}
                            >
                              Replace
                            </Button>
                          )}
                        </p>
                      )}
                    </div>
                  )
                })}
            </dl>
          </section>
        ))}
        {[...new Set(fixed.map((entry) => entry.group))].map((group) => (
          <section key={group}>
            <h3 className="cmd-group-title">{group}</h3>
            <dl className="cmd-shortcuts">
              {fixed
                .filter((entry) => entry.group === group)
                .map((entry) => (
                  <div key={entry.label}>
                    <dt>{entry.label}</dt>
                    <dd>
                      <kbd>{entry.keys}</kbd>
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        ))}
        {unavailable.length > 0 && (
          <section>
            <h3 className="cmd-group-title">Not applicable</h3>
            <dl className="cmd-shortcuts">
              {unavailable.map((entry) => (
                <div key={entry.name}>
                  <dt>{entry.name}</dt>
                  <dd>{entry.reason}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <div className="cmd-footer">
          <Button
            onClick={() => {
              setPending(null)
              resetKeys()
            }}
          >
            Reset all to defaults
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
