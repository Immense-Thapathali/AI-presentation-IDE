import { completionKeymap, startCompletion } from '@codemirror/autocomplete'
import { openSearchPanel, searchKeymap } from '@codemirror/search'
import { editorHelpKeys } from '../commands/shortcuts'

export const editorSearchKeymap = [
  {
    key: editorHelpKeys.find,
    run: openSearchPanel,
    scope: 'editor search-panel',
  },
  ...searchKeymap.filter((binding) => binding.run !== openSearchPanel),
]

export const editorCompletionKeymap = [
  { key: editorHelpKeys.complete, run: startCompletion },
  { mac: editorHelpKeys.completeMac, run: startCompletion },
  ...completionKeymap.filter((binding) => binding.run !== startCompletion),
]
