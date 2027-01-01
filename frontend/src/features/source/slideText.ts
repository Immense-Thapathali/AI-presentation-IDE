/**
 * Finds the plain text in a slide's Beamer or Typst source, so that it can be
 * edited as text fields. Formulas, code, drawings and anything else it does not
 * understand are never offered and never touched.
 */
import type { DeckEngine } from '../../api'
import { beamerSegments, encodeBeamer, isBeamerMarkup } from './slideTextBeamer'
import { encodeTypst, isTypstMarkup, typstSegments } from './slideTextTypst'

export type TextAlign = 'left' | 'center' | 'right'
export type TextSize = 'small' | 'large' | 'larger' | 'huge'

export interface TextFormat {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  size?: TextSize
  /** Six hexadecimal digits, without `#`. */
  color?: string
  align?: TextAlign
}

export type TextKind = 'heading' | 'box' | 'text' | 'item' | 'caption'

export interface TextPart {
  kind: TextKind
  /** The source range that an edit replaces, including its formatting. */
  start: number
  end: number
  /** The whole paragraph or list item, which adding and removing act on. */
  outer: { start: number; end: number }
  /** End of a list item with the formulas, images and lists nested in it. */
  itemEnd: number
  value: string
  /** The value is source with formulas or commands in it, not plain text. */
  markup: boolean
  /** A Typst string literal. */
  literal: boolean
  format: TextFormat
  canFormat: boolean
  canAlign: boolean
  canRemove: boolean
  /** List marker of an item, to start another one with. */
  marker: string
  /** Items with the same number belong to the same list. */
  list: number
}

export class SlideTextError extends Error {}

const CANNOT =
  'This text cannot be changed here without affecting the rest of the slide. Use Edit source.'

/** Text in source order; empty when the source cannot be read safely. */
export function slideText(engine: DeckEngine, source: string): TextPart[] {
  try {
    const parts =
      engine === 'typst' ? typstSegments(source) : beamerSegments(source)
    return parts.sort((a, b) => a.start - b.start)
  } catch (error) {
    if (error instanceof SlideTextError) return []
    throw error
  }
}

const sameFormat = (a: TextFormat, b: TextFormat) =>
  (['bold', 'italic', 'underline', 'size', 'color', 'align'] as const).every(
    (key) => (a[key] || undefined) === (b[key] || undefined),
  )

export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Replaces one part, and proves that nothing else in the slide was changed. */
export function editText(
  engine: DeckEngine,
  source: string,
  index: number,
  change: { value?: string; format?: TextFormat },
): string {
  const parts = slideText(engine, source)
  const part = parts[index]
  if (!part) throw new SlideTextError(CANNOT)
  const value = oneLine(change.value ?? part.value)
  const format = change.format ?? part.format
  if (value === part.value && sameFormat(format, part.format)) return source
  if (!value) throw new SlideTextError('This text cannot be left empty.')
  if (
    part.markup &&
    !(engine === 'typst' ? isTypstMarkup : isBeamerMarkup)(value)
  )
    throw new SlideTextError(
      'This text contains source markup. Check its brackets and dollar signs.',
    )
  const encode = engine === 'typst' ? encodeTypst : encodeBeamer
  const next =
    source.slice(0, part.start) +
    encode(part, value, format) +
    source.slice(part.end)
  const after = slideText(engine, next)
  if (
    after.length !== parts.length ||
    after.some((other, at) =>
      at === index
        ? other.value !== value || !sameFormat(other.format, format)
        : other.value !== parts[at].value || other.kind !== parts[at].kind,
    )
  )
    throw new SlideTextError(CANNOT)
  return next
}

/** Adds a list item after the given one; `index` is where it ended up. */
export function addItem(engine: DeckEngine, source: string, index: number) {
  const parts = slideText(engine, source)
  const part = parts[index]
  if (part?.kind !== 'item') throw new SlideTextError(CANNOT)
  const lineStart = source.lastIndexOf('\n', part.outer.start - 1) + 1
  const before = source.slice(lineStart, part.outer.start)
  const indent = /^\s*$/.test(before) ? before : ' '.repeat(before.length)
  const next =
    source.slice(0, part.itemEnd) +
    `\n${indent}${part.marker}New point` +
    source.slice(part.itemEnd)
  const after = slideText(engine, next)
  const added = parts.filter((other) => other.start < part.itemEnd).length
  if (
    after.length !== parts.length + 1 ||
    after[added].value !== 'New point' ||
    after.some(
      (other, at) =>
        at !== added && other.value !== parts[at < added ? at : at - 1].value,
    )
  )
    throw new SlideTextError(CANNOT)
  return { source: next, index: added }
}

/** Removes a paragraph or list item together with its line. */
export function removeText(engine: DeckEngine, source: string, index: number) {
  const parts = slideText(engine, source)
  const part = parts[index]
  if (!part?.canRemove) throw new SlideTextError(CANNOT)
  const start = source.lastIndexOf('\n', part.outer.start - 1) + 1
  const newline = source.indexOf('\n', part.outer.end)
  const next =
    source.slice(0, start) + (newline < 0 ? '' : source.slice(newline + 1))
  const after = slideText(engine, next)
  if (
    after.length !== parts.length - 1 ||
    after.some(
      (other, at) => other.value !== parts[at < index ? at : at + 1].value,
    )
  )
    throw new SlideTextError(CANNOT)
  return next
}

/** Adds a paragraph or a one-item list at the end of the slide. */
export function appendText(
  engine: DeckEngine,
  source: string,
  kind: 'text' | 'item',
) {
  if (engine === 'typst')
    return `${source.trimEnd()}\n\n${kind === 'item' ? '- New point' : 'New text'}\n`
  const end = source.lastIndexOf('\\end{frame}')
  if (end < 0) throw new SlideTextError(CANNOT)
  return (
    `${source.slice(0, end).trimEnd()}\n\n` +
    (kind === 'item'
      ? '\\begin{itemize}\n  \\item New point\n\\end{itemize}\n'
      : 'New text\n') +
    source.slice(end)
  )
}

/** Renames the visible heading along with the slide, where it shows the title. */
export function retitle(
  engine: DeckEngine,
  source: string,
  from: string,
  to: string,
) {
  const parts = slideText(engine, source)
  const first = parts.findIndex((part) => part.kind !== 'heading')
  let next = source
  for (let index = parts.length - 1; index >= 0; index--) {
    const part = parts[index]
    if (
      !part.markup &&
      part.value === oneLine(from) &&
      (part.kind === 'heading' || index === first)
    )
      next = editText(engine, next, index, { value: to })
  }
  return next
}
