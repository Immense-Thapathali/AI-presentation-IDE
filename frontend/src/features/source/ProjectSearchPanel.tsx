import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, type FileSearchMatch, type FileSearchResult } from '../../api'
import { Button } from '../../ui'
import { Dialog, DialogHeader } from '../commands/Dialog'
import { SEARCH_MAX_QUERY } from '../../../../backend/src/core/project-search-text'

type SearchState =
  | { type: 'idle' }
  | { type: 'loading' }
  | { type: 'error'; message: string }
  | { type: 'results'; result: FileSearchResult }

export function ProjectSearchPanel({
  onClose,
  onOpen,
}: {
  onClose: () => void
  onOpen: (match: FileSearchMatch) => void
}) {
  const [query, setQuery] = useState('')
  const [state, setState] = useState<SearchState>({ type: 'idle' })
  const request = useRef<AbortController | null>(null)
  const firstResult = useRef<HTMLButtonElement>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function search(event: FormEvent) {
    event.preventDefault()
    if (!query.length) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setState({ type: 'loading' })
    try {
      const result = await api.searchFiles({ query }, controller.signal)
      if (!controller.signal.aborted) setState({ type: 'results', result })
    } catch (error) {
      if (!controller.signal.aborted) {
        setState({
          type: 'error',
          message:
            error instanceof Error ? error.message : 'Project search failed.',
        })
      }
    }
  }

  return (
    <Dialog title="Search project" initialFocus="input" onClose={onClose}>
      <DialogHeader title="Search project" onClose={onClose} />
      <form className="cmd-search-row" onSubmit={(event) => void search(event)}>
        <input
          className="cmd-search"
          aria-label="Search saved project text"
          placeholder="Find text in saved files…"
          type="search"
          maxLength={SEARCH_MAX_QUERY}
          value={query}
          onChange={(event) => {
            request.current?.abort()
            setQuery(event.target.value)
            setState({ type: 'idle' })
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && firstResult.current) {
              event.preventDefault()
              firstResult.current.focus()
            }
          }}
        />
        <Button
          type="submit"
          disabled={!query.length || state.type === 'loading'}
        >
          Search
        </Button>
      </form>
      <div className="cmd-body">
        {state.type === 'loading' && <p role="status">Searching…</p>}
        {state.type === 'error' && <p role="alert">{state.message}</p>}
        {state.type === 'results' && (
          <>
            <p role="status">
              {state.result.matches.length
                ? `${state.result.matches.length} ${state.result.matches.length === 1 ? 'match' : 'matches'}.`
                : 'No matches found.'}
              {state.result.truncated &&
                ' Search limit reached; results may be incomplete.'}
            </p>
            <ul className="cmd-list project-search-list">
              {state.result.matches.map((match, index) => (
                <li key={`${match.path}:${match.line}:${match.column}`}>
                  <button
                    type="button"
                    className="cmd-option project-search-result"
                    ref={index === 0 ? firstResult : undefined}
                    onClick={() => {
                      onClose()
                      onOpen(match)
                    }}
                  >
                    <span className="cmd-title">
                      {match.path}:{match.line}:{match.column}
                    </span>
                    <code>{match.text}</code>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  )
}
