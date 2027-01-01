/** Runs slide edits from the inspector one at a time, each on the last result. */
let pending: Promise<unknown> = Promise.resolve()
const commits = new Set<Promise<unknown>>()

/** Typing in a slide text field that is not in the source yet. */
export interface TextDraft {
  value: string
  /** Texts the source may hold for it: where it started and what was sent. */
  known: string[]
}
/** Drafts of the open panel. */
export const openDrafts = new Set<TextDraft>()

export function queueTextEdit<T>(edit: () => Promise<T>): Promise<T> {
  const result = pending.then(edit)
  pending = result.catch(() => {})
  return result
}

/** Makes saving wait for an edit, including the handling of its result. */
export function trackTextEdit<T>(edit: Promise<T>): Promise<T> {
  const done = edit
    .catch(() => {})
    .finally(() => {
      commits.delete(done)
    })
  commits.add(done)
  return edit
}

export const hasTextDraft = () => openDrafts.size > 0

async function settled() {
  while (commits.size) await Promise.all(commits)
  await pending
}

/** Commits the field being typed in, then waits for every queued edit. */
export async function flushTextEdits() {
  const field = document.activeElement
  if (field instanceof HTMLElement && field.matches('[data-slide-text]')) {
    field.blur()
    await settled()
    if (field.isConnected && document.activeElement === document.body)
      field.focus()
  }
  await settled()
}
