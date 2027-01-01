/**
 * Shortcut strings such as `Mod+Shift+S`. `Mod` is ⌘ on macOS and Ctrl
 * elsewhere; `Ctrl` is the Control key on every platform.
 */
export interface Combo {
  mod: boolean
  ctrl: boolean
  alt: boolean
  shift: boolean
  key: string
}

// With a modifier held, punctuation and digits report a shifted or composed
// `key`, so the physical key is used instead.
const CODE_KEYS: Record<string, string> = {
  BracketRight: ']',
  BracketLeft: '[',
  Quote: "'",
  Semicolon: ';',
  Backquote: '`',
  Equal: '=',
  Minus: '-',
  Comma: ',',
  Period: '.',
  Slash: '/',
  NumpadAdd: 'plus',
  NumpadSubtract: '-',
}
const SHIFTED: Record<string, string> = { '}': ']', '{': '[' }

const name = (key: string) =>
  key === ' ' ? 'space' : key === '+' ? 'plus' : key.toLowerCase()

export function parseCombo(combo: string): Combo {
  const parts = combo.split('+')
  const key = parts.pop() ?? ''
  const has = (part: string) => parts.includes(part)
  return {
    mod: has('Mod'),
    ctrl: has('Ctrl'),
    alt: has('Alt'),
    shift: has('Shift'),
    key: name(key),
  }
}

export function eventKey(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code)
    if (digit) return digit[1]
    const physical = CODE_KEYS[event.code]
    if (physical) return physical
    // Alt composes other characters on macOS.
    const letter = /^Key([A-Z])$/.exec(event.code)
    if (letter && event.altKey) return letter[1].toLowerCase()
    return SHIFTED[event.key] ?? name(event.key)
  }
  return name(event.key)
}

export function matchesCombo(
  event: KeyboardEvent,
  combo: string,
  mac: boolean,
  anyShift = false,
) {
  const wanted = parseCombo(combo)
  if (eventKey(event) !== wanted.key || event.altKey !== wanted.alt)
    return false
  if (wanted.ctrl) {
    if (!event.ctrlKey || event.metaKey) return false
  } else if (mac) {
    if (event.metaKey !== wanted.mod || event.ctrlKey) return false
  } else if ((event.ctrlKey || event.metaKey) !== wanted.mod) {
    return false
  }
  // A character such as `?` or `<` already implies how Shift was held.
  const implied =
    anyShift ||
    (!wanted.shift &&
      !wanted.mod &&
      !wanted.ctrl &&
      !wanted.alt &&
      wanted.key.length === 1 &&
      !/[a-z]/.test(wanted.key))
  return implied || event.shiftKey === wanted.shift
}

/** The shortcut string for a key press, or null while only modifiers are held. */
export function comboFromEvent(event: KeyboardEvent, mac: boolean) {
  if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(event.key))
    return null
  const key = eventKey(event)
  const parts: string[] = []
  if (mac && event.ctrlKey) parts.push('Ctrl')
  if (mac ? event.metaKey : event.ctrlKey || event.metaKey) parts.push('Mod')
  if (event.altKey) parts.push('Alt')
  const character = key.length === 1 && !/[a-z]/.test(key)
  if (event.shiftKey && (parts.length || !character)) parts.push('Shift')
  const label =
    key.length === 1
      ? key.toUpperCase()
      : key === 'space'
        ? 'Space'
        : key === 'plus'
          ? 'plus'
          : event.key
  return [...parts, label].join('+')
}

const KEY_LABELS: Record<string, string> = {
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  pageup: 'Page Up',
  pagedown: 'Page Down',
  escape: 'Esc',
  space: 'Space',
  plus: '+',
  delete: 'Delete',
  backspace: 'Backspace',
  enter: 'Enter',
  home: 'Home',
  end: 'End',
}

export function formatCombo(combo: string, mac: boolean) {
  const { mod, ctrl, alt, shift, key } = parseCombo(combo)
  const shown = KEY_LABELS[key] ?? key.toUpperCase()
  if (mac)
    return `${ctrl ? '⌃' : ''}${alt ? '⌥' : ''}${shift ? '⇧' : ''}${mod ? '⌘' : ''}${shown}`
  return [
    mod || ctrl ? 'Ctrl' : '',
    alt ? 'Alt' : '',
    shift ? 'Shift' : '',
    shown,
  ]
    .filter(Boolean)
    .join('+')
}

/** Identity of a shortcut on a platform, for finding conflicts. */
export function comboId(combo: string, mac: boolean) {
  const { mod, ctrl, alt, shift, key } = parseCombo(combo)
  const command = mac && mod
  const control = mac ? ctrl : mod || ctrl
  return `${control}${command}${alt}${shift}:${key}`
}
