/** Edits the words of a text slide as plain fields, without the source editor. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
  removeText,
  slideText,
  SlideTextError,
  type TextAlign,
  type TextFormat,
  type TextKind,
  type TextPart,
  type TextSize,
} from './slideText'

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
  active,
  takeFocus,
  onFocus,
  onCommit,
  onEnter,
  onRemove,
}: {
  part: TextPart
  name: string
  active: boolean
  takeFocus: boolean
  onFocus: () => void
  /** Resolves false when the text was refused; the typing is then kept. */
  onCommit: (value: string) => Promise<boolean>
  onEnter: () => void
  onRemove?: () => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const value = draft ?? part.value
  if (draft === part.value) setDraft(null)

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

  const commit = async () => {
    if (draft === null) return true
    const ok = await onCommit(draft)
    if (ok) setDraft((current) => (current === draft ? null : current))
    return ok
  }
  const leave = useRef(commit)
  useLayoutEffect(() => {
    leave.current = commit
  })
  // A panel closed by a shortcut goes away without a blur.
  useEffect(() => () => void leave.current(), [])

  return (
    <textarea
      ref={field}
      rows={1}
      data-slide-text
      data-draft={draft === null ? undefined : ''}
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
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') {
          event.preventDefault()
          void commit().then((ok) => ok && onEnter())
        } else if (event.key === 'Escape' && draft !== null) {
          event.stopPropagation()
          setDraft(null)
        } else if (event.key === 'Backspace' && !value && onRemove) {
          event.preventDefault()
          setDraft(null)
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

  const edit = (
    index: number,
    change: { value?: string; format?: TextFormat },
  ) => {
    const { kind } = parts[index]
    return apply((text) => {
      const current = slideText(engine, text)[index]
      if (current?.kind !== kind)
        throw new SlideTextError(
          'The slide changed in the meantime. Try again.',
        )
      return editText(engine, text, index, {
        value: change.value,
        format: change.format && { ...current.format, ...change.format },
      })
    })
  }

  const format = (change: TextFormat) => {
    if (activeIndex === null || !active?.canFormat) return false
    // Words still being typed go along, so the edit applies to them too.
    const field = container.current?.querySelector<HTMLTextAreaElement>(
      '[data-slide-text][data-active]',
    )
    void edit(activeIndex, { value: field?.value, format: change })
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

  const change = async (
    rewrite: (source: string) => string,
    focus: number | null,
  ) => {
    if (await apply(rewrite)) setFocusIndex(focus)
  }
  const remove = (index: number) => {
    setActiveIndex(null)
    void change((text) => removeText(engine, text, index), null)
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
                  active={index === activeIndex}
                  takeFocus={index === focusIndex}
                  onFocus={() => {
                    setActiveIndex(index)
                    setFocusIndex(null)
                  }}
                  onCommit={(value) => edit(index, { value })}
                  onEnter={() => {
                    if (part.kind === 'item')
                      void change(
                        (text) => addItem(engine, text, index),
                        index + 1,
                      )
                  }}
                  onRemove={part.canRemove ? () => remove(index) : undefined}
                />
                {part.canRemove && (
                  <IconButton
                    label={`Remove ${name.toLowerCase()}`}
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
        <Button
          size="small"
          onClick={() =>
            void change(
              (text) => appendText(engine, text, 'text'),
              parts.length,
            )
          }
        >
          <Plus size={13} aria-hidden="true" />
          Add text
        </Button>
        <Button
          size="small"
          onClick={() =>
            void change(
              (text) => appendText(engine, text, 'item'),
              parts.length,
            )
          }
        >
          <Plus size={13} aria-hidden="true" />
          Add bullets
        </Button>
      </div>
    </div>
  )
}
