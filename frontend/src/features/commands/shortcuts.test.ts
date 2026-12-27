import { defaultKeymap, historyKeymap } from '@codemirror/commands'
import { startCompletion } from '@codemirror/autocomplete'
import { openSearchPanel } from '@codemirror/search'
import type { KeyBinding } from '@codemirror/view'
import { expect, it } from 'vitest'
import {
  editorCompletionKeymap,
  editorSearchKeymap,
} from '../source/editorHelpKeys'
import { buildShortcuts } from './commandModel'
import {
  editorHelpKeys,
  isProjectSearchShortcut,
  shortcutLabel,
} from './shortcuts'

function actualKeys(
  bindings: readonly KeyBinding[],
  platform: 'mac' | 'win' | 'linux',
) {
  const normalize = (key: string) =>
    key
      .replace('Mod-', platform === 'mac' ? 'Cmd-' : 'Ctrl-')
      .toLowerCase()
      .split('-')
      .sort()
      .join('-')
  return bindings.flatMap((binding) => {
    const key = binding[platform] ?? binding.key
    return key
      ? [normalize(key), ...(binding.shift ? [normalize(`Shift-${key}`)] : [])]
      : []
  })
}

it.each(['mac', 'win', 'linux'] as const)(
  'editor help does not shadow existing shortcuts on %s',
  (platform) => {
    const search = editorSearchKeymap.filter(
      (binding) => binding.run === openSearchPanel,
    )
    const completion = editorCompletionKeymap.filter(
      (binding) => binding.run === startCompletion,
    )
    const allHelp = [
      ...search,
      ...completion,
      { key: editorHelpKeys.projectSearch },
    ]
    const added = actualKeys(allHelp, platform)
    const existing = actualKeys(
      [
        ...defaultKeymap,
        ...historyKeymap,
        ...editorSearchKeymap.filter((binding) => !search.includes(binding)),
        ...editorCompletionKeymap.filter(
          (binding) => !completion.includes(binding),
        ),
        ...[
          'Mod-k',
          'Mod-Enter',
          'Mod-s',
          'Mod-Shift-s',
          'Alt-ArrowUp',
          'Alt-ArrowDown',
          '?',
        ].map((key) => ({ key })),
      ],
      platform,
    )
    expect(new Set(added).size).toBe(added.length)
    expect(added.filter((key) => existing.includes(key))).toEqual([])
  },
)

it('lists the editor help keys and distinguishes file find from project search', () => {
  const keys = buildShortcuts()
    .map((entry) => entry.keys)
    .join(' ')
  for (const key of [
    editorHelpKeys.find,
    editorHelpKeys.complete,
    editorHelpKeys.projectSearch,
  ]) {
    expect(keys).toContain(shortcutLabel(key))
  }
  expect(
    isProjectSearchShortcut(
      new KeyboardEvent('keydown', { ctrlKey: true, key: 'f' }),
    ),
  ).toBe(false)
  expect(
    isProjectSearchShortcut(
      new KeyboardEvent('keydown', { ctrlKey: true, shiftKey: true, key: 'F' }),
    ),
  ).toBe(true)
})
