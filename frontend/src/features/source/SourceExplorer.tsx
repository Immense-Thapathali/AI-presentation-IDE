import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  CircleDashed,
  CircleX,
  Folder,
  FolderOpen,
  GripVertical,
  History,
  LoaderCircle,
  Pencil,
  Trash2,
} from 'lucide-react'
import type {
  DeckSection,
  FileNode,
  SlideId,
  SlideSummary,
  SlideType,
} from '../../api'
import { Button, Dialog, EmptyState, IconButton, Tabs } from '../../ui'
import { useWorkspaceStore } from '../../store/workspace'
import { buildBlocker, slideStatusLabel } from '../output/buildable'
import { fileKind } from './fileIcon'
import { SlideThumbnail } from './SlideThumbnail'
import { SlideLayoutGallery } from './SlideLayoutGallery'
import { isSlideLayout } from '../../../../backend/src/engines/layouts'
import { SlideMenu } from './SlideMenu'
import { movedTogether } from './slideOrder'
import {
  clearSelection,
  select,
  selectedSlides,
  selectRange,
  toggleSelected,
  useSelection,
} from './selection'
import { shortcutFor } from '../keyboard/bindings'
import { useCommands } from '../keyboard/manager'
import { useSourceWorkspace } from './useSourceWorkspace'
import { isVideoFile } from '../../api/videoAsset'
import './source.css'

export type ExplorerTab = 'slides' | 'files'

export interface SourceExplorerProps {
  tab: ExplorerTab
  onTabChange: (tab: ExplorerTab) => void
  /** The plain slide editor shows slides only, without the Slides/Files tabs. */
  showTabs?: boolean
  className?: string
  creating: SlideType | null
  onCreateChange: (type: SlideType | null) => void
  deleting: SlideSummary | null
  onDeleteChange: (slide: SlideSummary | null) => void
  creatingSection: boolean
  onCreateSectionChange: (open: boolean) => void
  /** Omitted while builds are unavailable or a job is running. */
  onBuildSlide?: (id: SlideId) => void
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

const statusIcons: Record<SlideSummary['status'], typeof CircleCheck> = {
  'never-built': CircleDashed,
  stale: History,
  building: LoaderCircle,
  ready: CircleCheck,
  failed: CircleX,
}

function SlideStatusChip({ slide }: { slide: SlideSummary }) {
  const status = slide.type === 'interactive' ? 'ready' : slide.status
  const Icon = statusIcons[status]
  const label = slideStatusLabel(slide)
  // Only a slide that needs attention gets an icon; an unbuilt one already
  // shows its title instead of a picture.
  if (status === 'ready' || status === 'never-built')
    return <span className="sr-only">{label}</span>
  return (
    <span className={`source-status source-status-${status}`} title={label}>
      <Icon size={12} aria-hidden="true" />
      <span className="sr-only">{label}</span>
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
  tab,
  onTabChange: setTab,
  showTabs = true,
  className = '',
  creating,
  onCreateChange: setCreating,
  deleting,
  onDeleteChange: setDeleting,
  creatingSection,
  onCreateSectionChange: setCreatingSection,
  onBuildSlide,
}: SourceExplorerProps) {
  const ws = useSourceWorkspace()
  const jobs = useWorkspaceStore((state) => state.jobs)
  const project = useWorkspaceStore((state) => state.project)
  const { slides, sections, selectedId } = ws
  const selectionIds = useSelection((state) => state.ids)
  const selected = selectedSlides(selectionIds, selectedId)
  const [title, setTitle] = useState('')
  const [dragId, setDragId] = useState<string | null>(null)
  const [dragSectionId, setDragSectionId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [sectionTitle, setSectionTitle] = useState('')
  const [menu, setMenu] = useState<{
    slide: SlideSummary
    x: number
    y: number
  } | null>(null)
  const [editingSection, setEditingSection] = useState<DeckSection | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(['slides']),
  )
  const [treeFocus, setTreeFocus] = useState<string | null>(null)
  const rows = useRef(new Map<string, HTMLElement>())
  const explorer = useRef<HTMLElement>(null)

  const entries = useMemo(() => normalise(ws.tree), [ws.tree])

  const sectionFor = (slideId: SlideId) =>
    sections.find((section) => section.slides.includes(slideId)) ?? null

  const focusRow = (id: string) =>
    requestAnimationFrame(() => rows.current.get(id)?.focus())

  // Hiding the tabs would otherwise drop keyboard focus to the page.
  useLayoutEffect(() => {
    const active = document.activeElement
    if (showTabs || active?.getAttribute('role') !== 'tab') return
    const root = explorer.current
    if (!root?.contains(active)) return
    const target =
      (selectedId && rows.current.get(selectedId)) ||
      root.querySelector<HTMLElement>('.source-panel button')
    target?.focus()
  }, [showTabs, selectedId])

  const openMenu = (slide: SlideSummary, x: number, y: number) => {
    if (!selected.includes(slide.id)) ws.selectSlide(slide.id)
    setMenu({ slide, x, y })
  }

  const onRowKey = (event: KeyboardEvent<HTMLElement>, slide: SlideSummary) => {
    if (
      event.key === 'ContextMenu' ||
      (event.shiftKey && event.key === 'F10')
    ) {
      event.preventDefault()
      const { left, top } = event.currentTarget.getBoundingClientRect()
      openMenu(slide, left + 40, top + 24)
    }
  }

  /** Rows shown in the navigator, in order. */
  const visibleIds = () =>
    slides
      .filter(
        (slide) => slide.id === selectedId || !sectionFor(slide.id)?.collapsed,
      )
      .map((slide) => slide.id)

  const step = (delta: -1 | 1, extend: boolean) => {
    const visible = visibleIds()
    const next = visible[visible.indexOf(selectedId ?? '') + delta]
    if (!next) return
    if (extend) selectRange(next, visible)
    else {
      clearSelection()
      ws.selectSlide(next)
    }
    focusRow(next)
  }

  useCommands({
    'slide.selectAll': {
      run: () => {
        if (selectedId)
          select(
            slides.map((slide) => slide.id),
            selectedId,
          )
      },
    },
    'navigator.up': { run: () => step(-1, false) },
    'navigator.down': { run: () => step(1, false) },
    'navigator.extendUp': { run: () => step(-1, true) },
    'navigator.extendDown': { run: () => step(1, true) },
  })

  /** A dragged slide brings the rest of the selection with it. */
  const dragged = (id: SlideId) =>
    selected.includes(id)
      ? selected
      : slides.some((s) => s.id === id)
        ? [id]
        : []

  const drop = (targetId: SlideId, transferred?: string) => {
    const from = transferred || dragId
    setDragId(null)
    setOverId(null)
    if (from) void ws.placeSlides(dragged(from), targetId, 'before')
  }

  const canonicalOrder = (
    orderedIds: SlideId[],
    memberships: DeckSection[],
  ) => {
    const sectioned = new Set(memberships.flatMap((section) => section.slides))
    return [
      ...orderedIds.filter((id) => !sectioned.has(id)),
      ...memberships.flatMap((section) => section.slides),
    ]
  }

  const dropIntoSection = (sectionId: string | null, transferred?: string) => {
    const from = transferred || dragId
    if (!from) return
    const moving = dragged(from)
    if (!moving.length) return
    const memberships = sections.map((section) => ({
      ...section,
      slides: section.slides.filter((id) => !moving.includes(id)),
    }))
    memberships
      .find((section) => section.id === sectionId)
      ?.slides.push(...moving)
    const ids = slides
      .map((slide) => slide.id)
      .filter((id) => !moving.includes(id))
    ids.push(...moving)
    setDragId(null)
    setOverId(null)
    void ws.reorderSlides(
      canonicalOrder(ids, memberships),
      memberships.length
        ? memberships.map(({ id: sectionId, slides: sectionSlides }) => ({
            id: sectionId,
            slides: sectionSlides,
          }))
        : undefined,
    )
  }

  const dropSection = (targetId: string, transferred?: string) => {
    const from = transferred || dragSectionId
    setDragSectionId(null)
    setOverId(null)
    if (!from || from === targetId) return
    const ids = sections.map((section) => section.id)
    ids.splice(ids.indexOf(from), 1)
    ids.splice(ids.indexOf(targetId), 0, from)
    void ws.reorderSections(ids)
  }

  const importDroppedVideos = async (
    files: File[],
    afterId?: SlideId,
    sectionId?: string,
  ) => {
    const videos = files.filter(isVideoFile)
    if (!videos.length) {
      ws.setMessage('Drop an MP4 or WebM video into the slide navigator.')
      return
    }
    for (const file of videos) {
      const slide = await ws.importVideo(file, afterId, sectionId)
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
    const ids = selected.includes(deleting.id) ? selected : [deleting.id]
    setDeleting(null)
    if (ids.length > 1) await ws.deleteSlides(ids)
    else await ws.deleteSlide(ids[0])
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

  const submitSection = async () => {
    const clean = sectionTitle.trim()
    if (!clean) return
    if (editingSection) {
      await ws.updateSection(editingSection.id, { title: clean })
      setEditingSection(null)
    } else {
      await ws.createSection(clean)
      setCreatingSection(false)
    }
    setSectionTitle('')
  }

  const menuItems = (slide: SlideSummary) => {
    const canMove = (delta: -1 | 1) =>
      !!project && movedTogether(project, targets, delta) !== null
    const targets = selected.includes(slide.id) ? selected : [slide.id]
    const many = targets.length > 1
    const noun = many ? `${targets.length} slides` : 'slide'
    const clipboard = useSelection.getState().clipboard
    return [
      { label: 'New slide after this', run: () => setCreating('text') },
      {
        label: `Duplicate ${noun}`,
        hint: shortcutFor('slide.duplicate'),
        run: () =>
          many ? ws.duplicateSlides(targets) : ws.duplicateSlide(slide.id),
      },
      {
        label: `Copy ${noun}`,
        hint: shortcutFor('edit.copy'),
        divided: true,
        run: () =>
          useSelection.setState({ clipboard: { ids: targets, cut: false } }),
      },
      {
        label: `Cut ${noun}`,
        hint: shortcutFor('edit.cut'),
        run: () =>
          useSelection.setState({ clipboard: { ids: targets, cut: true } }),
      },
      {
        label: 'Paste after',
        hint: shortcutFor('edit.paste'),
        disabled: !clipboard,
        run: () => ws.pasteSlides(),
      },
      {
        label: 'Build slide',
        divided: true,
        hint: buildBlocker(slide) ? 'No build needed' : undefined,
        disabled: !onBuildSlide || !!buildBlocker(slide),
        run: () => onBuildSlide?.(slide.id),
      },
      {
        label: 'Move up',
        hint: shortcutFor('slide.moveUp'),
        divided: true,
        disabled: !canMove(-1),
        run: () => ws.moveSlides(targets, -1),
      },
      {
        label: 'Move down',
        hint: shortcutFor('slide.moveDown'),
        disabled: !canMove(1),
        run: () => ws.moveSlides(targets, 1),
      },
      {
        label: `Delete ${noun}…`,
        hint: shortcutFor('slide.delete'),
        divided: true,
        run: () => setDeleting(slide),
      },
    ]
  }
  const renderSlide = (slide: SlideSummary) => {
    const index = slides.findIndex((candidate) => candidate.id === slide.id)
    // A failed or cancelled deck build can still have rebuilt this slide.
    const lastJobId = jobs.find(
      (job) =>
        job.status !== 'queued' &&
        job.status !== 'running' &&
        (job.slideId === slide.id || job.kind === 'build-all'),
    )?.id
    return (
      <li
        key={slide.id}
        className="source-slide-row"
        data-active={slide.id === selectedId}
        data-selected={selected.length > 1 && selected.includes(slide.id)}
        data-over={overId === slide.id && dragId !== slide.id}
        data-dragging={dragId === slide.id}
        draggable
        onDragStart={(event) => {
          setDragId(slide.id)
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', slide.id)
        }}
        onDragOver={(event) => {
          if (!dragId) return
          event.preventDefault()
          setOverId(slide.id)
        }}
        onDrop={(event) => {
          event.preventDefault()
          event.stopPropagation()
          if (event.dataTransfer.files.length) {
            void importDroppedVideos(
              Array.from(event.dataTransfer.files),
              slide.id,
              sectionFor(slide.id)?.id,
            )
          } else {
            drop(slide.id, event.dataTransfer.getData('text/plain'))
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
          ref={(element) => {
            if (element) rows.current.set(slide.id, element)
            else rows.current.delete(slide.id)
          }}
          aria-current={slide.id === selectedId ? 'true' : undefined}
          title={slide.title}
          data-key-context="navigator"
          data-slide-id={slide.id}
          onClick={(event) => {
            if (event.shiftKey) selectRange(slide.id, visibleIds())
            else if (event.ctrlKey || event.metaKey) toggleSelected(slide.id)
            else {
              clearSelection()
              ws.selectSlide(slide.id)
            }
          }}
          onKeyDown={(event) => onRowKey(event, slide)}
          onContextMenu={(event) => {
            event.preventDefault()
            openMenu(slide, event.clientX, event.clientY)
          }}
        >
          <span className="source-slide-index">{index + 1}</span>
          <span className="source-card">
            <SlideThumbnail slide={slide} lastJobId={lastJobId} />
            <span className="source-slide-caption">
              <span className="sr-only">
                {slide.type === 'video'
                  ? 'Video slide'
                  : slide.type === 'interactive'
                    ? 'Interactive slide'
                    : 'Text slide'}
              </span>{' '}
              <span className="source-slide-title sr-only">{slide.title}</span>{' '}
              <SlideStatusChip slide={slide} />
              {selected.length > 1 && selected.includes(slide.id) && (
                <span className="sr-only">Selected</span>
              )}{' '}
              {slide.depth !== 'core' && (
                <span className="source-depth">{slide.depth}</span>
              )}
            </span>
          </span>
        </button>
        <GripVertical size={12} className="source-grip" aria-hidden="true" />
      </li>
    )
  }

  return (
    <aside
      ref={explorer}
      className={`source-explorer ${className}`}
      data-tabless={!showTabs || undefined}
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
            {slides.length === 0 && sections.length === 0 ? (
              <EmptyState
                title="No slides"
                detail="Create a text or video slide to begin."
                action={
                  <Button size="small" onClick={() => setCreating('text')}>
                    Add a slide
                  </Button>
                }
              />
            ) : (
              <ol className="source-slides" aria-label="Slides">
                {sections.length ? (
                  <>
                    <li
                      className="source-slide-group source-unsectioned"
                      data-over={overId === '__unsectioned'}
                      onDragOver={(event) => {
                        if (!dragId) return
                        event.preventDefault()
                        setOverId('__unsectioned')
                      }}
                      onDrop={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        if (event.dataTransfer.files.length) {
                          void importDroppedVideos(
                            Array.from(event.dataTransfer.files),
                          )
                        } else {
                          dropIntoSection(
                            null,
                            event.dataTransfer.getData('text/plain'),
                          )
                        }
                      }}
                    >
                      <div className="source-section-heading">
                        <span>Unsectioned</span>
                        <small>
                          {
                            slides.filter((slide) => !sectionFor(slide.id))
                              .length
                          }
                        </small>
                      </div>
                      <ol aria-label="Unsectioned slides">
                        {slides
                          .filter((slide) => !sectionFor(slide.id))
                          .map(renderSlide)}
                      </ol>
                    </li>
                    {sections.map((section, sectionIndex) => (
                      <li
                        className="source-slide-group source-section"
                        key={section.id}
                        data-dragging={dragSectionId === section.id}
                        data-over={overId === section.id}
                        onDragOver={(event) => {
                          if (!dragId && !dragSectionId) return
                          event.preventDefault()
                          setOverId(section.id)
                        }}
                        onDrop={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          if (event.dataTransfer.files.length) {
                            void importDroppedVideos(
                              Array.from(event.dataTransfer.files),
                              section.slides.at(-1),
                              section.id,
                            )
                          } else if (
                            sections.some(
                              (candidate) =>
                                candidate.id ===
                                event.dataTransfer.getData('text/plain'),
                            )
                          ) {
                            dropSection(
                              section.id,
                              event.dataTransfer.getData('text/plain'),
                            )
                          } else {
                            dropIntoSection(
                              section.id,
                              event.dataTransfer.getData('text/plain'),
                            )
                          }
                        }}
                        onDragEnd={() => {
                          setDragSectionId(null)
                          setOverId(null)
                        }}
                      >
                        <div className="source-section-heading">
                          <span
                            className="source-section-drag-handle"
                            draggable
                            title={`Drag ${section.title}`}
                            aria-label={`Drag section ${section.title}`}
                            onDragStart={(event) => {
                              setDragSectionId(section.id)
                              event.dataTransfer.effectAllowed = 'move'
                              event.dataTransfer.setData(
                                'text/plain',
                                section.id,
                              )
                            }}
                          >
                            <GripVertical size={12} aria-hidden="true" />
                          </span>
                          <IconButton
                            label={`${section.collapsed ? 'Expand' : 'Collapse'} section ${section.title}`}
                            onClick={() =>
                              void ws.updateSection(section.id, {
                                collapsed: !section.collapsed,
                              })
                            }
                          >
                            {section.collapsed ? (
                              <ChevronRight size={13} />
                            ) : (
                              <ChevronDown size={13} />
                            )}
                          </IconButton>
                          <span title={section.title}>{section.title}</span>
                          <small>{section.slides.length}</small>
                          <span className="source-section-actions">
                            <IconButton
                              label={`Rename section ${section.title}`}
                              onClick={() => {
                                setSectionTitle(section.title)
                                setEditingSection(section)
                              }}
                            >
                              <Pencil size={12} />
                            </IconButton>
                            <IconButton
                              label={`Delete section ${section.title}`}
                              title={
                                section.slides.length
                                  ? 'Move every slide out of the section before deleting it.'
                                  : undefined
                              }
                              disabled={section.slides.length > 0}
                              onClick={() => void ws.deleteSection(section.id)}
                            >
                              <Trash2 size={12} />
                            </IconButton>
                            <IconButton
                              label={`Move section ${section.title} up`}
                              disabled={sectionIndex === 0}
                              onClick={() => {
                                const ids = sections.map((item) => item.id)
                                ids.splice(
                                  sectionIndex - 1,
                                  0,
                                  ids.splice(sectionIndex, 1)[0]!,
                                )
                                void ws.reorderSections(ids)
                              }}
                            >
                              <ChevronUp size={12} />
                            </IconButton>
                            <IconButton
                              label={`Move section ${section.title} down`}
                              disabled={sectionIndex === sections.length - 1}
                              onClick={() => {
                                const ids = sections.map((item) => item.id)
                                ids.splice(
                                  sectionIndex + 1,
                                  0,
                                  ids.splice(sectionIndex, 1)[0]!,
                                )
                                void ws.reorderSections(ids)
                              }}
                            >
                              <ChevronDown size={12} />
                            </IconButton>
                          </span>
                        </div>
                        {!section.collapsed && (
                          <ol aria-label={`Slides in ${section.title}`}>
                            {section.slides
                              .map((id) =>
                                slides.find((slide) => slide.id === id),
                              )
                              .filter(
                                (slide): slide is SlideSummary =>
                                  slide !== undefined,
                              )
                              .map(renderSlide)}
                            {!section.slides.length && (
                              <li className="source-section-empty">
                                Drop slides or videos here.
                              </li>
                            )}
                          </ol>
                        )}
                      </li>
                    ))}
                  </>
                ) : (
                  slides.map(renderSlide)
                )}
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
      {menu && (
        <SlideMenu
          label={`Actions for ${menu.slide.title}`}
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.slide)}
          onSelect={(item) => {
            // Moving between sections remounts the row, which drops its focus.
            const { id } = menu.slide
            void Promise.resolve(item.run()).then(() => {
              if (document.activeElement === document.body) focusRow(id)
            })
          }}
          onClose={(restoreFocus) => {
            setMenu(null)
            if (restoreFocus) rows.current.get(menu.slide.id)?.focus()
          }}
        />
      )}
      <Dialog
        open={creating !== null}
        title={
          creating === 'video'
            ? 'New video slide'
            : creating === 'interactive'
              ? 'New interactive slide'
              : 'New text slide'
        }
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
          {creating === 'text' && <SlideLayoutGallery />}
          <Button tone="primary" type="submit" disabled={!title.trim()}>
            Create
          </Button>
        </form>
      </Dialog>
      <Dialog
        open={creatingSection || editingSection !== null}
        title={editingSection ? 'Rename section' : 'New section'}
        onClose={() => {
          setCreatingSection(false)
          setEditingSection(null)
          setSectionTitle('')
        }}
      >
        <form
          className="source-form"
          onSubmit={(event) => {
            event.preventDefault()
            void submitSection()
          }}
        >
          <label>
            Title
            <input
              data-dialog-initial-focus
              value={sectionTitle}
              onChange={(event) => setSectionTitle(event.target.value)}
              maxLength={120}
            />
          </label>
          <Button tone="primary" type="submit" disabled={!sectionTitle.trim()}>
            {editingSection ? 'Save' : 'Create'}
          </Button>
        </form>
      </Dialog>
      <Dialog
        open={deleting !== null}
        title="Delete slide"
        onClose={() => setDeleting(null)}
      >
        <p>
          {deleting && selected.length > 1 && selected.includes(deleting.id)
            ? `Delete ${selected.length} slides and their files?`
            : `Delete “${deleting?.title}” and its files?`}{' '}
          Undo can restore this while the project stays open.
        </p>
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
