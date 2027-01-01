/**
 * The one keyboard listener. Screens register handlers for command ids; the
 * manager resolves shortcuts, focus context and text entry.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import { isMac } from '../commands/shortcuts'
import { keysFor } from './bindings'
import { eventKey, matchesCombo, parseCombo } from './combos'
import {
  COMMAND_IDS,
  COMMANDS,
  type CommandDefinition,
  type CommandId,
} from './commands'

export interface CommandHandler {
  /** Return false when the key is not used, leaving it to the browser. */
  run: (event: KeyboardEvent) => unknown
  enabled?: boolean | (() => boolean)
  /** Takes Enter or Space even though a button has the focus. */
  overActivation?: (event: KeyboardEvent) => boolean
  release?: () => void
}
export type CommandHandlers = Partial<Record<CommandId, CommandHandler>>

const registry: { current: CommandHandlers }[] = []

const TEXT_ENTRY =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, .monaco-editor'
const ACTIVATABLE =
  'button, a, summary, [role="button"], [role="option"], [role="tab"], [role="menuitem"]'
const VIDEO_KEYS = [
  'space',
  'enter',
  'arrowleft',
  'arrowright',
  'arrowup',
  'arrowdown',
  'home',
  'end',
]

const within = (target: EventTarget | null, selector: string) =>
  target instanceof Element && !!target.closest(selector)

export const isTextEntry = (target: EventTarget | null) =>
  within(target, TEXT_ENTRY) ||
  (target instanceof HTMLElement && target.isContentEditable)

const focusBound = (definition: CommandDefinition) =>
  definition.context === 'navigator' || definition.context === 'editor'

const rank = (definition: CommandDefinition) =>
  focusBound(definition) ? 2 : definition.context === 'global' ? 0 : 1

function handlerFor(id: CommandId) {
  for (let index = registry.length - 1; index >= 0; index--) {
    const handler = registry[index].current[id]
    if (handler) return handler
  }
  return undefined
}

function allowed(
  definition: CommandDefinition,
  handler: CommandHandler,
  event: KeyboardEvent,
) {
  const { target } = event
  const { enabled = true } = handler
  if (!(typeof enabled === 'function' ? enabled() : enabled)) return false
  if (focusBound(definition)) {
    if (!within(target, `[data-key-context="${definition.context}"]`))
      return false
  }
  if (
    !definition.input &&
    definition.context !== 'editor' &&
    isTextEntry(target)
  )
    return false
  if (
    !definition.dialog &&
    document.querySelector('dialog[open], [aria-modal="true"], [role="menu"]')
  )
    return false
  if (event.ctrlKey || event.metaKey || event.altKey) return true
  const key = eventKey(event)
  if (VIDEO_KEYS.includes(key) && within(target, 'video')) return false
  if (
    (key === 'enter' || key === 'space') &&
    within(target, ACTIVATABLE) &&
    !handler.overActivation?.(event)
  ) {
    // A held key would click the button again and again.
    if (event.repeat) event.preventDefault()
    return false
  }
  return true
}

function dispatch(event: KeyboardEvent, capture: boolean) {
  if (event.defaultPrevented || event.isComposing) return
  // The shortcut reference is reading a new key.
  if (within(event.target, '[data-key-recorder]')) return
  const mac = isMac()
  const matches = COMMAND_IDS.filter((id) => {
    const definition = COMMANDS[id]
    return (
      !!definition.capture === capture &&
      keysFor(id, mac).some((key) =>
        matchesCombo(event, key, mac, definition.anyShift),
      )
    )
  }).sort((a, b) => rank(COMMANDS[b]) - rank(COMMANDS[a]))

  for (const id of matches) {
    const definition = COMMANDS[id]
    const handler = handlerFor(id)
    if (!handler || !allowed(definition, handler, event)) continue
    // Claimed even on repeat, so the browser never prints or leaves the page.
    if (event.repeat && !definition.repeat) {
      event.preventDefault()
      return
    }
    if (handler.run(event) === false) continue
    event.preventDefault()
    if (capture) event.stopPropagation()
    return
  }
}

const onCapture = (event: KeyboardEvent) => dispatch(event, true)
const onBubble = (event: KeyboardEvent) => dispatch(event, false)
function onKeyUp(event: KeyboardEvent) {
  const released = eventKey(event)
  for (const id of COMMAND_IDS) {
    const handler = handlerFor(id)
    if (
      handler?.release &&
      keysFor(id).some((key) => parseCombo(key).key === released)
    )
      handler.release()
  }
}

export function registerCommands(handlers: { current: CommandHandlers }) {
  if (!registry.length) {
    window.addEventListener('keydown', onCapture, true)
    window.addEventListener('keydown', onBubble)
    window.addEventListener('keyup', onKeyUp)
  }
  registry.push(handlers)
  return () => {
    registry.splice(registry.indexOf(handlers), 1)
    if (registry.length) return
    window.removeEventListener('keydown', onCapture, true)
    window.removeEventListener('keydown', onBubble)
    window.removeEventListener('keyup', onKeyUp)
  }
}

/** Handles commands while the calling component is mounted. */
export function useCommands(
  handlers: CommandHandlers,
  /** Runs before any of these handlers. */
  before?: (id: CommandId) => void,
) {
  const current = useRef<CommandHandlers>({})
  useLayoutEffect(() => {
    current.current = before
      ? Object.fromEntries(
          Object.entries(handlers).map(([id, handler]) => [
            id,
            {
              ...handler,
              run: (event: KeyboardEvent) => {
                before(id as CommandId)
                return handler.run(event)
              },
            },
          ]),
        )
      : handlers
  })
  useEffect(() => registerCommands(current), [])
}
