import { useEffect } from 'react'
import { create } from 'zustand'
import { api, apiMode, ApiClientError, type PackageState } from '../../api'
import { navigate } from '../../routing'
import { useWorkspaceStore } from '../../store/workspace'
import { flushNotes, hasPendingNotes } from '../notes/notesStore'
import { isDirty, useSourceStore } from '../source/useSourceWorkspace'
import { flushTextEdits, hasTextDraft } from '../source/textEdits'
import { useCommands } from '../keyboard/manager'

interface NativeDocuments {
  open(): Promise<string | null>
  save(): Promise<string | null>
  onOpen(listener: (path: string) => void): () => void
  onSave(listener: (saveAs: boolean) => void): () => void
}

declare global {
  interface Window {
    paperOSDocuments?: NativeDocuments
  }
}

const recentKey = 'slideforge.recentProjects'

export function recentProjects(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    return Array.isArray(parsed)
      ? parsed
          .filter((item): item is string => typeof item === 'string')
          .slice(0, 5)
      : []
  } catch {
    return []
  }
}

export function rememberProject(path: string) {
  const next = [
    path,
    ...recentProjects().filter((item) => item !== path),
  ].slice(0, 5)
  localStorage.setItem(recentKey, JSON.stringify(next))
  return next
}

interface DocumentState {
  info: PackageState | null
  busy: 'opening' | 'saving' | null
  error: string | null
}

export const useDocumentStore = create<DocumentState>(() => ({
  info: null,
  busy: null,
  error: null,
}))

const report = (error: unknown) => {
  useDocumentStore.setState({
    error:
      error instanceof ApiClientError
        ? `${error.code}: ${error.message}`
        : error instanceof Error
          ? error.message
          : String(error),
  })
}

function hasUnsavedEdits() {
  return (
    hasPendingNotes() ||
    hasTextDraft() ||
    Object.values(useSourceStore.getState().buffers).some(
      (buffer) => isDirty(buffer) || buffer.saving,
    )
  )
}

let statusRequest = 0
let changeRevision = 0
async function refreshStatus() {
  if (apiMode !== 'live' || !useWorkspaceStore.getState().project) return
  const current = ++statusRequest
  const epoch = useWorkspaceStore.getState().projectEpoch
  const revision = changeRevision
  const active = () =>
    current === statusRequest &&
    epoch === useWorkspaceStore.getState().projectEpoch
  try {
    const info = await api.packageState()
    if (active())
      useDocumentStore.setState({
        info: {
          ...info,
          dirty: info.dirty || (!!info.path && revision !== changeRevision),
        },
      })
  } catch (error) {
    if (active()) report(error)
  }
}

let pending = Promise.resolve()
function enqueue(
  busy: NonNullable<DocumentState['busy']>,
  action: () => Promise<void>,
) {
  pending = pending.then(async () => {
    useDocumentStore.setState({ busy, error: null })
    try {
      await action()
    } catch (error) {
      report(error)
    } finally {
      useDocumentStore.setState({ busy: null })
    }
  })
  return pending
}

/** Saves pending notes and slide text, then asks before other unsaved work is dropped. */
export async function confirmLeave() {
  await flushNotes()
  await flushTextEdits()
  return (
    !(hasUnsavedEdits() || useDocumentStore.getState().info?.dirty) ||
    window.confirm('Discard unsaved changes to this presentation?')
  )
}

export function openDocument(path?: string) {
  return enqueue('opening', async () => {
    const target = path ?? (await window.paperOSDocuments?.open())
    if (!target) return
    if (useWorkspaceStore.getState().loading) {
      await new Promise<void>((resolve) => {
        const stop = useWorkspaceStore.subscribe((state) => {
          if (state.loading) return
          stop()
          resolve()
        })
      })
    }
    if (!(await confirmLeave())) return
    const epoch = useWorkspaceStore.getState().projectEpoch
    await useWorkspaceStore.getState().load(target)
    const opened = useWorkspaceStore.getState()
    if (
      opened.error ||
      opened.projectEpoch === epoch ||
      opened.loadedPath !== target
    )
      return
    useDocumentStore.setState({ info: null })
    rememberProject(target)
    navigate('/workspace')
    await refreshStatus()
  })
}

export function saveDocument(saveAs = false) {
  if (apiMode !== 'live' || useDocumentStore.getState().busy) return
  void enqueue('saving', async () => {
    if (!useWorkspaceStore.getState().project) return
    const current = useDocumentStore.getState().info
    let path: string | undefined
    if (saveAs || !current?.path) {
      const title =
        useWorkspaceStore.getState().project?.manifest.title ?? 'Untitled'
      const browserDefault = `${title.replace(/[<>:"/\\|?*]/g, '-').trim()}.pos`
      const chosen = window.paperOSDocuments
        ? await window.paperOSDocuments.save()
        : window.prompt(
            'Save As — path on the Kernova Slides backend',
            browserDefault,
          )
      if (!chosen?.trim()) return
      path = chosen.trim()
      if (!/\.pos$/i.test(path))
        throw new Error('Choose a destination ending in .pos.')
    }
    await flushTextEdits()
    await Promise.all([useSourceStore.getState().saveAll(), flushNotes()])
    if (hasUnsavedEdits()) {
      throw new Error(
        'Could not save the presentation. Resolve unsaved source or notes changes and try again.',
      )
    }
    statusRequest++
    const revision = changeRevision
    const info = await api.savePackage(path)
    const changedDuringSave = revision !== changeRevision
    useDocumentStore.setState({
      info: { ...info, dirty: info.dirty || changedDuringSave },
    })
    if (changedDuringSave) await refreshStatus()
    if (info.path) rememberProject(info.path)
  })
}

export function useDocumentSession() {
  const epoch = useWorkspaceStore((state) => state.projectEpoch)
  const projectLoaded = useWorkspaceStore((state) => state.project !== null)

  useEffect(() => {
    if (apiMode !== 'live' || !projectLoaded) return
    if (useDocumentStore.getState().busy !== 'opening') void refreshStatus()
    let timer: number | undefined
    const schedule = () => {
      if (!useDocumentStore.getState().info?.path) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void refreshStatus(), 200)
    }
    const unsubscribe = api.subscribe((event) => {
      if (event.name === 'file.changed' || event.name === 'project.reloaded') {
        changeRevision++
        const current = useDocumentStore.getState().info
        if (current?.path)
          useDocumentStore.setState({ info: { ...current, dirty: true } })
        schedule()
      }
    })
    window.addEventListener('focus', schedule)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', schedule)
      unsubscribe()
    }
  }, [epoch, projectLoaded])

  useEffect(() => {
    if (apiMode !== 'live') return
    const bridge = window.paperOSDocuments
    const stopOpen = bridge?.onOpen((path) => void openDocument(path))
    const stopSave = bridge?.onSave(saveDocument)
    const warn = (event: BeforeUnloadEvent) => {
      if (
        hasUnsavedEdits() ||
        useDocumentStore.getState().info?.dirty ||
        useDocumentStore.getState().busy === 'saving'
      ) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      stopOpen?.()
      stopSave?.()
      window.removeEventListener('beforeunload', warn)
    }
  }, [])

  const inWorkspace = () =>
    apiMode === 'live' && window.location.pathname === '/workspace'
  useCommands({
    'file.save': {
      enabled: inWorkspace,
      // Without a package yet, the editor saves its source file instead.
      run: () => {
        if (!useDocumentStore.getState().info?.path) return false
        saveDocument()
      },
    },
    'file.saveAs': { enabled: inWorkspace, run: () => void saveDocument(true) },
  })
}
