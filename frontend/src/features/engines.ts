import type { DeckEngine, Project } from '../api/types'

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
