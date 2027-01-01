import {
  SlideTextError,
  type TextAlign,
  type TextFormat,
  type TextKind,
  type TextPart,
  type TextSize,
} from './slideText'

interface Range {
  start: number
  end: number
}

const SIZES: Record<TextSize, string> = {
  small: '0.8em',
  large: '1.2em',
  larger: '1.4em',
  huge: '1.8em',
}
const STATEMENT =
  /^(?:let|set|show|import|include|if|else|for|while|context|return)$/

const fail = (): never => {
  throw new SlideTextError('The slide source has an unclosed bracket.')
}

/** Index after one construct of Typst markup. */
function markupStep(source: string, at: number, end: number): number {
  const char = source[at]
  const two = source.slice(at, at + 2)
  if (char === '\\') return Math.min(at + 2, end)
  if (char === '`') return rawEnd(source, at, end)
  if (char === '$') return mathEnd(source, at, end)
  if (two === '//' && source[at - 1] !== ':') return lineEnd(source, at, end)
  if (two === '/*') return commentEnd(source, at, end)
  if (char === '[') return contentEnd(source, at, end)
  if (char === '#') return codeEnd(source, at, end)
  return at + 1
}

const lineEnd = (source: string, at: number, end: number) => {
  const newline = source.indexOf('\n', at)
  return newline < 0 || newline > end ? end : newline
}
function commentEnd(source: string, at: number, end: number) {
  const close = source.indexOf('*/', at + 2)
  return close < 0 || close + 2 > end ? fail() : close + 2
}
function rawEnd(source: string, at: number, end: number) {
  const ticks = /^`+/.exec(source.slice(at))![0]
  if (ticks.length === 2) return at + 2
  const close = source.indexOf(ticks, at + ticks.length)
  return close < 0 || close + ticks.length > end ? fail() : close + ticks.length
}
function mathEnd(source: string, at: number, end: number) {
  for (let i = at + 1; i < end; i++) {
    if (source[i] === '\\') i++
    else if (source[i] === '$') return i + 1
  }
  return fail()
}
function stringEnd(source: string, at: number, end: number) {
  for (let i = at + 1; i < end; i++) {
    if (source[i] === '\\') i++
    else if (source[i] === '"') return i + 1
  }
  return fail()
}
/** `at` is on `[`; markup up to its `]`. */
function contentEnd(source: string, at: number, end: number) {
  let i = at + 1
  while (i < end && source[i] !== ']') i = markupStep(source, i, end)
  return i < end ? i + 1 : fail()
}
/** One construct of Typst code, noting the content blocks it contains. */
function codeStep(source: string, at: number, end: number, found?: Range[]) {
  const char = source[at]
  const two = source.slice(at, at + 2)
  if (char === '"') return stringEnd(source, at, end)
  if (char === '$') return mathEnd(source, at, end)
  if (char === '`') return rawEnd(source, at, end)
  if (two === '//') return lineEnd(source, at, end)
  if (two === '/*') return commentEnd(source, at, end)
  if (char === '[') {
    const close = contentEnd(source, at, end)
    found?.push({ start: at + 1, end: close - 1 })
    return close
  }
  if (char === '(' || char === '{') {
    const closing = char === '(' ? ')' : '}'
    let i = at + 1
    while (i < end && source[i] !== closing) i = codeStep(source, i, end, found)
    return i < end ? i + 1 : fail()
  }
  return at + 1
}
/** `at` is on `#`; the whole embedded expression or statement. */
function codeEnd(source: string, at: number, end: number, found?: Range[]) {
  let i = at + 1
  const name = /^[\p{L}_][\p{L}\p{N}_-]*/u.exec(source.slice(i, end))?.[0]
  if (!name)
    return i < end && /[([{"]/.test(source[i])
      ? codeStep(source, i, end, found)
      : i
  i += name.length
  if (STATEMENT.test(name)) {
    while (i < end && source[i] !== '\n' && source[i] !== ';') {
      if (source[i] === ']') break
      i = codeStep(source, i, end)
    }
    return i
  }
  for (;;) {
    const member = /^\.[\p{L}_][\p{L}\p{N}_-]*/u.exec(source.slice(i, end))
    if (member) i += member[0].length
    else if (i < end && (source[i] === '(' || source[i] === '['))
      i = codeStep(source, i, end, found)
    else return i
  }
}

const SPECIAL = /[\\#$*_`<>@[\]~]/g
const escape = (text: string) =>
  text
    .replace(SPECIAL, '\\$&')
    .replace(/\/\//g, '\\/\\/')
    .replace(/^([-+/]|=+)(?=\s|$)/, '\\$1')
    .replace(/^(\d+)\.(?=\s|$)/, '$1\\.')
const unescape = (source: string) => source.replace(/\\([^\sA-Za-z0-9])/g, '$1')

export function isTypstMarkup(text: string) {
  try {
    for (let i = 0; i < text.length;) {
      if (
        text[i] === ']' ||
        (text.startsWith('//', i) && text[i - 1] !== ':') ||
        text.startsWith('/*', i) ||
        (text[i] === '\\' && i === text.length - 1)
      )
        return false
      i = markupStep(text, i, text.length)
    }
    return true
  } catch {
    return false
  }
}

const hasWords = (text: string) =>
  /[\p{L}\p{N}]/u.test(
    text
      .replace(/`+[^`]*`+|(?<!\\)\$.*?(?<!\\)\$/gs, '')
      .replace(/#[\w.-]+/g, ''),
  )
const INLINE =
  /^#(?:strong|emph|text|underline|link|sub|super|highlight|smallcaps|strike)\b/

interface Segment extends Range {
  kind: TextKind
  outer: Range
  wholeLine: boolean
  marker: string
  list: number
  itemEnd?: number
}

/** Null when the segment is not a single run of text. */
function readPart(source: string, segment: Segment): TextPart | null {
  let { start, end } = segment
  let inner: Range = { start, end }
  let format: TextFormat = {}
  let literal = false
  const text = () => source.slice(inner.start, inner.end)
  const trim = () => {
    while (inner.start < inner.end && /\s/.test(source[inner.start]))
      inner.start++
    while (inner.end > inner.start && /\s/.test(source[inner.end - 1]))
      inner.end--
  }
  const keepOutside = () => {
    start = inner.start
    end = inner.end
    format = {}
  }
  const marked = (mark: string) => {
    if (inner.end - inner.start < 3 || source[inner.start] !== mark)
      return false
    let i = inner.start + 1
    while (i < inner.end && source[i] !== mark)
      i = markupStep(source, i, inner.end)
    if (i !== inner.end - 1) return false
    inner = { start: inner.start + 1, end: inner.end - 1 }
    return true
  }
  trim()
  keepOutside()
  for (;;) {
    trim()
    if (!format.bold && marked('*')) {
      format.bold = true
      continue
    }
    if (!format.italic && marked('_')) {
      format.italic = true
      continue
    }
    const call = /^#([a-z][\w-]*)(?=[([])/.exec(text())
    if (!call || STATEMENT.test(call[1])) break
    const blocks: Range[] = []
    if (codeEnd(source, inner.start, inner.end, blocks) !== inner.end) break
    const string = /^#text\(("(?:[^"\\]|\\["\\])*")\)$/.exec(text())
    if (string) {
      literal = true
      break
    }
    const block = blocks.at(-1)
    if (blocks.length !== 1 || block!.end !== inner.end - 1) return null
    const args = source.slice(inner.start + call[0].length, block!.start - 1)
    const name = call[1]
    const next: TextFormat = { ...format }
    let known = true
    if (name === 'strong' && !args && !next.bold) next.bold = true
    else if (name === 'emph' && !args && !next.italic) next.italic = true
    else if (name === 'underline' && !args && !next.underline)
      next.underline = true
    else if (name === 'align' && !next.align) {
      const side = /^\((left|center|right)\)$/.exec(args)?.[1]
      if (side) next.align = side as TextAlign
      else known = false
    } else if (name === 'text' && !next.size && !next.color) {
      const match =
        /^\((?:size: (\S+?))?(?:, )?(?:fill: rgb\("#([0-9A-Fa-f]{6})"\))?\)$/.exec(
          args,
        )
      const size = (Object.keys(SIZES) as TextSize[]).find(
        (key) => SIZES[key] === match?.[1],
      )
      if (!match || (match[1] && !size) || (!size && !match[2])) known = false
      else {
        if (size) next.size = size
        if (match[2]) next.color = match[2].toUpperCase()
      }
    } else known = false
    inner = { ...block! }
    trim()
    if (known) format = next
    else keepOutside()
  }
  const { kind, outer, list, wholeLine, marker } = segment
  let value: string
  let markup = false
  if (literal) value = JSON.parse(text().slice(6, -1)) as string
  else {
    // A paragraph may run over several lines; anything more is a block.
    if (/\n\s*(?:\n|[-+=/]\s|\d+\.\s)/.test(text())) return null
    const raw = text().replace(/\s*\n\s*/g, ' ')
    if (
      !raw ||
      !isTypstMarkup(raw) ||
      !hasWords(raw) ||
      /\\(?:\s|$)/.test(raw) ||
      (raw.startsWith('#') && !INLINE.test(raw))
    )
      return null
    value = unescape(raw)
    markup = escape(value) !== raw
    if (markup) value = raw
  }
  return {
    kind,
    start,
    end,
    outer,
    itemEnd: segment.itemEnd ?? outer.end,
    value,
    markup,
    literal,
    format,
    canFormat: kind === 'text' || kind === 'item',
    canAlign:
      kind === 'text' &&
      wholeLine &&
      start === outer.start &&
      end === outer.end,
    canRemove:
      wholeLine &&
      (kind === 'text' || kind === 'item') &&
      segment.itemEnd === undefined,
    marker,
    list,
  }
}

/** End of the deeper indented lines after an item, which belong to it. */
function nestedEnd(source: string, { outer }: Segment, end: number) {
  const column = outer.start - (source.lastIndexOf('\n', outer.start - 1) + 1)
  let at = lineEnd(source, outer.end, end) + 1
  let last: number | undefined
  while (at < end) {
    const stop = lineEnd(source, at, end)
    const line = source.slice(at, stop)
    if (line.trim()) {
      if (/^\s*/.exec(line)![0].length <= column) break
      if (!/^\s*\/\//.test(line)) last = at + line.trimEnd().length
    }
    at = stop + 1
  }
  return last
}

export function typstSegments(source: string): TextPart[] {
  const parts: TextPart[] = []
  let blocks = 0

  const read = (start: number, end: number) => {
    const list = ++blocks
    let open: Segment | null = null
    const close = () => {
      if (!open) return
      const segment = open
      open = null
      if (segment.kind === 'item')
        segment.itemEnd = nestedEnd(source, segment, end)
      const part = readPart(source, segment)
      if (part) parts.push(part)
      else {
        const found: Range[] = []
        for (let i = segment.start; i < segment.end;)
          i =
            source[i] === '#'
              ? codeEnd(source, i, segment.end, found)
              : markupStep(source, i, segment.end)
        for (const range of found) read(range.start, range.end)
      }
    }
    let at = start
    while (at < end) {
      // A line runs on while a bracket, formula or string is open.
      let stop = at
      let comment = false
      const breaks: number[] = []
      while (stop < end && source[stop] !== '\n') {
        if (source[stop] === '\\' && /\s/.test(source[stop + 1] ?? ' ')) {
          breaks.push(stop++)
          continue
        }
        if (
          /^\/[/*]/.test(source.slice(stop, stop + 2)) &&
          source[stop - 1] !== ':'
        )
          comment = true
        stop = markupStep(source, stop, end)
      }
      const lead = /^\s*/.exec(source.slice(at, stop))![0].length
      const outer = { start: at + lead, end: stop }
      while (outer.end > outer.start && /\s/.test(source[outer.end - 1]))
        outer.end--
      const line = source.slice(outer.start, outer.end)
      // Only a paragraph that fills its lines can be aligned or removed.
      const lineStart = source.lastIndexOf('\n', outer.start - 1) + 1
      const newline = source.indexOf('\n', outer.end)
      const wholeLine =
        !source.slice(lineStart, outer.start).trim() &&
        !source.slice(outer.end, newline < 0 ? undefined : newline).trim()
      const marker = /^(?:(=+)|[-+]|\d+\.)\s+/.exec(line)
      const keyword = /^#([\w-]+)/.exec(line)?.[1]
      if (
        !line ||
        comment ||
        /^(?:\$\s|```)/.test(line) ||
        (keyword && STATEMENT.test(keyword))
      )
        close()
      else if (marker) {
        close()
        open = {
          kind: marker[1] ? 'heading' : 'item',
          start: outer.start + marker[0].length,
          end: outer.end,
          outer,
          wholeLine,
          marker: marker[1] ? '' : marker[0],
          list,
        }
        if (marker[1]) close()
      } else if (breaks.length) {
        close()
        let from = outer.start
        for (const to of [...breaks, outer.end]) {
          open = {
            kind: 'text',
            start: from,
            end: Math.min(to, outer.end),
            outer: { start: from, end: Math.min(to, outer.end) },
            wholeLine: false,
            marker: '',
            list,
          }
          close()
          from = to + 1
        }
      } else if (line.startsWith('#')) {
        close()
        open = {
          kind: 'text',
          ...outer,
          outer,
          wholeLine,
          marker: '',
          list,
        }
        close()
      } else if (open) {
        const current: Segment = open
        current.end = outer.end
        current.outer = { start: current.outer.start, end: outer.end }
        current.wholeLine = current.wholeLine && wholeLine
      } else
        open = {
          kind: 'text',
          ...outer,
          outer,
          wholeLine,
          marker: '',
          list,
        }
      at = stop + 1
    }
    close()
  }
  read(0, source.length)
  return parts.map((part) =>
    source.slice(0, part.outer.start).trimEnd().endsWith('caption: [')
      ? { ...part, kind: 'caption', canFormat: false, canAlign: false }
      : part,
  )
}

export function encodeTypst(
  part: Pick<TextPart, 'markup' | 'literal'>,
  value: string,
  format: TextFormat,
) {
  let text = part.literal
    ? `#text(${JSON.stringify(value)})`
    : part.markup
      ? value
      : escape(value)
  const wrap = (mark: string, name: string) =>
    part.markup && text.includes(mark)
      ? `#${name}[${text}]`
      : `${mark}${text}${mark}`
  if (format.bold) text = wrap('*', 'strong')
  if (format.italic) text = wrap('_', 'emph')
  if (format.underline) text = `#underline[${text}]`
  const args = [
    format.size && `size: ${SIZES[format.size]}`,
    format.color && `fill: rgb("#${format.color}")`,
  ].filter(Boolean)
  if (args.length) text = `#text(${args.join(', ')})[${text}]`
  return format.align ? `#align(${format.align})[${text}]` : text
}
