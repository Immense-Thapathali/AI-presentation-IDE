import type { Extension } from '@codemirror/state'
import { StreamLanguage } from '@codemirror/language'

export type SourceMode =
  'latex' | 'typst' | 'python' | 'json' | 'markdown' | 'plain'

export function modeFor(path: string): SourceMode {
  const name = path.split('/').at(-1)?.toLowerCase() ?? ''
  if (name.endsWith('.tex') || name.endsWith('.sty') || name.endsWith('.cls'))
    return 'latex'
  if (name.endsWith('.typ')) return 'typst'
  if (name.endsWith('.py')) return 'python'
  if (name.endsWith('.json')) return 'json'
  if (name.endsWith('.md')) return 'markdown'
  return 'plain'
}

export async function loadLanguage(path: string): Promise<Extension[]> {
  switch (modeFor(path)) {
    case 'latex': {
      const { stex } = await import('@codemirror/legacy-modes/mode/stex')
      return [StreamLanguage.define(stex)]
    }
    case 'typst': {
      const { typst } = await import('./typstMode')
      return [StreamLanguage.define(typst)]
    }
    case 'python':
      return [(await import('@codemirror/lang-python')).python()]
    case 'json':
      return [(await import('@codemirror/lang-json')).json()]
    case 'markdown':
      return [(await import('@codemirror/lang-markdown')).markdown()]
    default:
      return []
  }
}
