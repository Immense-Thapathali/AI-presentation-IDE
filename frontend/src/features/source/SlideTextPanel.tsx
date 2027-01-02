/** Edits the words of a text slide as plain fields, without the source editor. */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Plus,
  Trash2,
  Underline,
} from 'lucide-react'
import type { DeckEngine } from '../../api'
import { Button, IconButton } from '../../ui'
import { shortcutFor } from '../keyboard/bindings'
import { useCommands } from '../keyboard/manager'
import {
  addItem,
  appendText,
  editText,
  oneLine,
  removeText,
  slideText,
  SlideTextError,
  type TextAlign,
  type TextFormat,
  type TextKind,
  type TextPart,
  type TextSize,
} from './slideText'
import { openDrafts, trackTextEdit, type TextDraft } from './textEdits'

const KINDS: Record<TextKind, string> = {
  heading: 'Heading',
  box: 'Box title',
  text: 'Text',
  item: 'Bullet',
  caption: 'Caption',
}
const SIZES: Record<TextSize, string> = {
  small: 'Small',
  large: 'Large',
  larger: 'Larger',
  huge: 'Huge',
}
const STYLES = [
  { key: 'bold', label: 'Bold', command: 'format.bold', Icon: Bold },
  { key: 'italic', label: 'Italic', command: 'format.italic', Icon: Italic },
  {
    key: 'underline',
    label: 'Underline',
    command: 'format.underline',
    Icon: Underline,
  },
] as const
const ALIGNMENTS = [
  {
    side: 'left',
    label: 'Align left',
    command: 'format.alignLeft',
    Icon: AlignLeft,
  },
  {
    side: 'center',
    label: 'Align centre',
    command: 'format.alignCenter',
    Icon: AlignCenter,
  },
  {
    side: 'right',
    label: 'Align right',
    command: 'format.alignRight',
    Icon: AlignRight,
  },
] as const

export interface SlideTextPanelProps {
  engine: DeckEngine
  /** Undefined while the slide source loads. */
  source: string | undefined
  /** A heading that repeats it is left out: the Title field edits both. */
  title: string
  /** Applies one undoable edit to the slide source; true once it is saved. */
  onRewrite: (rewrite: (source: string) => string) => Promise<unknown>
  onEditSource: () => void
  /** Told about a refused edit once the panel is no longer there to show it. */
  onError: (message: string) => void
}

function TextField({
  part,
  name,
  draft,
  active,
  takeFocus,
  onFocus,
  onDraft,
  onCommit,
  onEnter,
  onRemove,
}: {
  part: TextPart
  name: string
  draft: string | undefined
  active: boolean
  takeFocus: boolean
  onFocus: () => void
  /** Undefined drops the typing. */
  onDraft: (value: string | undefined) => void
  onCommit: () => void
  onEnter: () => void
  onRemove?: () => void
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const value = draft ?? part.value

  useLayoutEffect(() => {
    const node = field.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${node.scrollHeight + 2}px`
  }, [value])
  useLayoutEffect(() => {
    if (!takeFocus) return
    field.current?.focus()
    field.current?.select()
  }, [takeFocus])

  return (
    <textarea
      ref={field}
      rows={1}
      data-slide-text
      data-active={active || undefined}
      aria-label={name}
      value={value}
      style={{
        fontWeight: part.format.bold ? 600 : undefined,
        fontStyle: part.format.italic ? 'italic' : undefined,
        textDecoration: part.format.underline ? 'underline' : undefined,
        textAlign: part.format.align,
      }}
      onFocus={onFocus}
      onChange={(event) => onDraft(event.target.value)}
      onBlur={onCommit}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') {
          event.preventDefault()
          onEnter()
        } else if (event.key === 'Escape' && draft !== undefined) {
          event.stopPropagation()
          onDraft(undefined)
        } else if (event.key === 'Backspace' && !value && onRemove) {
          event.preventDefault()
          onRemove()
        }
      }}
    />
  )
}

/** The system picker reports every step of a drag; only its result is saved. */
function ColorField({
  color,
  disabled,
  onChange,
}: {
  color: string | undefined
  disabled: boolean
  onChange: (color: string | undefined) => void
}) {
  const [draft, setDraft] = useState(`#${(color ?? '000000').toLowerCase()}`)
  const input = useRef<HTMLInputElement>(null)
  const change = useRef(onChange)
  useLayoutEffect(() => {
    change.current = onChange
  })
  useLayoutEffect(() => {
    const node = input.current
    if (!node) return
    // React's onChange is the native `input` event.
    const commit = () => change.current(node.value.slice(1).toUpperCase())
    node.addEventListener('change', commit)
    return () => node.removeEventListener('change', commit)
  }, [])
  return (
    <>
      <input
        ref={input}
        type="color"
        aria-label="Text colour"
        title="Text colour"
        disabled={disabled}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      {color && (
        <Button size="small" onClick={() => onChange(undefined)}>
          Theme colour
        </Button>
      )}
    </>
  )
}

export function SlideTextPanel({
  engine,
  source,
  title,
  onRewrite,
  onEditSource,
  onError,
}: SlideTextPanelProps) {
  const parts = useMemo(
    () => (source === undefined ? [] : slideText(engine, source)),
    [engine, source],
  )
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const [focusIndex, setFocusIndex] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Changed in place, so that saving sees a finished edit at once.
  const [drafts] = useState(() => new Map<number, TextDraft>())
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const container = useRef<HTMLDivElement>(null)
  const active = activeIndex === null ? undefined : parts[activeIndex]
  const canFormat = !!active?.canFormat

  const apply = async (rewrite: (source: string) => string) => {
    let refused: string | null = null
    const saved = await onRewrite((text) => {
      try {
        return rewrite(text)
      } catch (caught) {
        if (!(caught instanceof SlideTextError)) throw caught
        refused = caught.message
        return text
      }
    })
    if (container.current) setError(refused)
    else if (refused) onError(refused)
    return saved === true && refused === null
  }

  const setDraft = (index: number, value: string | undefined) => {
    const draft = drafts.get(index)
    if (value === undefined || value === parts[index]?.value) {
      if (draft) openDrafts.delete(draft)
      drafts.delete(index)
    } else if (draft) draft.value = value
    else {
      const created = { value, known: [parts[index].value] }
      drafts.set(index, created)
      openDrafts.add(created)
    }
    redraw()
  }
  /** Keeps other typing beside its text when a row is added or removed. */
  const shiftDrafts = (from: number, by: 1 | -1) => {
    const moved = [...drafts].map(
      ([at, draft]) => [at >= from ? at + by : at, draft] as const,
    )
    drafts.clear()
    for (const [at, draft] of moved) drafts.set(at, draft)
    redraw()
  }
  const knownAt = (index: number) =>
    drafts.get(index)?.known ?? [parts[index].value]

  /** Rows can move while an edit waits, so they are found by their text. */
  const locate = (text: string, index: number, known: string[]) => {
    const { kind } = parts[index]
    const now = slideText(engine, text)
    const fits = (part: TextPart | undefined) =>
      part?.kind === kind && known.includes(part.value)
    if (fits(now[index])) return { index, part: now[index] }
    const matches = now.flatMap((part, at) =>
      fits(part) ? [{ index: at, part }] : [],
    )
    if (matches.length !== 1)
      throw new SlideTextError(
        'This text was changed somewhere else. Press Esc in its field to see it.',
      )
    return matches[0]
  }

  /** Saves the typing in a row, with a formatting change if there is one. */
  const commit = (index: number, change?: TextFormat) => {
    const draft = drafts.get(index)
    if (!draft && !change) return Promise.resolve(true)
    const value = draft?.value
    const known = knownAt(index)
    if (value !== undefined) known.push(oneLine(value))
    return trackTextEdit(
      apply((text) => {
        const found = locate(text, index, known)
        return editText(engine, text, found.index, {
          value,
          format: change && { ...found.part.format, ...change },
        })
      }).then((ok) => {
        if (ok && draft && draft.value === value) {
          openDrafts.delete(draft)
          for (const [at, other] of drafts)
            if (other === draft) drafts.delete(at)
          redraw()
        }
        return ok
      }),
    )
  }
  const leave = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    leave.current = () => {
      for (const [index, draft] of drafts) {
        void commit(index)
        openDrafts.delete(draft)
      }
    }
  })
  // A panel closed by a shortcut goes away without a blur.
  useEffect(() => () => leave.current(), [])

  const format = (change: TextFormat) => {
    if (activeIndex === null || !active?.canFormat) return false
    // Words still being typed go along, so the edit applies to them too.
    void commit(activeIndex, change)
  }
  const toggle = (key: 'bold' | 'italic' | 'underline') =>
    format({ [key]: !active?.format[key] })
  const align = (side: TextAlign) =>
    active?.canAlign
      ? format({ align: active.format.align === side ? undefined : side })
      : false

  useCommands({
    'format.bold': { run: () => toggle('bold') },
    'format.italic': { run: () => toggle('italic') },
    'format.underline': { run: () => toggle('underline') },
    'format.alignLeft': { run: () => align('left') },
    'format.alignCenter': { run: () => align('center') },
    'format.alignRight': { run: () => align('right') },
  })

  const append = async (kind: 'text' | 'item') => {
    if (await apply((text) => appendText(engine, text, kind)))
      setFocusIndex(parts.length)
  }
  const enter = async (index: number) => {
    const known = knownAt(index)
    if (!(await commit(index)) || parts[index].kind !== 'item') return
    let added = index + 1
    const ok = await apply((text) => {
      const result = addItem(engine, text, locate(text, index, known).index)
      added = result.index
      return result.source
    })
    if (!ok) return
    shiftDrafts(added, 1)
    setFocusIndex(added)
  }
  const remove = (index: number) => {
    const known = knownAt(index)
    setDraft(index, undefined)
    setActiveIndex(null)
    void trackTextEdit(
      apply((text) =>
        removeText(engine, text, locate(text, index, known).index),
      ).then((ok) => ok && shiftDrafts(index + 1, -1)),
    )
  }

  if (source === undefined) return <p role="status">Loading slide text…</p>

  const counts: Partial<Record<TextKind, number>> = {}
  const rows = parts.flatMap((part, index) => {
    if (part.kind === 'heading' && part.value === title) return []
    const number = (counts[part.kind] = (counts[part.kind] ?? 0) + 1)
    return [{ part, index, name: `${KINDS[part.kind]} ${number}` }]
  })
  const withKeys = (
    label: string,
    command: Parameters<typeof shortcutFor>[0],
  ) => {
    const keys = shortcutFor(command)
    return keys ? `${label} (${keys})` : label
  }

  return (
    <div className="slide-text" ref={container} data-key-context="editor">
      <h3>Text</h3>
      {active ? (
        <div
          className="slide-text-toolbar"
          role="toolbar"
          aria-label="Text formatting"
          // Keeps the caret in the text field.
          onMouseDown={(event) => {
            if ((event.target as Element).closest('button'))
              event.preventDefault()
          }}
        >
          {STYLES.map(({ key, label, command, Icon }) => (
            <IconButton
              key={key}
              label={label}
              title={withKeys(label, command)}
              aria-pressed={!!active?.format[key]}
              disabled={!canFormat}
              onClick={() => toggle(key)}
            >
              <Icon size={14} aria-hidden="true" />
            </IconButton>
          ))}
          {ALIGNMENTS.map(({ side, label, command, Icon }) => (
            <IconButton
              key={side}
              label={label}
              title={withKeys(label, command)}
              aria-pressed={active?.format.align === side}
              disabled={!active?.canAlign}
              onClick={() => align(side)}
            >
              <Icon size={14} aria-hidden="true" />
            </IconButton>
          ))}
          <select
            aria-label="Text size"
            value={active?.format.size ?? ''}
            disabled={!canFormat}
            onChange={(event) =>
              format({
                size: (event.target.value || undefined) as TextSize | undefined,
              })
            }
          >
            <option value="">Normal</option>
            {Object.entries(SIZES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <ColorField
            key={`${activeIndex}:${active?.format.color}`}
            color={active?.format.color}
            disabled={!canFormat}
            onChange={(color) => format({ color })}
          />
        </div>
      ) : (
        rows.length > 0 && (
          <p className="slide-text-hint">
            Click in a text box to edit or format it.
          </p>
        )
      )}
      {rows.length ? (
        <ul>
          {rows.map(({ part, index, name }) => (
            <li key={index} data-kind={part.kind}>
              <small aria-hidden="true">
                {KINDS[part.kind]}
                {part.markup && ' · includes markup'}
              </small>
              <div className="slide-text-row">
                <TextField
                  part={part}
                  name={name}
                  draft={drafts.get(index)?.value}
                  active={index === activeIndex}
                  takeFocus={index === focusIndex}
                  onFocus={() => {
                    setActiveIndex(index)
                    setFocusIndex(null)
                  }}
                  onDraft={(value) => setDraft(index, value)}
                  onCommit={() => void commit(index)}
                  onEnter={() => void enter(index)}
                  onRemove={part.canRemove ? () => remove(index) : undefined}
                />
                {part.canRemove && (
                  <IconButton
                    label={`Remove ${name.toLowerCase()}`}
                    // Keeps a field that is being cleared from saving first.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => remove(index)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </IconButton>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>No other text on this slide can be edited here.</p>
      )}
      {error && (
        <p className="slide-text-error" role="alert">
          {error}{' '}
          <Button size="small" onClick={onEditSource}>
            Open source
          </Button>
        </p>
      )}
      <div className="slide-text-add">
        <Button size="small" onClick={() => void append('text')}>
          <Plus size={13} aria-hidden="true" />
          Add text
        </Button>
        <Button size="small" onClick={() => void append('item')}>
          <Plus size={13} aria-hidden="true" />
          Add bullets
        </Button>
      </div>
    </div>
  )
}
