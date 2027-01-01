/** Runs slide edits from the inspector one at a time, each on the last result. */
let pending: Promise<unknown> = Promise.resolve()

const FIELD = '[data-slide-text]'

export function queueTextEdit<T>(edit: () => Promise<T>): Promise<T> {
  const result = pending.then(edit)
  pending = result.catch(() => {})
  return result
}

/** Whether a slide text field holds typing that is not in the source yet. */
export const hasTextDraft = () =>
  !!document.querySelector(`${FIELD}[data-draft]`)

/** Commits the field being typed in, then waits for every queued edit. */
export async function flushTextEdits() {
  const field = document.activeElement
  if (field instanceof HTMLElement && field.matches(FIELD)) {
    field.blur()
    await pending
    if (field.isConnected && document.activeElement === document.body)
      field.focus()
  }
  await pending
}
