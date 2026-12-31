import { createRef } from 'react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'
import { SourceEditor, type SourceEditorHandle } from './SourceEditor'
import { isDirty, useSourceStore } from './useSourceWorkspace'

const path = 'slides/001-title/slide.tex'
const original = 'one\r\ntwo\r\n'
const buffer = () => useSourceStore.getState().buffers[path]
const mount = async () => {
  const handle = createRef<SourceEditorHandle>()
  const view = render(<SourceEditor ref={handle} engine="beamer" />)
  await screen.findByRole('textbox', { name: `Source editor: ${path}` })
  return { ...view, editor: handle.current! }
}

// jsdom has no text layout, which CodeMirror measures.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList

beforeEach(async () => {
  vi.spyOn(api, 'readFile').mockResolvedValue({
    path,
    content: original,
    expectedHash: 'hash',
  })
  useWorkspaceStore.setState((state) => ({
    projectEpoch: state.projectEpoch + 1,
  }))
  await useSourceStore.getState().openFile({ path })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('reopens a CRLF file without an edit and keeps CRLF in edits', async () => {
  const setContent = vi.spyOn(useSourceStore.getState(), 'setContent')
  const first = await mount()
  first.unmount()
  const { editor } = await mount()
  expect(setContent).not.toHaveBeenCalled()
  expect(isDirty(buffer())).toBe(false)

  act(() => editor.insertAtCursor('new\n'))
  await waitFor(() => expect(buffer().content).toBe(`new\r\n${original}`))
  act(() => editor.undo())
  expect(isDirty(buffer())).toBe(false)
})

it('keeps undo history when the editor is unmounted by a view change', async () => {
  const first = await mount()
  act(() => first.editor.insertAtCursor('added '))
  expect(isDirty(buffer())).toBe(true)
  first.unmount()

  const { editor } = await mount()
  act(() => editor.undo())
  expect(buffer().content).toBe(original)
})

it('shows text reloaded from disk while the editor was unmounted', async () => {
  const first = await mount()
  first.unmount()
  vi.mocked(api.readFile).mockResolvedValue({
    path,
    content: 'changed\r\n',
    expectedHash: 'next',
  })
  await useSourceStore.getState().checkExternalChanges([path])
  await mount()
  await screen.findByText('changed')
  expect(isDirty(buffer())).toBe(false)
})
