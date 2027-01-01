import { Hash } from 'lucide-react'
import { useState } from 'react'
import {
  DEFAULT_SLIDE_NUMBERS,
  MAX_SLIDE_NUMBER_START,
  type SlideNumberPosition,
  type SlideNumberSettings,
} from '../../../../backend/src/core/slide-numbers'
import { RibbonButton } from '../../components/Ribbon'
import { api } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'
import { Dialog, DialogHeader } from '../commands/Dialog'

function SlideNumbersDialog({
  initial,
  onClose,
}: {
  initial: SlideNumberSettings
  onClose: () => void
}) {
  const run = useWorkspaceStore((state) => state.run)
  const [enabled, setEnabled] = useState(initial.enabled)
  const [position, setPosition] = useState(initial.position)
  const [start, setStart] = useState(String(initial.start))
  const [skipTitle, setSkipTitle] = useState(initial.skipTitle)
  const value = Number(start)
  const valid =
    start.trim() !== '' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_SLIDE_NUMBER_START

  const save = () => {
    const slideNumbers = { enabled, position, start: value, skipTitle }
    void run(async () => {
      const project = await api.updateProjectSettings({ slideNumbers })
      useWorkspaceStore.setState({ project })
    })
    onClose()
  }

  return (
    <Dialog title="Slide numbers" onClose={onClose}>
      <DialogHeader title="Slide numbers" onClose={onClose} />
      <form
        className="cmd-body"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (valid) save()
        }}
      >
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />{' '}
          Show slide numbers
        </label>
        <label>
          Position{' '}
          <select
            value={position}
            onChange={(event) =>
              setPosition(event.target.value as SlideNumberPosition)
            }
          >
            <option value="left">Bottom left</option>
            <option value="center">Bottom centre</option>
            <option value="right">Bottom right</option>
          </select>
        </label>
        <label>
          Start at{' '}
          <input
            type="number"
            min={0}
            max={MAX_SLIDE_NUMBER_START}
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={skipTitle}
            onChange={(event) => setSkipTitle(event.target.checked)}
          />{' '}
          Leave the first (title) slide unnumbered
        </label>
        <p>
          <small>
            Numbers follow slide order and appear in the preview, slide show and
            exported PDF. Beamer decks need a rebuild to hide the theme’s own
            numbers.
          </small>
        </p>
        <footer className="cmd-footer">
          <button
            type="button"
            className="button button-ghost"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="button button-primary"
            disabled={!valid}
          >
            Save
          </button>
        </footer>
      </form>
    </Dialog>
  )
}

export function SlideNumbersButton({ disabled }: { disabled: boolean }) {
  const settings = useWorkspaceStore(
    (state) => state.project?.manifest.settings.slideNumbers,
  )
  const [open, setOpen] = useState(false)
  return (
    <>
      <RibbonButton
        size="large"
        icon={Hash}
        label="Numbers"
        name="Slide numbers"
        tip="Show and place slide numbers"
        disabled={disabled}
        onClick={() => setOpen(true)}
      />
      {open && (
        <SlideNumbersDialog
          initial={settings ?? DEFAULT_SLIDE_NUMBERS}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
