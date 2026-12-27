import type { DeckEngine, LatexCompiler, Project } from '../api/types'

export const LATEX_COMPILERS: Record<
  LatexCompiler,
  { label: string; description: string }
> = {
  pdflatex: { label: 'pdfLaTeX', description: 'Fastest, classic.' },
  xelatex: {
    label: 'XeLaTeX',
    description: 'System and OpenType fonts via fontspec.',
  },
  lualatex: {
    label: 'LuaLaTeX',
    description: 'OpenType fonts and Lua scripting.',
  },
}

/** Engine-specific facts. A deck's engine is fixed when it is created. */
export const ENGINES: Record<
  DeckEngine,
  {
    label: string
    optionLabel: string
    textSource: string
    templatePath: string
  }
> = {
  beamer: {
    label: 'Beamer',
    optionLabel: 'Beamer (LaTeX)',
    textSource: 'slide.tex',
    templatePath: 'template/preamble.tex',
  },
  typst: {
    label: 'Typst',
    optionLabel: 'Typst (Touying)',
    textSource: 'slide.typ',
    templatePath: 'template/deck.typ',
  },
}

export const deckEngine = (
  manifest: Pick<Project['manifest'], 'engine'> | null | undefined,
): DeckEngine => manifest?.engine ?? 'beamer'

/** Null for decks that are not compiled with LaTeX. */
export const deckCompiler = (
  manifest:
    Pick<Project['manifest'], 'engine' | 'latexCompiler'> | null | undefined,
): LatexCompiler | null =>
  deckEngine(manifest) === 'beamer'
    ? (manifest?.latexCompiler ?? 'pdflatex')
    : null
