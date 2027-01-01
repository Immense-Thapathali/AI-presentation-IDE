import { create } from 'zustand'
import { isMac } from '../commands/shortcuts'
import { comboId, formatCombo, parseCombo } from './combos'
import {
  COMMAND_IDS,
  COMMANDS,
  type CommandContext,
  type CommandId,
} from './commands'

export const KEYBINDINGS_STORAGE_KEY = 'slideforge.keybindings.v1'

type Platform = 'mac' | 'other'
export type Overrides = Partial<
  Record<CommandId, Partial<Record<Platform, string[]>>>
>

const platform = (mac: boolean): Platform => (mac ? 'mac' : 'other')

function load(): Overrides {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(KEYBINDINGS_STORAGE_KEY) ?? '{}',
    )
    const overrides: Overrides = {}
    for (const id of COMMAND_IDS) {
      const entry = (stored as Overrides)?.[id]
      for (const name of ['mac', 'other'] as const) {
        const keys = entry?.[name]
        if (Array.isArray(keys) && keys.every((key) => typeof key === 'string'))
          overrides[id] = { ...overrides[id], [name]: keys }
      }
    }
    return overrides
  } catch {
    return {}
  }
}

function commit(overrides: Overrides) {
  try {
    localStorage.setItem(KEYBINDINGS_STORAGE_KEY, JSON.stringify(overrides))
  } catch {
    // Custom shortcuts then last for this page only.
  }
  useBindings.setState({ overrides })
}

export const useBindings = create<{ overrides: Overrides }>(() => ({
  overrides: load(),
}))

export function defaultKeys(id: CommandId, mac = isMac()) {
  return (mac ? COMMANDS[id].mac : undefined) ?? COMMANDS[id].keys
}

export function keysFor(id: CommandId, mac = isMac()) {
  return (
    useBindings.getState().overrides[id]?.[platform(mac)] ??
    defaultKeys(id, mac)
  )
}

/** Platform label of a command's shortcuts, or '' when it has none. */
export function shortcutFor(id: CommandId, mac = isMac()) {
  return keysFor(id, mac)
    .map((key) => formatCombo(key, mac))
    .join(' / ')
}

// The source editor deliberately takes over global keys while it has focus.
const everyday: CommandContext[] = ['global', 'workspace', 'navigator']
const overlaps = (a: CommandContext, b: CommandContext) =>
  a === b || (everyday.includes(a) && everyday.includes(b))

/** Commands that would compete with `id` for `combo`. */
export function conflictsFor(id: CommandId, combo: string, mac = isMac()) {
  const wanted = comboId(combo, mac)
  return COMMAND_IDS.filter(
    (other) =>
      other !== id &&
      overlaps(COMMANDS[id].context, COMMANDS[other].context) &&
      keysFor(other, mac).some((key) => comboId(key, mac) === wanted),
  )
}

export function findConflicts(mac = isMac()) {
  return COMMAND_IDS.flatMap((id) =>
    keysFor(id, mac).flatMap((combo) => {
      const others = conflictsFor(id, combo, mac)
      return others.length ? [{ id, combo, others }] : []
    }),
  )
}

/** A note for shortcuts that the browser or system may take first. */
export function reservedNote(combo: string, mac = isMac()) {
  const { mod, alt, shift, key } = parseCombo(combo)
  if (!mod || alt) return null
  if (['n', 't', 'w'].includes(key))
    return 'Browsers keep this shortcut; it reaches the desktop app only.'
  if (mac && !shift && ['h', 'm', 'q'].includes(key))
    return 'macOS uses this shortcut for the window or app.'
  return null
}

export function setKeys(id: CommandId, keys: string[], mac = isMac()) {
  const { overrides } = useBindings.getState()
  commit({
    ...overrides,
    [id]: { ...overrides[id], [platform(mac)]: keys },
  })
}

/** Gives `combo` to `id`, taking it away from any competing command. */
export function assignKey(id: CommandId, combo: string, mac = isMac()) {
  const wanted = comboId(combo, mac)
  for (const other of conflictsFor(id, combo, mac))
    setKeys(
      other,
      keysFor(other, mac).filter((key) => comboId(key, mac) !== wanted),
      mac,
    )
  setKeys(id, [combo], mac)
}

export function resetKeys(id?: CommandId) {
  const next = { ...useBindings.getState().overrides }
  for (const key of id ? [id] : COMMAND_IDS) delete next[key]
  commit(next)
}
