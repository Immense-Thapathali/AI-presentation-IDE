import type { StreamParser, StringStream } from '@codemirror/language'

// Highlighting only: a small approximation of Typst's markup, code and math modes.
export interface TypstState {
  comment: number
  math: boolean
  /** Length of the open raw-block fence, or 0. */
  raw: number
  /** Open delimiters inside code: `(` and `{` hold code, `[` holds markup. */
  stack: string[]
  /** Stack depth of a line statement such as `#let`, or null. */
  statement: number | null
  /** A `#name` was just read, so a following `(` or `[` belongs to it. */
  call: boolean
}

const keywords =
  /^(?:let|set|show|import|include|if|else|for|while|return|break|continue|context|in|not|and|or|as)(?![\p{L}\p{N}_-])/u
const statementKeywords =
  /^(?:let|set|show|import|include|return|if|for|while)$/
const identifier = /^[\p{L}_][\p{L}\p{N}_-]*/u
const number =
  /^\d+(?:\.\d+)?(?:e[+-]?\d+)?(?:pt|mm|cm|in|em|fr|deg|rad|%)?(?![\p{L}\p{N}_])/u

function comment(stream: StringStream, state: TypstState) {
  while (!stream.eol()) {
    if (stream.match('*/')) {
      if (--state.comment === 0) break
    } else if (stream.match('/*')) state.comment++
    else stream.next()
  }
  return 'comment'
}

function raw(stream: StringStream, state: TypstState) {
  const fence = '`'.repeat(state.raw)
  while (!stream.eol()) {
    if (stream.match(fence)) {
      state.raw = 0
      break
    }
    stream.next()
  }
  return 'string.special'
}

/** Reads what follows `#` or a keyword position in code. */
function word(stream: StringStream, state: TypstState) {
  const keyword = stream.match(keywords) as RegExpMatchArray | null
  if (keyword) {
    if (state.statement === null && statementKeywords.test(keyword[0]))
      state.statement = state.stack.length
    return 'keyword'
  }
  if (stream.match(/^(?:true|false|none|auto)(?![\p{L}\p{N}_-])/u))
    return 'atom'
  if (stream.match(identifier)) {
    while (stream.match(/^\.[\p{L}_][\p{L}\p{N}_-]*/u));
    state.call = true
    return 'variableName.function'
  }
  return null
}

function open(state: TypstState, delimiter: string) {
  state.stack.push(delimiter)
  return 'bracket'
}

function close(state: TypstState, delimiter: string) {
  if (state.stack.at(-1) !== delimiter) return false
  state.stack.pop()
  if (state.statement !== null && state.stack.length < state.statement)
    state.statement = null
  return true
}

export const typst: StreamParser<TypstState> = {
  name: 'typst',
  startState: () => ({
    comment: 0,
    math: false,
    raw: 0,
    stack: [],
    statement: null,
    call: false,
  }),
  copyState: (state) => ({ ...state, stack: [...state.stack] }),
  languageData: {
    commentTokens: { line: '//', block: { open: '/*', close: '*/' } },
  },
  token(stream, state) {
    if (stream.sol() && state.statement === state.stack.length)
      state.statement = null
    if (state.comment) return comment(stream, state)
    if (state.raw) return raw(stream, state)

    const afterCall = state.call
    state.call = false
    if (stream.eatSpace()) return null
    if (stream.match('//')) {
      stream.skipToEnd()
      return 'comment'
    }
    if (stream.match('/*')) {
      state.comment = 1
      return comment(stream, state)
    }
    if (stream.match(/^\\./)) return 'atom'

    if (state.math) {
      if (stream.eat('$')) {
        state.math = false
        return 'atom'
      }
      if (stream.match(/^"(?:[^"\\]|\\.)*"/)) return 'string'
      if (stream.match(number)) return 'number'
      if (stream.eat('#')) return word(stream, state)
      stream.next()
      stream.eatWhile(/[^$"#/\\\d\s]/)
      return 'atom'
    }

    if (afterCall && stream.eat('(')) return open(state, '(')
    if (afterCall && stream.eat('[')) return open(state, '[')
    if (stream.eat('$')) {
      state.math = true
      return 'atom'
    }
    const fence = stream.match(/^`+/) as RegExpMatchArray | null
    if (fence) {
      // Two backticks are an empty raw span.
      if (fence[0].length === 2) return 'string.special'
      state.raw = fence[0].length
      return raw(stream, state)
    }
    if (stream.match(/^<[\p{L}\p{N}_.:-]+>/u)) return 'typeName'

    const top = state.stack.at(-1)
    const code =
      top === '(' || top === '{' || state.statement === state.stack.length

    if (stream.eat('#')) {
      if (stream.eat('(')) return open(state, '(')
      if (stream.eat('{')) return open(state, '{')
      return word(stream, state) ?? 'keyword'
    }

    if (code) {
      if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return 'string'
      if (stream.match(number)) return 'number'
      const next = stream.peek()!
      if ('([{'.includes(next)) {
        stream.next()
        return open(state, next)
      }
      if (')]}'.includes(next)) {
        stream.next()
        const closed = close(state, { ')': '(', ']': '[', '}': '{' }[next]!)
        state.call = closed && next !== '}'
        return 'bracket'
      }
      const token = word(stream, state)
      if (token) return token
      stream.next()
      return 'operator'
    }

    if (stream.eat(']')) {
      if (close(state, '[')) {
        state.call = true
        return 'bracket'
      }
      return null
    }
    const before = stream.string.slice(0, stream.pos)
    if (/^\s*$/.test(before)) {
      if (stream.match(/^=+\s(?:[^<\]#$/]|\/(?![/*]))*/)) return 'heading'
    }
    if (stream.match(/^https?:\/\/[^\s\]]*/)) return 'string'
    if (!/[\p{L}\p{N}]$/u.test(before)) {
      if (stream.match(/^\*[^*\s](?:[^*]*[^*\s])?\*/)) return 'strong'
      if (stream.match(/^_[^_\s](?:[^_]*[^_\s])?_(?![\p{L}\p{N}])/u))
        return 'emphasis'
      if (stream.match(/^@[\p{L}\p{N}_](?:[\p{L}\p{N}_.:-]*[\p{L}\p{N}_-])?/u))
        return 'typeName'
    }
    if (stream.match(/^[\p{L}\p{N}]+/u)) return null
    stream.next()
    return null
  },
}
