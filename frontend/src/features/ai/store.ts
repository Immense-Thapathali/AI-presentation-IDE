import { create } from 'zustand'
import type { Diagnostic, SlideId } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'

interface AiState {
  open: boolean
  draft: string
  /** The latest accepted AI edit per slide, for Undo. */
  applied: Record<SlideId, { path: string; checkpointId: string }>
  show: (draft?: string) => void
  close: () => void
  setDraft: (draft: string) => void
}

export const useAiStore = create<AiState>((set) => ({
  open: false,
  draft: '',
  applied: {},
  show: (draft) =>
    set((s) => ({ open: true, draft: draft?.slice(0, 4000) ?? s.draft })),
  close: () => set({ open: false }),
  setDraft: (draft) => set({ draft }),
}))

useWorkspaceStore.subscribe((next, previous) => {
  if (
    next.loadedPath === previous.loadedPath &&
    next.projectEpoch === previous.projectEpoch
  )
    return
  useAiStore.setState({ draft: '', applied: {} })
})

export function fixPrompt(problem: Diagnostic): string {
  const location = problem.file
    ? ` (${problem.file}${problem.line ? `, line ${problem.line}` : ''})`
    : ''
  return `Fix this build ${problem.severity}${location}:\n${problem.message}`
}
