import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
} from 'react'
import {
  AlertTriangle,
  Circle,
  CircleX,
  FileWarning,
  FileX,
  Save,
  X,
} from 'lucide-react'
import {
  Annotation,
  EditorState,
  Prec,
  RangeSet,
  StateEffect,
  StateField,
} from '@codemirror/state'
import {
  EditorView,
  GutterMarker,
  drawSelection,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import {
  bracketMatching,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language'
import {
  defaultKeymap,
  history,
  historyField,
  historyKeymap,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from '@codemirror/commands'
import { autocompletion } from '@codemirror/autocomplete'
import { search } from '@codemirror/search'
import { api, type DeckEngine, type Diagnostic } from '../../api'
import { settingsStore } from '../commands/settingsStore'
import { Button, EmptyState, Skeleton } from '../../ui'
import { sourceHighlight, sourceTheme } from './editorTheme'
import { fileKind } from './fileIcon'
import { loadLanguage } from './languages'
import { imageSource } from './assetSource'
import { FORMAT_MARKUP, type FormatId } from './formatting'
import { useCommands } from '../keyboard/manager'
import { restoreLineEndings, toLf } from './lineEndings'
import { assetCompletion, commandCompletion } from './editorCompletions'
import { isVideoFile } from '../../api/videoAsset'
import { editorCompletionKeymap, editorSearchKeymap } from './editorHelpKeys'
import {
  isDirty,
  primaryFile,
  slidePathId,
  useSourceStore,
  useSourceWorkspace,
  type SourceFileTarget,
} from './useSourceWorkspace'
import '../output/banner.css'
import './source.css'

export interface SourceEditorHandle {
  jumpTo: (target: SourceFileTarget) => void
  focus: () => void
  save: () => Promise<boolean>
  pickImage: () => void
  insertAtCursor: (insert: string) => void
  undo: () => void
  redo: () => void
}

export interface EditHistory {
  undo: boolean
  redo: boolean
}

export interface SourceEditorProps {
  engine: DeckEngine
  /** Jump request; a new object (or changed values) moves the cursor. */
  jumpTarget?: SourceFileTarget | null
  autosaveDelayMs?: number
  className?: string
  onAssetNotice?: (message: string) => void
  /** Reports whether the open file has edits to undo or redo. */
  onHistoryChange?: (history: EditHistory) => void
}

class SeverityMarker extends GutterMarker {
  constructor(readonly severity: Diagnostic['severity']) {
    super()
  }
  eq(other: SeverityMarker) {
    return other.severity === this.severity
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = `source-marker source-marker-${this.severity}`
    el.setAttribute('role', 'img')
    el.setAttribute('aria-label', `${this.severity} on this line`)
    return el
  }
}

const rank = { error: 3, warning: 2, info: 1 } as const
const setMarkers = StateEffect.define<Diagnostic[]>()

function buildMarkers(state: EditorState, items: Diagnostic[]) {
  const worst = new Map<number, Diagnostic['severity']>()
  for (const item of items) {
    if (!item.line) continue
    const line = Math.min(Math.max(item.line, 1), state.doc.lines)
    const current = worst.get(line)
    if (!current || rank[item.severity] > rank[current])
      worst.set(line, item.severity)
  }
  return RangeSet.of<GutterMarker>(
    [...worst]
      .sort((a, b) => a[0] - b[0])
      .map(([line, severity]) =>
        new SeverityMarker(severity).range(state.doc.line(line).from),
      ),
  )
}

const markerField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    for (const effect of tr.effects)
      if (effect.is(setMarkers)) return buildMarkers(tr.state, effect.value)
    return tr.docChanged ? value.map(tr.changes) : value
  },
})

const baseName = (path: string) => path.split('/').at(-1) ?? path

/** Marks text copied from the buffer, which is not a user edit. */
const fromBuffer = Annotation.define<boolean>()

function syncDoc(view: EditorView, content: string) {
  const doc = view.state.doc.toString()
  if (doc === toLf(content)) return
  view.dispatch({
    changes: { from: 0, to: doc.length, insert: content },
    annotations: fromBuffer.of(true),
  })
}

// Undo history of open files, kept while a view without the editor is shown.
// Stored as JSON: a live state would keep the unmounted editor's callbacks.
const keptStates = new Map<string, unknown>()
const keptFields = { history: historyField }
useSourceStore.subscribe(({ openPaths }, previous) => {
  if (openPaths === previous.openPaths) return
  for (const path of keptStates.keys())
    if (!openPaths.includes(path)) keptStates.delete(path)
})

export const SourceEditor = forwardRef<SourceEditorHandle, SourceEditorProps>(
  function SourceEditor(
    {
      engine,
      jumpTarget,
      autosaveDelayMs = 800,
      className = '',
      onAssetNotice,
      onHistoryChange,
    },
    ref,
  ) {
    const ws = useSourceWorkspace()
    const {
      activePath,
      buffers,
      externalChanges,
      openPaths,
      jump,
      autosave,
      selectedId,
      slides,
    } = ws
    const host = useRef<HTMLDivElement>(null)
    const tabSetId = useId()
    const view = useRef<EditorView | null>(null)
    const picker = useRef<HTMLInputElement>(null)
    const pendingAssets = useRef(new Set<{ editor: EditorView; at: number }>())
    const states = useRef(new Map<string, EditorState>())
    const shown = useRef<string | null>(null)
    const token = useRef(0)
    const historyChange = useRef(onHistoryChange)
    useEffect(() => {
      historyChange.current = onHistoryChange
    })
    const reportHistory = (state?: EditorState) =>
      historyChange.current?.({
        undo: !!state && undoDepth(state) > 0,
        redo: !!state && redoDepth(state) > 0,
      })
    const keepState = () => {
      const path = shown.current
      if (
        view.current &&
        path &&
        useSourceStore.getState().openPaths.includes(path)
      )
        states.current.set(path, view.current.state)
    }
    const active = activePath ? buffers[activePath] : undefined
    const conflict = activePath ? externalChanges[activePath] : undefined
    const ready = !!active && !active.loading && !active.error

    const importImages = async (files: File[]) => {
      const editor = view.current
      const path = shown.current
      const engine = imageSource(path)
      if (!editor || path !== useSourceStore.getState().activePath) return

      const pending = { editor, at: editor.state.selection.main.head }
      const isCurrent = () =>
        view.current === editor && useSourceStore.getState().activePath === path
      pendingAssets.current.add(pending)
      let uploaded = false
      try {
        for (const file of files) {
          if (!isCurrent()) break
          try {
            if (isVideoFile(file)) {
              const slide = await ws.importVideo(file, ws.selectedId)
              if (slide) {
                onAssetNotice?.(
                  `Created video slide "${slide.title}" after the current slide.`,
                )
              }
              break
            }
            if (!engine) {
              onAssetNotice?.(
                `Imported ${file.name} as a project asset; create a text slide to insert it.`,
              )
              await api.uploadAsset(file)
              uploaded = true
              continue
            }
            const asset = await api.uploadAsset(file)
            uploaded = true
            if (!isCurrent()) {
              onAssetNotice?.(
                `Imported ${asset.path}; the source was switched before insertion.`,
              )
              break
            }
            const insert =
              engine === 'beamer'
                ? `\\includegraphics[width=\\linewidth,height=0.5\\textheight,keepaspectratio]{${asset.path}}`
                : `#image("/${asset.path}", width: 100%, height: 50%, fit: "contain")`
            const at = pending.at
            editor.dispatch({
              changes: { from: at, insert },
              selection: { anchor: at + insert.length },
              scrollIntoView: true,
              userEvent: 'input',
            })
          } catch (error) {
            onAssetNotice?.(
              `${file.name}: ${error instanceof Error ? error.message : 'Image import failed.'}`,
            )
          }
        }
      } finally {
        pendingAssets.current.delete(pending)
        if (uploaded) void useSourceStore.getState().loadTree()
        if (isCurrent()) editor.focus()
      }
    }

    const allDiagnostics = Object.values(ws.diagnostics).flat()
    const forPath = useCallback(
      (path: string | null) =>
        path ? allDiagnostics.filter((item) => item.file === path) : [],
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [ws.diagnostics],
    )

    const format = (id: FormatId) => ({
      run: () => {
        const editor = view.current
        const markup = imageSource(shown.current)
        if (!editor || !markup) return false
        const [before, after] = FORMAT_MARKUP[markup][id]
        const { from, to } = editor.state.selection.main
        editor.dispatch({
          changes: [
            { from, insert: before },
            { from: to, insert: after },
          ],
          selection: {
            anchor: from + before.length,
            head: to + before.length,
          },
          userEvent: 'input',
        })
      },
    })
    useCommands({
      'format.bold': format('format.bold'),
      'format.italic': format('format.italic'),
      'format.underline': format('format.underline'),
      'format.alignLeft': format('format.alignLeft'),
      'format.alignCenter': format('format.alignCenter'),
      'format.alignRight': format('format.alignRight'),
    })

    useImperativeHandle(ref, () => ({
      jumpTo: (target) => void useSourceStore.getState().openFile(target),
      focus: () => view.current?.focus(),
      save: () => useSourceStore.getState().save(),
      insertAtCursor: (insert) => {
        const editor = view.current
        if (!editor || shown.current !== useSourceStore.getState().activePath)
          return
        const from = editor.state.selection.main.head
        editor.dispatch({
          changes: { from, insert },
          selection: { anchor: from + insert.length },
          scrollIntoView: true,
          userEvent: 'input',
        })
        requestAnimationFrame(() => {
          if (view.current === editor) editor.focus()
        })
      },
      undo: () => {
        if (!view.current) return
        undo(view.current)
        view.current.focus()
      },
      redo: () => {
        if (!view.current) return
        redo(view.current)
        view.current.focus()
      },
      pickImage: () => {
        if (
          shown.current === useSourceStore.getState().activePath &&
          imageSource(shown.current)
        ) {
          picker.current?.click()
        }
      },
    }))

    useEffect(() => {
      if (jumpTarget) void useSourceStore.getState().openFile(jumpTarget)
    }, [jumpTarget])

    // Follow slide selection driven from outside the explorer.
    useEffect(() => {
      const slide = slides.find((item) => item.id === selectedId)
      if (slide) useSourceStore.getState().followSlide(slide)
    }, [selectedId, slides])

    useEffect(() => {
      const current = ++token.current
      const path = activePath
      if (!host.current || !path || !ready) {
        keepState()
        view.current?.destroy()
        view.current = null
        shown.current = null
        reportHistory()
        return
      }
      if (shown.current === path && view.current) return
      void (async () => {
        const language = states.current.has(path)
          ? []
          : await loadLanguage(path)
        if (current !== token.current || !host.current) return
        keepState()
        const content = useSourceStore.getState().buffers[path]?.content ?? ''
        const kept = keptStates.get(path)
        keptStates.delete(path)
        const completionSources =
          imageSource(path) === engine
            ? [
                commandCompletion(engine),
                assetCompletion(engine, () => useSourceStore.getState().tree),
              ]
            : []
        const createState = (): EditorState => {
          const config = {
            extensions: [
              lineNumbers(),
              markerField,
              gutter({
                class: 'cm-source-diagnostics',
                markers: (v) => v.state.field(markerField),
                initialSpacer: () => new SeverityMarker('info'),
              }),
              highlightActiveLine(),
              highlightActiveLineGutter(),
              history(),
              drawSelection(),
              indentOnInput(),
              bracketMatching(),
              syntaxHighlighting(sourceHighlight),
              search({ top: true }),
              autocompletion({
                override: completionSources,
                defaultKeymap: false,
              }),
              Prec.highest(keymap.of(editorCompletionKeymap)),
              EditorState.tabSize.of(2),
              EditorView.contentAttributes.of({
                'aria-label': `Source editor: ${path}`,
              }),
              keymap.of([
                {
                  key: 'Mod-s',
                  preventDefault: true,
                  run: () => {
                    void useSourceStore.getState().save()
                    return true
                  },
                },
                ...editorSearchKeymap,
                ...defaultKeymap,
                ...historyKeymap,
              ]),
              EditorView.updateListener.of((update) => {
                if (!update.docChanged) return
                reportHistory(update.state)
                for (const pending of pendingAssets.current) {
                  if (pending.editor === update.view) {
                    pending.at = update.changes.mapPos(pending.at, 1)
                  }
                }
                const p = shown.current
                if (
                  !p ||
                  update.transactions.some((tr) => tr.annotation(fromBuffer))
                )
                  return
                const store = useSourceStore.getState()
                store.setContent(
                  p,
                  restoreLineEndings(
                    update.state.doc.toString(),
                    store.buffers[p]?.saved ?? '',
                  ),
                )
              }),
              sourceTheme,
              language,
            ],
          }
          return kept
            ? EditorState.fromJSON(kept, config, keptFields)
            : EditorState.create({ doc: content, ...config })
        }
        const state = states.current.get(path) ?? createState()
        view.current?.destroy()
        shown.current = path
        view.current = new EditorView({ state, parent: host.current })
        syncDoc(view.current, content)
        view.current.dispatch({ effects: setMarkers.of(forPath(path)) })
        reportHistory(view.current.state)
        const pending = useSourceStore.getState().jump
        if (pending?.path === path)
          applyJump(view.current, pending.line, pending.column)
      })()
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activePath, engine, ready])

    useEffect(() => {
      const mounted = states.current
      return () => {
        if (view.current && shown.current)
          mounted.set(shown.current, view.current.state)
        const { openPaths } = useSourceStore.getState()
        for (const [path, state] of mounted)
          if (openPaths.includes(path))
            keptStates.set(path, state.toJSON(keptFields))
        mounted.clear()
        view.current?.destroy()
        view.current = null
        shown.current = null
        historyChange.current?.({ undo: false, redo: false })
      }
    }, [])

    // A tab closed or reused elsewhere drops its undo history.
    useEffect(() => {
      for (const path of states.current.keys())
        if (!openPaths.includes(path)) states.current.delete(path)
    }, [openPaths])

    // External buffer changes (reload from disk).
    useEffect(() => {
      const v = view.current
      if (!v || !active || shown.current !== activePath) return
      syncDoc(v, active.content)
    }, [active, activePath])

    useEffect(() => {
      view.current?.dispatch({ effects: setMarkers.of(forPath(activePath)) })
    }, [forPath, activePath, ready])

    useEffect(() => {
      if (
        jump &&
        jump.path === activePath &&
        view.current &&
        shown.current === activePath
      ) {
        applyJump(view.current, jump.line, jump.column)
      }
    }, [jump, activePath])

    useEffect(() => {
      if (
        !autosave ||
        ws.message ||
        !Object.values(buffers).some(
          (buffer) => isDirty(buffer) && !externalChanges[buffer.path],
        )
      )
        return
      const timer = window.setTimeout(() => {
        void useSourceStore.getState().saveAll()
      }, autosaveDelayMs)
      return () => window.clearTimeout(timer)
    }, [autosave, buffers, externalChanges, autosaveDelayMs, ws.message])

    // Most slides use the same file name, so tabs show the slide title.
    const tabLabel = (path: string) => {
      const slide = slides.find((item) => item.id === slidePathId(path))
      if (!slide) return baseName(path)
      return path === primaryFile(slide)
        ? slide.title
        : `${slide.title} · ${baseName(path)}`
    }

    const close = (path: string) => {
      if (
        isDirty(buffers[path]) &&
        !window.confirm(`Discard unsaved changes to ${tabLabel(path)}?`)
      )
        return
      states.current.delete(path)
      ws.closeFile(path)
    }

    return (
      <section
        className={`source-editor ${className}`}
        aria-label="Code editor"
      >
        <input
          ref={picker}
          type="file"
          accept=".png,.jpg,.jpeg,.pdf,.mp4,.webm"
          multiple
          hidden
          aria-label="Choose slide images"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? [])
            event.currentTarget.value = ''
            void importImages(files)
          }}
        />
        <div className="source-tabbar">
          <div className="source-tabs" role="tablist" aria-label="Open files">
            {openPaths.map((path, index) => {
              const dirty = isDirty(buffers[path])
              const count = forPath(path).filter(
                (d) => d.severity === 'error',
              ).length
              const { Icon, kind } = fileKind(path)
              return (
                <div
                  key={path}
                  className="source-tab"
                  data-active={path === activePath}
                  data-dirty={dirty}
                  data-kind={kind}
                >
                  <button
                    type="button"
                    role="tab"
                    id={`${tabSetId}-${index}`}
                    aria-controls={`${tabSetId}-panel`}
                    aria-selected={path === activePath}
                    tabIndex={path === activePath ? 0 : -1}
                    title={path}
                    onClick={() => ws.setActive(path)}
                    onKeyDown={(event) => {
                      const direction =
                        event.key === 'ArrowLeft'
                          ? -1
                          : event.key === 'ArrowRight'
                            ? 1
                            : 0
                      if (
                        !direction &&
                        event.key !== 'Home' &&
                        event.key !== 'End'
                      )
                        return
                      event.preventDefault()
                      const next =
                        event.key === 'Home'
                          ? 0
                          : event.key === 'End'
                            ? openPaths.length - 1
                            : (index + direction + openPaths.length) %
                              openPaths.length
                      ws.setActive(openPaths[next])
                      document.getElementById(`${tabSetId}-${next}`)?.focus()
                    }}
                    onAuxClick={(e) => e.button === 1 && close(path)}
                  >
                    <Icon
                      size={13}
                      className="source-tab-icon"
                      aria-hidden="true"
                    />
                    <span className="source-tab-label">{tabLabel(path)}</span>
                    {count > 0 && (
                      <span
                        className="source-tab-errors"
                        aria-label={`${count} errors`}
                      >
                        {count}
                      </span>
                    )}
                    {dirty && (
                      <Circle
                        size={8}
                        fill="currentColor"
                        className="source-dirty"
                        aria-label="Unsaved changes"
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    className="source-tab-close"
                    aria-label={`Close ${tabLabel(path)}`}
                    onClick={() => close(path)}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
        <div className="source-editbar">
          <nav className="source-breadcrumb" aria-label="File path">
            {activePath?.split('/').map((part, index, parts) => (
              <span key={index} data-leaf={index === parts.length - 1}>
                {part}
              </span>
            ))}
          </nav>
          <label className="source-autosave">
            <input
              className="switch"
              type="checkbox"
              checked={autosave}
              onChange={(e) =>
                settingsStore.update({ autosave: e.target.checked })
              }
            />
            Autosave
          </label>
          <Button
            size="small"
            title="Save (Ctrl/⌘+S)"
            disabled={!isDirty(active) || active?.saving || !!conflict}
            onClick={() => void ws.save()}
          >
            <Save size={13} aria-hidden="true" />
            {active?.saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
        {conflict && activePath && (
          <div
            className="surface-banner"
            data-tone={conflict.content === null ? 'error' : 'warn'}
            role="alert"
          >
            {conflict.content === null ? (
              <FileX size={18} aria-hidden="true" />
            ) : (
              <FileWarning size={18} aria-hidden="true" />
            )}
            <span className="surface-banner-text">
              <strong>
                {conflict.content === null
                  ? 'File deleted on disk'
                  : 'File changed on disk'}
              </strong>
              <span>
                {conflict.content === null
                  ? `${baseName(activePath)} was deleted outside Kernova Slides. Your version is preserved.`
                  : `${baseName(activePath)} changed outside Kernova Slides. Choose which version to keep.`}
              </span>
            </span>
            <div className="surface-banner-actions">
              {conflict.content === null ? (
                <>
                  <Button size="small" onClick={() => close(activePath)}>
                    Close file
                  </Button>
                  <Button
                    size="small"
                    tone="primary"
                    onClick={() => ws.keepLocal(activePath)}
                  >
                    Restore my version
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    size="small"
                    onClick={() => ws.reloadExternal(activePath)}
                  >
                    Reload from disk
                  </Button>
                  <Button
                    size="small"
                    tone="primary"
                    onClick={() => ws.keepLocal(activePath)}
                  >
                    Keep my version
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
        {ws.message && (
          <div className="surface-banner" data-tone="error" role="alert">
            <CircleX size={16} aria-hidden="true" />
            <span className="surface-banner-text">{ws.message}</span>
            <Button size="small" onClick={() => ws.setMessage(null)}>
              Dismiss
            </Button>
          </div>
        )}
        <div
          className="source-body"
          role={activePath ? 'tabpanel' : undefined}
          id={`${tabSetId}-panel`}
          aria-labelledby={
            activePath
              ? `${tabSetId}-${openPaths.indexOf(activePath)}`
              : undefined
          }
        >
          {!activePath && (
            <EmptyState
              title="No file open"
              detail="Choose a slide or a file from the explorer."
            />
          )}
          {active?.loading && <Skeleton />}
          {active?.error && (
            <div className="surface-banner" data-tone="error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span className="surface-banner-text">{active.error}</span>
              <Button
                size="small"
                onClick={() => void ws.openFile({ path: active.path })}
              >
                Retry
              </Button>
            </div>
          )}
          <div
            ref={host}
            data-key-context="editor"
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes('Files')) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'copy'
            }}
            onDropCapture={(event) => {
              if (!event.dataTransfer.files.length) return
              event.preventDefault()
              event.stopPropagation()
              void importImages(Array.from(event.dataTransfer.files))
            }}
            onPasteCapture={(event) => {
              if (!event.clipboardData.files.length) return
              event.preventDefault()
              event.stopPropagation()
              const files = Array.from(event.clipboardData.files, (file) => {
                if (!/^image\.(?:png|jpe?g|pdf)$/i.test(file.name)) return file
                return new File(
                  [file],
                  `image-${crypto.randomUUID()}.${file.name.split('.').at(-1)}`,
                  { type: file.type },
                )
              })
              void importImages(files)
            }}
            className="source-cm"
            hidden={!ready}
            data-testid="source-codemirror"
          />
        </div>
      </section>
    )
  },
)

function applyJump(v: EditorView, line?: number, column?: number) {
  if (!line) return
  const info = v.state.doc.line(Math.min(Math.max(line, 1), v.state.doc.lines))
  const pos = Math.min(info.from + Math.max((column ?? 1) - 1, 0), info.to)
  v.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: 'center' }),
  })
  v.focus()
}
