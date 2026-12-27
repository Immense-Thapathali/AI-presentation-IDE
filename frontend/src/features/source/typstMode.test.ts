import { StringStream } from '@codemirror/language'
import { describe, expect, it } from 'vitest'
import { modeFor } from './languages'
import { typst } from './typstMode'

function tokenize(source: string) {
  const state = typst.startState!(2)
  return source.split('\n').flatMap((line) => {
    const stream = new StringStream(line, 2, 2)
    const tokens: [string, string][] = []
    while (!stream.eol()) {
      stream.start = stream.pos
      const style = typst.token(stream, state)
      expect(stream.pos).toBeGreaterThan(stream.start)
      if (style) tokens.push([stream.current(), style])
    }
    return tokens
  })
}

describe('Typst highlighting', () => {
  it('selects the mode for .typ files', () => {
    expect(modeFor('slides/001/slide.typ')).toBe('typst')
  })

  it('marks headings, comments and math', () => {
    expect(
      tokenize('== Flux <flux>\n/* a\nb */ $Phi$ // note\nsee @flux'),
    ).toEqual([
      ['== Flux ', 'heading'],
      ['<flux>', 'typeName'],
      ['/* a', 'comment'],
      ['b */', 'comment'],
      ['$', 'atom'],
      ['Phi', 'atom'],
      ['$', 'atom'],
      ['// note', 'comment'],
      ['@flux', 'typeName'],
    ])
  })

  it('switches between code and markup', () => {
    const tokens = tokenize(
      '#import "/template/deck.typ": *\n#text(size: 12pt)[say "hi" for *all*]',
    )
    expect(tokens).toContainEqual(['#import', 'keyword'])
    expect(tokens).toContainEqual(['"/template/deck.typ"', 'string'])
    expect(tokens).toContainEqual(['#text', 'variableName.function'])
    expect(tokens).toContainEqual(['12pt', 'number'])
    expect(tokens).toContainEqual(['*all*', 'strong'])
    expect(tokens.map(([text]) => text)).not.toContain('for')
  })
})
