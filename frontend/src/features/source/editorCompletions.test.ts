import { CompletionContext } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { expect, it } from 'vitest'
import type { FileNode } from '../../api'
import { assetCompletion, commandCompletion } from './editorCompletions'

const context = (doc: string, explicit = false) =>
  new CompletionContext(EditorState.create({ doc }), doc.length, explicit)

it('completes the command token for the current engine, not ordinary text', async () => {
  const beamer = commandCompletion('beamer')
  const typst = commandCompletion('typst')
  const latex = await beamer(context('text \\fra'))
  expect(latex?.from).toBe(5)
  expect(latex?.options).toContainEqual({ label: '\\frac', type: 'keyword' })
  const typ = await typst(context('text #uncover-'))
  expect(typ?.from).toBe(5)
  expect(typ?.options).toContainEqual({
    label: '#uncover-line',
    type: 'keyword',
  })
  expect(typ?.options.some((option) => option.label.startsWith('\\'))).toBe(
    false,
  )
  expect(beamer(context('#figure'))).toBeNull()
  expect(typst(context('prose'))).toBeNull()
  expect(typst(context('', true))).not.toBeNull()
})

it('uses the latest project tree with engine-specific paths and only matches assets', async () => {
  const plot: FileNode = {
    name: 'plot one.png',
    path: 'assets/plots/plot one.png',
    type: 'file',
  }
  let tree: FileNode | null = null
  const beamer = assetCompletion('beamer', () => tree)
  const typst = assetCompletion('typst', () => tree)
  const latex = '\\includegraphics[width=1cm]{assets/plots/plot '
  expect(beamer(context(latex))).toBeNull()
  tree = {
    name: 'project',
    path: '',
    type: 'directory',
    children: [
      { name: 'outside.png', path: 'outside.png', type: 'file' },
      {
        name: 'assets',
        path: 'assets',
        type: 'directory',
        children: [
          {
            name: 'plots',
            path: 'assets/plots',
            type: 'directory',
            children: [plot],
          },
        ],
      },
    ],
  }
  expect(await beamer(context(latex))).toMatchObject({
    from: latex.indexOf('assets/'),
    options: [{ label: 'assets/plots/plot one.png' }],
  })
  expect(await typst(context('#image("assets/plo'))).toMatchObject({
    from: '#image("'.length,
    options: [{ label: '/assets/plots/plot one.png' }],
  })
  expect(await typst(context('#image("', true))).toMatchObject({
    options: [{ label: '/assets/plots/plot one.png' }],
  })
  expect(typst(context('#image("/assets/missing'))).toBeNull()
})
