import type { CompletionSource } from '@codemirror/autocomplete'
import type { DeckEngine, FileNode } from '../../api'

const commands = {
  beamer: [
    'begin',
    'end',
    'frame',
    'frametitle',
    'framesubtitle',
    'section',
    'subsection',
    'item',
    'includegraphics',
    'caption',
    'centering',
    'column',
    'textbf',
    'emph',
    'alert',
    'pause',
    'only',
    'uncover',
    'onslide',
    'visible',
    'setbeamercolor',
    'usetheme',
    'frac',
    'sqrt',
    'label',
    'ref',
  ].map((name) => `\\${name}`),
  typst: [
    'align',
    'block',
    'box',
    'cite',
    'codly',
    'emph',
    'equation',
    'figure',
    'grid',
    'heading',
    'image',
    'let',
    'link',
    'list',
    'math',
    'only',
    'pause',
    'raw',
    'ref',
    'set',
    'show',
    'slide',
    'strong',
    'table',
    'text',
    'uncover',
    'uncover-line',
  ].map((name) => `#${name}`),
}

export function commandCompletion(engine: DeckEngine): CompletionSource {
  const options = commands[engine].map((label) => ({ label, type: 'keyword' }))
  const prefix = engine === 'beamer' ? /\\[a-zA-Z]*$/ : /#[\w-]*$/
  return (context) => {
    const match = context.matchBefore(prefix)
    if (!match && (!context.explicit || context.matchBefore(/\S+$/)))
      return null
    return { from: match?.from ?? context.pos, options, validFor: prefix }
  }
}

export function assetCompletion(
  engine: DeckEngine,
  getTree: () => FileNode | null,
): CompletionSource {
  return ({ state, pos, explicit }) => {
    const line = state.sliceDoc(state.doc.lineAt(pos).from, pos)
    const imageArgument =
      engine === 'typst'
        ? /\bimage\(\s*"([^"]*)$/
        : /\\includegraphics(?:<[^>]*>)?(?:\[[^\]]*\])?\s*\{([^{}]*)$/
    const argument = imageArgument.exec(line)?.[1]
    const typed =
      argument ?? /(?:^|[\s"{])(\/?assets\/[^\s"}]*)$/i.exec(line)?.[1]
    if (typed === undefined || (!typed && !explicit)) return null
    const prefix = typed.replace(/^\//, '').toLowerCase()
    const assets = getTree()?.children?.find(
      (node) => node.type === 'directory' && node.path === 'assets',
    )
    if (!assets) return null
    const options = []
    const nodes = [...(assets.children ?? [])]
    while (nodes.length) {
      const node = nodes.pop()!
      if (node.type === 'directory') {
        nodes.push(...(node.children ?? []))
      } else if (
        node.path.startsWith('assets/') &&
        node.path.toLowerCase().startsWith(prefix)
      ) {
        options.push({
          label: engine === 'typst' ? `/${node.path}` : node.path,
          type: 'file',
        })
      }
    }
    return options.length
      ? { from: pos - typed.length, options, filter: false }
      : null
  }
}
