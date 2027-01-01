import {
  SlideTextError,
  type TextFormat,
  type TextKind,
  type TextPart,
  type TextSize,
} from './slideText'

/** Environments whose contents are ordinary text. All others are skipped. */
const TEXT_ENVIRONMENTS = new Set(
  (
    'frame itemize enumerate columns column block exampleblock alertblock ' +
    'theorem proof definition definitions lemma example examples corollary ' +
    'fact figure table center flushleft flushright quote quotation minipage'
  ).split(' '),
)
const BOXES = 'block|exampleblock|alertblock'

const SIZES: Record<TextSize, string> = {
  small: 'small',
  large: 'large',
  larger: 'Large',
  huge: 'Huge',
}
const ALIGN = { left: 'raggedright', center: 'centering', right: 'raggedleft' }
const DECLARATION =
  /^\\(centering|raggedright|raggedleft|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|bfseries|itshape|ttfamily|sffamily|rmfamily|scshape|color(?:\[[^\]]*\])?\{[^{}]*\})(?![A-Za-z])\s*/
const INLINE =
  /^\\(?:textbf|textit|emph|underline|textcolor|texttt|textsc|textsf|textrm|text|alert|structure|href|url|textbackslash|textasciitilde|textasciicircum|ldots|dots|LaTeX|TeX|[($&%#_{}'"`^~=.,])/
const FORBIDDEN =
  /\\(?:begin|end|item|column|includegraphics|input|include|verb|vspace|hspace|pause|only|uncover|par|def|newcommand)(?![A-Za-z])|\\\\|\\[[\]]|\$\$/

const ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  $: '\\$',
  '&': '\\&',
  '#': '\\#',
  '%': '\\%',
  _: '\\_',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
}
const UNESCAPES = Object.fromEntries(
  Object.entries(ESCAPES).map(([plain, source]) => [source, plain]),
)

// A leading bracket would be read as an option of the command before it.
const escape = (text: string) =>
  text
    .replace(/[\\{}$&#%_^~<>|]/g, (char) => ESCAPES[char])
    .replace(/^\[/, '{[}')
const unescape = (source: string) =>
  source
    .replace(/^\{\[\}/, '[')
    .replace(
      /\\(?:text(?:backslash|asciicircum|asciitilde|less|greater|bar)\{\}|[{}$&#%_])/g,
      (match) => UNESCAPES[match],
    )

/** Index after the group opening at `at`, or -1 when it does not close. */
function groupEnd(source: string, at: number, end = source.length) {
  let depth = 0
  for (let i = at; i < end; i++) {
    if (source[i] === '\\') i++
    else if (source[i] === '{') depth++
    else if (source[i] === '}' && --depth === 0) return i + 1
  }
  return -1
}

/** Brace balance of a line, and where its comment starts. */
function measure(line: string) {
  let depth = 0
  let lowest = 0
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++
    else if (line[i] === '%') return { depth, lowest, comment: i }
    else if (line[i] === '{') depth++
    else if (line[i] === '}') lowest = Math.min(lowest, --depth)
  }
  return { depth, lowest, comment: -1 }
}

const dollars = (text: string) =>
  text.replace(/\\[\s\S]/g, '').split('$').length - 1

export function isBeamerMarkup(text: string) {
  const { depth, lowest, comment } = measure(text)
  return (
    !depth &&
    !lowest &&
    comment < 0 &&
    !FORBIDDEN.test(text) &&
    dollars(text) % 2 === 0 &&
    text.split('\\(').length === text.split('\\)').length &&
    !/\\$/.test(text)
  )
}

/** Whether there are words outside formulas and commands. */
const hasWords = (text: string) =>
  /[\p{L}\p{N}]/u.test(
    text
      .replace(/\\\(.*?\\\)|(?<!\\)\$.*?(?<!\\)\$/g, '')
      .replace(/\\[A-Za-z]+/g, ''),
  )

interface Segment {
  kind: TextKind
  start: number
  end: number
  outer: { start: number; end: number }
  list: number
  wholeLine: boolean
  itemEnd?: number
}

function readPart(source: string, segment: Segment): TextPart | null {
  let { start, end } = segment
  let inner = { start, end }
  let format: TextFormat = {}
  const text = () => source.slice(inner.start, inner.end)
  const trim = () => {
    while (inner.start < inner.end && /\s/.test(source[inner.start]))
      inner.start++
    while (inner.end > inner.start && /\s/.test(source[inner.end - 1]))
      inner.end--
  }
  // Formatting outside something unknown stays as it is written.
  const keepOutside = () => {
    start = inner.start
    end = inner.end
    format = {}
  }
  const wrapper = (prefix: string, key: keyof TextFormat) => {
    if (
      format[key] ||
      !text().startsWith(prefix) ||
      groupEnd(source, inner.start + prefix.length - 1, inner.end) !== inner.end
    )
      return false
    inner = { start: inner.start + prefix.length, end: inner.end - 1 }
    return true
  }
  trim()
  keepOutside()
  for (;;) {
    trim()
    const declaration = DECLARATION.exec(text())
    const tail = /\s*(?:\\par|\\\\(?:\[[^\]]*\])?)$/.exec(text())
    if (declaration || tail) {
      if (declaration) inner.start += declaration[0].length
      if (tail) inner.end -= tail[0].length
      if (inner.start >= inner.end) return null
      keepOutside()
      continue
    }
    if (
      source[inner.start] === '{' &&
      groupEnd(source, inner.start, inner.end) === inner.end
    ) {
      const body = { start: inner.start + 1, end: inner.end - 1 }
      const next: TextFormat = { ...format }
      let known = true
      for (;;) {
        const found = DECLARATION.exec(source.slice(body.start, body.end))
        if (!found) break
        body.start += found[0].length
        const align = (['left', 'center', 'right'] as const).find(
          (side) => ALIGN[side] === found[1],
        )
        const size = (Object.keys(SIZES) as TextSize[]).find(
          (key) => SIZES[key] === found[1],
        )
        if (align && !next.align) next.align = align
        else if (size && !next.size) next.size = size
        else known = false
      }
      const par = /\s*\\par\s*$/.exec(source.slice(body.start, body.end))
      if (par) body.end -= par[0].length
      if (next.align && !par) known = false
      inner = body
      trim()
      if (known) format = next
      else keepOutside()
      continue
    }
    const color = /^\\textcolor\[HTML\]\{([0-9A-Fa-f]{6})\}\{/.exec(text())
    if (color && wrapper(color[0], 'color')) {
      format.color = color[1].toUpperCase()
      continue
    }
    if (wrapper('\\textbf{', 'bold')) format.bold = true
    else if (wrapper('\\textit{', 'italic')) format.italic = true
    else if (wrapper('\\underline{', 'underline')) format.underline = true
    else break
  }
  const raw = text().replace(/\s*\n\s*/g, ' ')
  if (
    !raw ||
    !isBeamerMarkup(raw) ||
    !hasWords(raw) ||
    (raw.startsWith('\\') && !INLINE.test(raw))
  )
    return null
  const plain = unescape(raw)
  const markup = escape(plain) !== raw
  const { kind, outer, list, wholeLine } = segment
  return {
    kind,
    start,
    end,
    outer,
    itemEnd: segment.itemEnd ?? outer.end,
    value: markup ? raw : plain,
    markup,
    literal: false,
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
    marker: kind === 'item' ? '\\item ' : '',
    list,
  }
}

export function beamerSegments(source: string): TextPart[] {
  const segments: Segment[] = []
  const environments: { name: string; list: number }[] = []
  let lists = 0
  let depth = 0
  let displayMath: string | null = null
  let open: Segment | null = null
  let offset = 0

  /** The latest item of each list, until its next item or its end. */
  const items = new Map<number, Segment>()
  const closeItem = (list: number, at: number) => {
    const item = items.get(list)
    items.delete(list)
    if (!item) return
    const rest = source.slice(item.outer.end, at)
    if (rest.replace(/^\s*%.*$/gm, '').trim())
      item.itemEnd = item.outer.end + rest.trimEnd().length
  }

  const argument = (
    kind: TextKind,
    command: RegExp,
    line: string,
    at: number,
  ) => {
    const match = command.exec(line)
    if (!match) return
    const brace = at + match.index + match[0].length - 1
    const end = groupEnd(source, brace, at + line.length)
    if (end < 0) return
    const outer = { start: brace + 1, end: end - 1 }
    segments.push({ kind, ...outer, outer, list: 0, wholeLine: false })
  }

  for (const full of source.split('\n')) {
    const at = offset
    offset += full.length + 1
    const { depth: change, lowest, comment } = measure(full)
    const line = comment < 0 ? full : full.slice(0, comment)
    const previous = open
    open = null

    const skipped = environments.at(-1)
    if (skipped && !TEXT_ENVIRONMENTS.has(skipped.name)) {
      const close = `\\end{${skipped.name}}`
      if (!full.includes(close)) continue
      environments.pop()
      continue
    }
    if (displayMath) {
      if (line.includes(displayMath)) displayMath = null
      continue
    }
    if (/^\s*\\item(?![A-Za-z])/.test(line) && environments.length)
      closeItem(environments.at(-1)!.list, at)
    const opened = depth
    depth += change
    if (/\\begin\{frame\}/.test(line)) depth = Math.max(0, change)
    // Not `\\\\[1ex]`, which is a line break with extra space.
    const display = /(?<!\\)\\\[/.test(line)
    if (display || dollars(line.replace(/\$\$/g, '')) % 2) {
      if (display && !line.includes('\\]')) displayMath = '\\]'
      continue
    }
    if (line.includes('$$')) {
      if (line.split('$$').length % 2 === 0) displayMath = '$$'
      continue
    }

    if (opened === 0 && change === 0 && lowest === 0) {
      argument('heading', /^\s*\\section\*?\{/, line, at)
      argument(
        'heading',
        /\\begin\{frame\}(?:<[^>]*>)?(?:\[[^\]]*\]){0,2}\{/,
        line,
        at,
      )
      argument('heading', /\\frame(?:sub)?title\{/, line, at)
      argument('box', new RegExp(`\\\\begin\\{(?:${BOXES})\\}\\{`), line, at)
      argument('caption', /\\caption\{/, line, at)
    }

    const tokens = [...line.matchAll(/\\(begin|end)\{([A-Za-z*]+)\}/g)]
    for (const [, which, name] of tokens) {
      if (which === 'begin') environments.push({ name, list: ++lists })
      else {
        const last = environments.map((env) => env.name).lastIndexOf(name)
        if (last < 0) continue
        for (const { list } of environments.slice(last)) closeItem(list, at)
        environments.length = last
      }
    }
    if (
      tokens.length ||
      comment >= 0 ||
      opened !== 0 ||
      change !== 0 ||
      lowest !== 0 ||
      !line.trim() ||
      !environments.some(({ name }) => name === 'frame')
    )
      continue

    const lead = /^\s*/.exec(line)![0].length
    const outer = { start: at + lead, end: at + line.trimEnd().length }
    const item =
      /^\s*\\item(?:\s*<[^>]*>)?(?:\s*\[[^\]]*\])?(?:\s+|(?=[{$]))/.exec(line)
    const list = environments.at(-1)!.list
    if (item) {
      open = {
        kind: 'item',
        start: at + item[0].length,
        end: outer.end,
        outer,
        list,
        wholeLine: true,
      }
      items.set(list, open)
      segments.push(open)
      continue
    }
    const text = line.trim()
    if (text.startsWith('\\') && !INLINE.test(text) && !DECLARATION.test(text))
      continue
    const startsBlock = DECLARATION.test(text) || /^\{\s*\\/.test(text)
    const endsBlock =
      previous &&
      /\\par\s*\}?$|\\\\(?:\[[^\]]*\])?$/.test(
        source.slice(previous.start, previous.end),
      )
    if (previous && !startsBlock && !endsBlock) {
      previous.end = outer.end
      previous.outer.end = outer.end
      open = previous
      continue
    }
    open = {
      kind: 'text',
      ...outer,
      outer,
      list,
      wholeLine: true,
    }
    segments.push(open)
  }
  if (environments.length)
    throw new SlideTextError('The slide source has an unclosed environment.')
  return finish(segments.flatMap((segment) => readPart(source, segment) ?? []))
}

/** A LaTeX list must keep at least one item. */
function finish(parts: TextPart[]) {
  return parts.map((part) =>
    part.kind === 'item' &&
    parts.filter((other) => other.kind === 'item' && other.list === part.list)
      .length < 2
      ? { ...part, canRemove: false }
      : part,
  )
}

export function encodeBeamer(
  part: Pick<TextPart, 'kind' | 'markup'>,
  value: string,
  format: TextFormat,
) {
  let text = part.markup ? value : escape(value)
  if (format.bold) text = `\\textbf{${text}}`
  if (format.italic) text = `\\textit{${text}}`
  if (format.underline) text = `\\underline{${text}}`
  if (format.color) text = `\\textcolor[HTML]{${format.color}}{${text}}`
  const declarations =
    (format.align ? `\\${ALIGN[format.align]}` : '') +
    (format.size ? `\\${SIZES[format.size]}` : '')
  if (!declarations) return text
  const space = /^[\\{]/.test(text) ? '' : ' '
  return `{${declarations}${space}${text}${part.kind === 'text' ? '\\par' : ''}}`
}
