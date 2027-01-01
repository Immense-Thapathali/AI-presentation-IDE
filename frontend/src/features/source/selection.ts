/**
 * Multi-slide selection and the slide clipboard. The workspace's `selectedId`
 * stays the current slide; the extra selection lapses when another slide
 * becomes current.
 */
import { create } from 'zustand'
import type { SlideId } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'

interface Selection {
  ids: SlideId[]
  /** Where a range selection started. */
  anchor: SlideId | null
  clipboard: { ids: SlideId[]; cut: boolean } | null
}

export const useSelection = create<Selection>(() => ({
  ids: [],
  anchor: null,
  clipboard: null,
}))

const deck = () =>
  (useWorkspaceStore.getState().project?.slides ?? []).map((slide) => slide.id)

/** The selected slides in deck order. */
export function selectedSlides(
  ids = useSelection.getState().ids,
  current = useWorkspaceStore.getState().selectedId,
) {
  if (!current) return []
  return ids.includes(current)
    ? deck().filter((id) => ids.includes(id))
    : [current]
}

/** Selects `ids` and makes `current` (one of them) the current slide. */
export function select(
  ids: SlideId[],
  current: SlideId,
  anchor: SlideId = current,
) {
  useSelection.setState({ ids, anchor })
  useWorkspaceStore.getState().setSelectedId(current)
}

export function toggleSelected(id: SlideId) {
  const selected = selectedSlides()
  if (!selected.includes(id)) return select([...selected, id], id)
  const rest = selected.filter((other) => other !== id)
  if (!rest.length) return
  const current = useWorkspaceStore.getState().selectedId
  select(rest, current && current !== id ? current : rest.at(-1)!)
}

/** Selects from the anchor to `id`, following `order` (the visible rows). */
export function selectRange(id: SlideId, order: SlideId[] = deck()) {
  const { ids, anchor } = useSelection.getState()
  const current = useWorkspaceStore.getState().selectedId
  const start = anchor && ids.includes(current ?? '') ? anchor : (current ?? id)
  const a = order.indexOf(start)
  const b = order.indexOf(id)
  if (a < 0 || b < 0) return select([id], id)
  select(order.slice(Math.min(a, b), Math.max(a, b) + 1), id, start)
}

export function clearSelection() {
  useSelection.setState({ ids: [], anchor: null })
}

useWorkspaceStore.subscribe((next, previous) => {
  if (
    next.loadedPath !== previous.loadedPath ||
    next.projectEpoch !== previous.projectEpoch
  )
    useSelection.setState({ ids: [], anchor: null, clipboard: null })
})
