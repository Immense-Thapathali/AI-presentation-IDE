import type { DeckEngine } from '../../api'
import type { CommandId } from '../keyboard/commands'

export type FormatId = Extract<CommandId, `format.${string}`>

const latexBlock = (name: string): [string, string] => [
  `\\begin{${name}}\n`,
  `\n\\end{${name}}`,
]
const typstAlign = (side: string): [string, string] => [`#align(${side})[`, ']']

/** Markup placed around the selection by each formatting command. */
export const FORMAT_MARKUP: Record<
  DeckEngine,
  Record<FormatId, [string, string]>
> = {
  beamer: {
    'format.bold': ['\\textbf{', '}'],
    'format.italic': ['\\textit{', '}'],
    'format.underline': ['\\underline{', '}'],
    'format.alignLeft': latexBlock('flushleft'),
    'format.alignCenter': latexBlock('center'),
    'format.alignRight': latexBlock('flushright'),
  },
  typst: {
    'format.bold': ['*', '*'],
    'format.italic': ['_', '_'],
    'format.underline': ['#underline[', ']'],
    'format.alignLeft': typstAlign('left'),
    'format.alignCenter': typstAlign('center'),
    'format.alignRight': typstAlign('right'),
  },
}
