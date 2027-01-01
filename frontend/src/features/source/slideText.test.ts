import { describe, expect, it } from 'vitest'
import {
  layoutSource,
  SLIDE_LAYOUTS,
} from '../../../../backend/src/engines/layouts'
import type { DeckEngine } from '../../api'
import {
  addItem,
  appendText,
  editText,
  removeText,
  retitle,
  slideText,
} from './slideText'

const values = (engine: DeckEngine, source: string) =>
  slideText(engine, source).map((part) => `${part.kind}: ${part.value}`)

const ENGINES = ['beamer', 'typst'] as const

const sources = Object.entries(
  import.meta.glob<string>('../../../../fixtures/*/slides/*/slide.{tex,typ}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
).map(([slide, source]) => ({
  engine: (slide.endsWith('.typ') ? 'typst' : 'beamer') as DeckEngine,
  slide,
  source,
}))

describe('slideText', () => {
  it('finds the text of every layout that has some', () => {
    for (const engine of ENGINES) {
      const found = Object.fromEntries(
        SLIDE_LAYOUTS.map((layout) => [
          layout,
          values(engine, layoutSource(engine, layout, 'A & B')),
        ]),
      )
      expect(found['title-content']).toEqual([
        'heading: A & B',
        'item: First point',
        'item: Second point',
      ])
      expect(found['two-column']).toEqual([
        'heading: A & B',
        'text: Left column',
        'text: First idea',
        'text: Right column',
        'text: Second idea',
      ])
      expect(found.title).toEqual(['text: A & B', 'text: Subtitle or author'])
      expect(found['image-text']).toContain('item: Second point')
      expect(found.figure).toContain('caption: Describe the figure.')
      expect(found.equation).toEqual(['heading: A & B'])
      expect(found.blank).toEqual([])
      expect(found['full-image']).toEqual([])
      expect(found.section[0]).toBe('heading: A & B')
    }
  })

  it('changes only the edited text in real slides, for every part', () => {
    expect(sources.length).toBeGreaterThan(12)
    for (const { engine, slide, source } of sources) {
      const parts = slideText(engine, source)
      expect(parts.length, slide).toBeGreaterThan(0)
      parts.forEach((part, index) => {
        const next = editText(engine, source, index, {
          value: part.markup ? `${part.value} more` : 'Changed & 100% #1',
        })
        const tail = source.length - part.end
        expect(next.slice(0, part.start)).toBe(source.slice(0, part.start))
        expect(next.slice(next.length - tail)).toBe(source.slice(part.end))
      })
    }
  })

  it('round-trips characters that are special in the source', () => {
    const text = String.raw`50% of $5 & #1_a {b} \c ~ ^ <d> [e] *f* @g // h`
    for (const engine of ENGINES) {
      for (const layout of ['title-content', 'title'] as const) {
        const source = layoutSource(engine, layout, 'T')
        const next = editText(engine, source, 1, { value: text })
        expect(slideText(engine, next)[1].value).toBe(text)
      }
    }
    const typst = layoutSource('typst', 'title-content', 'T')
    for (const value of ['- dash', '1. one', '= equals'])
      expect(
        slideText('typst', editText('typst', typst, 1, { value }))[1],
      ).toMatchObject({ value, kind: 'item' })
  })

  it('applies, combines and removes formatting', () => {
    const format = {
      bold: true,
      italic: true,
      underline: true,
      size: 'large',
      color: 'AA0011',
      align: 'center',
    } as const
    for (const engine of ENGINES) {
      const source = appendText(
        engine,
        layoutSource(engine, 'equation', 'T'),
        'text',
      )
      const styled = editText(engine, source, 1, { format })
      expect(slideText(engine, styled)[1]).toMatchObject({
        value: 'New text',
        format,
      })
      expect(editText(engine, styled, 1, { format: {} })).toBe(source)
    }
    expect(
      editText('beamer', '\\begin{frame}\nHi\n\\end{frame}', 0, {
        format: { size: 'huge', align: 'right' },
      }),
    ).toContain('{\\raggedleft\\Huge Hi\\par}')
  })

  it('leaves formulas, code, drawings and comments alone', () => {
    const beamer = String.raw`\begin{frame}[fragile]{T}
% A comment
\[
  x = y
\]
\begin{tikzpicture}
  \node {label};
\end{tikzpicture}
\begin{verbatim}
plain words
\end{verbatim}
\includegraphics[width=3cm]{flux}
Words with \(x\) inside
\end{frame}`
    expect(values('beamer', beamer)).toEqual([
      'heading: T',
      String.raw`text: Words with \(x\) inside`,
    ])
    const typst = [
      '#import "/a.typ": *',
      '#let f(x) = [hidden]',
      '// comment',
      '== T',
      '$ x = y $',
      '```py\nplain words\n```',
      '#image("a.png")',
      'Words with $x$ inside',
    ].join('\n')
    expect(values('typst', typst)).toEqual([
      'heading: T',
      'text: Words with $x$ inside',
    ])
  })

  it('refuses edits that would break the slide', () => {
    const beamer = '\\begin{frame}{T}\nWith $x$ here\n\\end{frame}'
    for (const value of ['With $x here', 'a {b $x$', 'a $x$ % c', ''])
      expect(() => editText('beamer', beamer, 1, { value })).toThrow()
    const typst = '== T\n\nWith $x$ here'
    for (const value of [
      'With $x here',
      'a] $x$',
      'a [b $x$',
      '$x$ /* c */',
      '',
    ])
      expect(() => editText('typst', typst, 1, { value })).toThrow()
    expect(slideText('typst', '== T\n\n#grid([open')).toEqual([])
    expect(slideText('beamer', '\\begin{frame}{T}\nopen')).toEqual([])
  })

  it('adds and removes list items but keeps a list valid', () => {
    for (const engine of ENGINES) {
      const source = layoutSource(engine, 'image-text', 'T')
      const { source: added, index } = addItem(engine, source, 1)
      expect(index).toBe(2)
      expect(values(engine, added)).toEqual([
        'heading: T',
        'item: First point',
        'item: New point',
        'item: Second point',
      ])
      expect(removeText(engine, added, 2)).toBe(source)
    }
    const one =
      '\\begin{frame}\n\\begin{itemize}\n\\item a\n\\end{itemize}\n\\end{frame}'
    expect(() => removeText('beamer', one, 0)).toThrow()
  })

  it('treats what is nested in a list item as part of it', () => {
    for (const [engine, source, added] of [
      [
        'beamer',
        String.raw`\begin{frame}
\begin{itemize}
  \item The law:
  \[ E = mc^2 \]
  \item Second
\end{itemize}
\end{frame}`,
        String.raw`\]
  \item New point
  \item Second`,
      ],
      [
        'typst',
        '- The law:\n  $ x = y $\n- Second',
        '$\n- New point\n- Second',
      ],
    ] as const) {
      expect(slideText(engine, source)[0].canRemove).toBe(false)
      expect(slideText(engine, source)[1].canRemove).toBe(true)
      expect(() => removeText(engine, source, 0)).toThrow()
      expect(addItem(engine, source, 0)).toMatchObject({
        source: expect.stringContaining(added),
        index: 1,
      })
    }
    const nested = '- a\n  - b\n- c'
    expect(addItem('typst', nested, 0)).toEqual({
      source: '- a\n  - b\n- New point\n- c',
      index: 2,
    })
  })

  it('never turns text into an option of the command before it', () => {
    const source = layoutSource('beamer', 'title-content', 'T')
    for (const value of ['[Draft] results', '[0,1) is half open']) {
      const next = editText('beamer', source, 1, { value })
      expect(next).toContain(String.raw`\item {[}`)
      expect(slideText('beamer', next)[1]).toMatchObject({
        value,
        markup: false,
      })
    }
    expect(
      values(
        'beamer',
        '\\begin{frame}\n\\begin{itemize}\n\\item [A] Word\n\\end{itemize}\n\\end{frame}',
      ),
    ).toEqual(['item: Word'])
  })

  it('renames the heading that shows the slide title, and nothing else', () => {
    for (const engine of ENGINES) {
      for (const layout of ['title', 'section', 'title-content'] as const) {
        const source = layoutSource(engine, layout, 'Old')
        expect(retitle(engine, source, 'Old', 'New 50%')).toBe(
          layoutSource(engine, layout, 'New 50%'),
        )
        expect(retitle(engine, source, 'Other', 'New')).toBe(source)
      }
    }
  })
})
