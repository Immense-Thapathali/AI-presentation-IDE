import { useEffect, useRef, useState } from 'react'
import { api, type SlideId } from '../../api'
import { editNotes, readNotes, saveNotes, useNotesStore } from './notesStore'
import './notes.css'

const SAVE_DELAY_MS = 700

/**
 * Speaker notes for one slide, stored in its slide.json.
 * Mount with the slide id as key; a pending edit is saved on unmount.
 */
export function NotesPane({
  slideId,
  onError,
}: {
  slideId: SlideId
  /** Reports a save that failed after the pane moved to another slide. */
  onError?: (message: string) => void
}) {
  const draft = useNotesStore((state) => state.drafts[slideId])
  const saved = useNotesStore((state) => state.saved[slideId])
  const [loadError, setLoadError] = useState(false)
  const text = draft?.text ?? saved
  const reportError = useRef(onError)
  useEffect(() => {
    reportError.current = onError
  })

  useEffect(() => {
    let current = true
    const read = () =>
      void readNotes(slideId).then(
        () => current && setLoadError(false),
        () => current && setLoadError(true),
      )
    read()
    const unsubscribe = api.subscribe((event) => {
      if (
        event.name === 'file.changed' &&
        event.data.path === `slides/${slideId}/slide.json`
      )
        read()
    })
    return () => {
      current = false
      unsubscribe()
      void saveNotes(slideId).then(() => {
        const error = useNotesStore.getState().drafts[slideId]?.error
        if (error) reportError.current?.(`Notes were not saved. ${error}`)
      })
    }
  }, [slideId])

  useEffect(() => {
    if (draft?.text === undefined) return
    const timer = window.setTimeout(
      () => void saveNotes(slideId),
      SAVE_DELAY_MS,
    )
    return () => window.clearTimeout(timer)
  }, [draft?.text, slideId])

  return (
    <section className="notes-pane" aria-label="Notes">
      {loadError && !draft ? (
        <p className="notes-message" role="status">
          Speaker notes are unavailable. Check this slide’s slide.json.
        </p>
      ) : (
        <textarea
          aria-label="Speaker notes"
          placeholder={
            text === undefined ? 'Loading notes…' : 'Click to add notes'
          }
          value={text ?? ''}
          readOnly={text === undefined}
          onChange={(event) => editNotes(slideId, event.target.value)}
          onBlur={() => void saveNotes(slideId)}
        />
      )}
      {draft?.error && (
        <p className="notes-message" data-tone="error" role="alert">
          Notes were not saved. {draft.error}
          <button type="button" onClick={() => void saveNotes(slideId)}>
            Save again
          </button>
        </p>
      )}
    </section>
  )
}
