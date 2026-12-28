import type { Deck, ViewState } from './model'

let activeDeck: Deck | null = null

export function setPresentation(deck: Deck | null) {
  activeDeck = deck
}

export function getPresentation() {
  return activeDeck
}

export function beginPresentation(input: Omit<Deck, 'id' | 'startedAt'>) {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  setPresentation({ ...input, id, startedAt: Date.now() })
}

export type SessionMessage =
  | { type: 'request' }
  | { type: 'state'; state: ViewState }
  | { type: 'ended' }
  | {
      type: 'interactive-parameters'
      slideId: string
      values: Record<string, number | boolean | string>
    }

export function openChannel(id: string) {
  try {
    return typeof BroadcastChannel === 'undefined'
      ? null
      : new BroadcastChannel(`slideforge-presenter:${id}`)
  } catch {
    return null
  }
}
