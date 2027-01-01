import { create } from 'zustand'

/** One undoable slide change. Both directions throw when they cannot apply. */
export interface SlideChange {
  label: string
  undo: () => Promise<unknown>
  redo: () => Promise<unknown>
}

interface SlideHistory {
  past: SlideChange[]
  future: SlideChange[]
  applying: boolean
}

const LIMIT = 50

export const useSlideHistory = create<SlideHistory>(() => ({
  past: [],
  future: [],
  applying: false,
}))

let batch: SlideChange[] | null = null

export function clearSlideHistory() {
  batch = null
  useSlideHistory.setState({ past: [], future: [], applying: false })
}

export function recordChange(change: SlideChange) {
  if (batch) batch.push(change)
  else
    useSlideHistory.setState(({ past }) => ({
      past: [...past, change].slice(-LIMIT),
      future: [],
    }))
}

/** Records every change made by `action` as a single undo step. */
export async function asOneChange<T>(label: string, action: () => Promise<T>) {
  if (batch) return action()
  const changes: SlideChange[] = (batch = [])
  try {
    return await action()
  } finally {
    // Cleared when the project changed while the action ran.
    if (batch === changes) {
      batch = null
      if (changes.length)
        recordChange({
          label,
          undo: async () => {
            for (const change of [...changes].reverse()) await change.undo()
          },
          redo: async () => {
            for (const change of changes) await change.redo()
          },
        })
    }
  }
}

/**
 * Undoes or redoes one step. `apply` runs it and reports success; after a
 * failure the deck no longer matches the history, so the history is dropped.
 */
export async function stepHistory(
  direction: 'undo' | 'redo',
  apply: (operation: () => Promise<unknown>) => Promise<boolean>,
) {
  const { past, future, applying } = useSlideHistory.getState()
  const from = direction === 'undo' ? past : future
  const change = from.at(-1)
  if (!change || applying) return
  useSlideHistory.setState({ applying: true })
  const ok = await apply(change[direction])
  const current = useSlideHistory.getState()
  if (!current.applying) return
  if (!ok) return clearSlideHistory()
  useSlideHistory.setState(
    direction === 'undo'
      ? {
          past: current.past.slice(0, -1),
          future: [...current.future, change],
          applying: false,
        }
      : {
          past: [...current.past, change],
          future: current.future.slice(0, -1),
          applying: false,
        },
  )
}
