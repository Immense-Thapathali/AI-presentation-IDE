import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  CircleDashed,
  CircleX,
  Copy,
  FileText,
  Film,
  Folder,
  FolderOpen,
  GripVertical,
  History,
  LoaderCircle,
  Plus,
  Trash2,
} from 'lucide-react'
import type { FileNode, SlideId, SlideSummary, SlideType } from '../../api'
import { Button, Dialog, EmptyState, IconButton, Tabs } from '../../ui'
import { useWorkspaceStore } from '../../store/workspace'
import { fileKind } from './fileIcon'
import { SlideThumbnail } from './SlideThumbnail'
import { SlideLayoutSelect } from './SlideLayoutSelect'
import { isSlideLayout } from '../../../../backend/src/engines/layouts'
import { useSourceWorkspace } from './useSourceWorkspace'
import { isVideoFile } from '../../api/videoAsset'
import './source.css'

type ExplorerTab = 'slides' | 'files'

export interface SourceExplorerProps {
  defaultTab?: ExplorerTab
  className?: string
  creating: SlideType | null
  onCreateChange: (type: SlideType | null) => void
  deleting: SlideSummary | null
  onDeleteChange: (slide: SlideSummary | null) => void
}

interface TreeEntry {
  name: string
  path: string
  directory: boolean
  children: TreeEntry[]
}

function normalise(root: FileNode | null): TreeEntry[] {
  const top: TreeEntry[] = []
  const dirs = new Map<string, TreeEntry>()
  const ensure = (path: string): TreeEntry[] => {
    if (!path) return top
    const existing = dirs.get(path)
    if (existing) return existing.children
    const parts = path.split('/')
    const entry: TreeEntry = {
      name: parts.at(-1) ?? path,
      path,
      directory: true,
      children: [],
    }
    dirs.set(path, entry)
    ensure(parts.slice(0, -1).join('/')).push(entry)
    return entry.children
  }
  const visit = (node: FileNode) => {
    if (node.type === 'directory') {
      if (node.path) ensure(node.path)
      node.children?.forEach(visit)
    } else {
      ensure(node.path.split('/').slice(0, -1).join('/')).push({
        name: node.name,
        path: node.path,
        directory: false,
        children: [],
      })
    }
  }
  if (root) visit(root)
  const sort = (items: TreeEntry[]) => {
    items.sort(
      (a, b) =>
        Number(b.directory) - Number(a.directory) ||
        a.name.localeCompare(b.name),
    )
    items.forEach((item) => sort(item.children))
  }
  sort(top)
  return top
}

const statusMeta: Record<
  SlideSummary['status'],
  { label: string; Icon: typeof CircleCheck }
> = {
  'never-built': { label: 'Never built', Icon: CircleDashed },
  stale: { label: 'Stale', Icon: History },
  building: { label: 'Building', Icon: LoaderCircle },
  ready: { label: 'Ready', Icon: CircleCheck },
  failed: { label: 'Failed', Icon: CircleX },
}

function SlideStatusChip({ status }: { status: SlideSummary['status'] }) {
  const { label, Icon } = statusMeta[status]
  return (
    <span className={`source-status source-status-${status}`}>
      <Icon size={11} aria-hidden="true" />
      {label}
    </span>
  )
}

function hasVisibleEntry(
  entries: TreeEntry[],
  expanded: Set<string>,
  path: string | null,
): boolean {
  return entries.some(
    (entry) =>
      entry.path === path ||
      (expanded.has(entry.path) &&
        hasVisibleEntry(entry.children, expanded, path)),
  )
}

function TreeRows({
  entries,
  depth,
  expanded,
  toggle,
  activePath,
  focusPath,
  setFocusPath,
  open,
}: {
  entries: TreeEntry[]
  depth: number
  expanded: Set<string>
  toggle: (path: string) => void
  activePath: string | null
  focusPath: string
  setFocusPath: (path: string) => void
  open: (path: string) => void
}) {
  return (
    <ul
      role={depth === 0 ? 'tree' : 'group'}
      aria-label={depth === 0 ? 'Project files' : undefined}
      className="source-tree"
      onKeyDown={
        depth === 0
          ? (event) => {
              if (!(event.target instanceof HTMLButtonElement)) return
              const current = event.target
              const rows = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  '.source-tree-row',
                ),
              )
              const index = rows.indexOf(current)
              const item = current.parentElement
              let next: HTMLButtonElement | undefined | null
              switch (event.key) {
                case 'Enter':
                case ' ': {
                  const { path, directory } = current.dataset
                  if (!path || event.ctrlKey || event.metaKey || event.altKey)
                    return
                  setFocusPath(path)
                  if (directory === 'true') toggle(path)
                  else open(path)
                  break
                }
                case 'ArrowDown':
                  next = rows[index + 1]
                  break
                case 'ArrowUp':
                  next = rows[index - 1]
                  break
                case 'Home':
                  next = rows[0]
                  break
                case 'End':
                  next = rows.at(-1)
                  break
                case 'ArrowRight':
                  if (item?.getAttribute('aria-expanded') === 'false')
                    current.click()
                  else
                    next = item?.querySelector(
                      ':scope > [role="group"] > [role="treeitem"] > .source-tree-row',
                    )
                  break
                case 'ArrowLeft':
                  if (item?.getAttribute('aria-expanded') === 'true')
                    current.click()
                  else
                    next = item?.parentElement
                      ?.closest('[role="treeitem"]')
                      ?.querySelector(':scope > .source-tree-row')
                  break
                default:
                  return
              }
              event.preventDefault()
              next?.focus()
            }
          : undefined
      }
    >
      {entries.map((entry) => {
        const isOpen = expanded.has(entry.path)
        const { Icon, kind } = fileKind(entry.name)
        const FolderIcon = isOpen ? FolderOpen : Folder
        const Chevron = isOpen ? ChevronDown : ChevronRight
        return (
          <li
            key={entry.path}
            role="treeitem"
            aria-expanded={entry.directory ? isOpen : undefined}
            aria-selected={entry.path === activePath}
          >
            <button
              type="button"
              className="source-tree-row"
              data-kind={entry.directory ? 'folder' : kind}
              data-path={entry.path}
              data-directory={entry.directory}
              data-active={entry.path === activePath}
              tabIndex={entry.path === focusPath ? 0 : -1}
              onFocus={() => setFocusPath(entry.path)}
              onClick={() => {
                setFocusPath(entry.path)
                if (entry.directory) toggle(entry.path)
                else open(entry.path)
              }}
            >
              {entry.directory ? (
                <>
                  <Chevron
                    size={12}
                    className="source-chevron"
                    aria-hidden="true"
                  />
                  <FolderIcon size={14} aria-hidden="true" />
                </>
              ) : (
                <>
                  <span className="source-chevron" />
                  <Icon size={14} aria-hidden="true" />
                </>
              )}
              <span className="source-tree-name">{entry.name}</span>
            </button>
            {entry.directory && isOpen && (
              <TreeRows
                entries={entry.children}
                depth={depth + 1}
                expanded={expanded}
                toggle={toggle}
                activePath={activePath}
                focusPath={focusPath}
                setFocusPath={setFocusPath}
                open={open}
              />
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function SourceExplorer({
  defaultTab = 'slides',
  className = '',
  creating,
  onCreateChange: setCreating,
  deleting,
  onDeleteChange: setDeleting,
}: SourceExplorerProps) {
  const ws = useSourceWorkspace()
  const jobs = useWorkspaceStore((state) => state.jobs)
  const { slides, selectedId } = ws
  const [tab, setTab] = useState(defaultTab)
  const [title, setTitle] = useState('')
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(['slides']),
  )
  const [treeFocus, setTreeFocus] = useState<string | null>(null)
  const rows = useRef(new Map<string, HTMLElement>())
  const explorer = useRef<HTMLElement>(null)

  const entries = useMemo(() => normalise(ws.tree), [ws.tree])
  const selectedIndex = slides.findIndex((slide) => slide.id === selectedId)
  const selected = slides[selectedIndex] ?? null

  const focusRow = (id: string) =>
    requestAnimationFrame(() => rows.current.get(id)?.focus())

  const onRowKey = (
    event: KeyboardEvent,
    slide: SlideSummary,
    index: number,
  ) => {
    if (
      event.altKey &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown')
    ) {
      event.preventDefault()
      void ws.moveSlide(slide.id, event.key === 'ArrowUp' ? -1 : 1)
      focusRow(slide.id)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const next = slides[index + (event.key === 'ArrowUp' ? -1 : 1)]
      if (next) {
        ws.selectSlide(next.id)
        focusRow(next.id)
      }
    } else if (event.key === 'Delete') {
      setDeleting(slide)
    }
  }

  const drop = (targetId: string) => {
    const from = dragId
    setDragId(null)
    setOverId(null)
    if (!from || from === targetId) return
    const ids = slides.map((slide) => slide.id)
    ids.splice(ids.indexOf(from), 1)
    ids.splice(ids.indexOf(targetId), 0, from)
    void ws.reorderSlides(ids)
  }

  const importDroppedVideos = async (files: File[], afterId?: SlideId) => {
    const videos = files.filter(isVideoFile)
    if (!videos.length) {
      ws.setMessage('Drop an MP4 or WebM video into the slide navigator.')
      return
    }
    for (const file of videos) {
      const slide = await ws.importVideo(file, afterId)
      if (!slide) break
      afterId = slide.id
    }
  }

  const submitCreate = async (layout: FormDataEntryValue | null) => {
    const clean = title.trim()
    if (!creating || !clean) return
    const type = creating
    setCreating(null)
    setTitle('')
    await ws.createSlide(
      type,
      clean,
      selectedId,
      type === 'text' && isSlideLayout(layout) ? layout : undefined,
    )
  }

  const submitDelete = async () => {
    if (!deleting) return
    setDeleting(null)
    await ws.deleteSlide(deleting.id)
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return
      const next =
        explorer.current?.querySelector<HTMLElement>(
          '.source-slide[aria-current]',
        ) ??
        explorer.current?.querySelector<HTMLElement>(
          '[role="tab"][aria-selected="true"]',
        )
      next?.focus()
    })
  }

  return (
    <aside
      ref={explorer}
      className={`source-explorer ${className}`}
      aria-label="Explorer"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return
        event.preventDefault()
        void importDroppedVideos(
          Array.from(event.dataTransfer.files),
          slides.at(-1)?.id,
        )
      }}
    >
      <Tabs<ExplorerTab>
        variant="segmented"
        label="Explorer sections"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'slides', label: 'Slides' },
          { value: 'files', label: 'Files' },
        ]}
        panelClassName="source-panel"
        focusPanel={tab === 'files' && entries.length === 0}
      >
        {tab === 'slides' ? (
          <>
            <div
              className="source-toolbar"
              role="toolbar"
              aria-label="Slide actions"
            >
              <Button
                size="small"
                title="New text slide"
                onClick={() => setCreating('text')}
              >
                <Plus size={12} aria-hidden="true" /> Text
              </Button>
              <Button
                size="small"
                title="New video slide"
                onClick={() => setCreating('video')}
              >
                <Plus size={12} aria-hidden="true" /> Video
              </Button>
              <span className="source-toolbar-spacer" />
              <IconButton
                label="Duplicate slide"
                disabled={!selected}
                onClick={() => selected && void ws.duplicateSlide(selected.id)}
              >
                <Copy size={14} aria-hidden="true" />
              </IconButton>
              <IconButton
                label="Move slide up"
                disabled={selectedIndex <= 0}
                onClick={() => selected && void ws.moveSlide(selected.id, -1)}
              >
                <ChevronUp size={14} aria-hidden="true" />
              </IconButton>
              <IconButton
                label="Move slide down"
                disabled={!selected || selectedIndex >= slides.length - 1}
                onClick={() => selected && void ws.moveSlide(selected.id, 1)}
              >
                <ChevronDown size={14} aria-hidden="true" />
              </IconButton>
              <IconButton
                label="Delete slide"
                disabled={!selected}
                onClick={() => setDeleting(selected)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </IconButton>
            </div>
            {slides.length === 0 ? (
              <EmptyState
                title="No slides"
                detail="Create a text or video slide to begin."
              />
            ) : (
              <ol className="source-slides" aria-label="Slides">
                {slides.map((slide, index) => {
                  const buildId = jobs.find(
                    (job) =>
                      job.status === 'succeeded' &&
                      (job.slideId === slide.id || job.kind === 'build-all'),
                  )?.id
                  return (
                    <li
                      key={slide.id}
                      data-active={slide.id === selectedId}
                      data-over={overId === slide.id && dragId !== slide.id}
                      data-dragging={dragId === slide.id}
                      draggable
                      onDragStart={(e) => {
                        setDragId(slide.id)
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('text/plain', slide.id)
                      }}
                      onDragOver={(e) => {
                        if (!dragId) return
                        e.preventDefault()
                        setOverId(slide.id)
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        if (e.dataTransfer.files.length) {
                          void importDroppedVideos(
                            Array.from(e.dataTransfer.files),
                            slide.id,
                          )
                        } else {
                          drop(slide.id)
                        }
                      }}
                      onDragEnd={() => {
                        setDragId(null)
                        setOverId(null)
                      }}
                    >
                      <button
                        type="button"
                        className="source-slide"
                        ref={(el) => {
                          if (el) rows.current.set(slide.id, el)
                          else rows.current.delete(slide.id)
                        }}
                        aria-current={
                          slide.id === selectedId ? 'true' : undefined
                        }
                        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                        onClick={() => ws.selectSlide(slide.id)}
                        onKeyDown={(e) => onRowKey(e, slide, index)}
                      >
                        <span className="source-slide-index">{index + 1}</span>
                        <span className="source-card">
                          <SlideThumbnail
                            key={buildId ?? slide.id}
                            slide={slide}
                            buildId={buildId}
                          />
                          <span className="source-slide-heading">
                            {slide.type === 'video' ? (
                              <Film size={13} aria-label="Video slide" />
                            ) : (
                              <FileText size={13} aria-label="Text slide" />
                            )}
                            <span
                              className="source-slide-title"
                              title={slide.title}
                            >
                              {slide.title}
                            </span>
                          </span>
                          <span className="source-slide-meta">
                            <SlideStatusChip status={slide.status} />
                            {slide.depth !== 'core' && (
                              <span className="source-depth">
                                {slide.depth}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                      <GripVertical
                        size={12}
                        className="source-grip"
                        aria-hidden="true"
                      />
                    </li>
                  )
                })}
              </ol>
            )}
          </>
        ) : (
          <>
            {ws.treeLoading && !ws.tree ? (
              <p className="source-hint">Loading files…</p>
            ) : entries.length === 0 ? (
              <EmptyState title="No files" detail="The project has no files." />
            ) : (
              <TreeRows
                entries={entries}
                depth={0}
                expanded={expanded}
                toggle={(path) =>
                  setExpanded((prev) => {
                    const next = new Set(prev)
                    if (!next.delete(path)) next.add(path)
                    return next
                  })
                }
                activePath={ws.activePath}
                focusPath={
                  treeFocus && hasVisibleEntry(entries, expanded, treeFocus)
                    ? treeFocus
                    : entries[0].path
                }
                setFocusPath={setTreeFocus}
                open={(path) => void ws.openFile({ path })}
              />
            )}
          </>
        )}
      </Tabs>
      <Dialog
        open={creating !== null}
        title={creating === 'video' ? 'New video slide' : 'New text slide'}
        onClose={() => setCreating(null)}
      >
        <form
          className="source-form"
          onSubmit={(e) => {
            e.preventDefault()
            void submitCreate(new FormData(e.currentTarget).get('layout'))
          }}
        >
          <label>
            Title
            <input
              data-dialog-initial-focus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {creating === 'text' && <SlideLayoutSelect blank />}
          <Button tone="primary" type="submit" disabled={!title.trim()}>
            Create
          </Button>
        </form>
      </Dialog>
      <Dialog
        open={deleting !== null}
        title="Delete slide"
        onClose={() => setDeleting(null)}
      >
        <p>Delete “{deleting?.title}” and its files? This cannot be undone.</p>
        <div className="source-form-actions">
          <Button data-dialog-initial-focus onClick={() => setDeleting(null)}>
            Cancel
          </Button>
          <Button tone="danger" onClick={() => void submitDelete()}>
            Delete
          </Button>
        </div>
      </Dialog>
    </aside>
  )
}
