import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import {
  api,
  ApiClientError,
  type AiContext,
  type AiProposal,
  type AiStatus,
  type SlideSummary,
} from '../../api'
import { useWorkspaceStore } from '../../store/workspace'
import { Button, IconButton } from '../../ui'
import { deckEngine, ENGINES } from '../engines'
import {
  isDirty,
  primaryFile,
  useSourceStore,
} from '../source/useSourceWorkspace'
import { diffLines } from './diff'
import { useAiStore } from './store'
import './ai.css'

const message = (caught: unknown) =>
  caught instanceof ApiClientError ? caught.message : 'Unexpected error.'

const consentKey = (provider: string) => `paperos.aiConsent.${provider}`

function Diff({ proposal }: { proposal: AiProposal }) {
  const marks = { add: '+', remove: '-', same: ' ' }
  const names = { add: 'Added: ', remove: 'Removed: ', same: '' }
  return (
    <pre
      className="ai-diff"
      aria-label={`Proposed changes to ${proposal.path}`}
      tabIndex={0}
    >
      {diffLines(proposal.original, proposal.proposed).map((row, index) =>
        row.kind === 'skip' ? (
          <span key={index} data-kind="skip">
            … {row.count} unchanged {row.count === 1 ? 'line' : 'lines'}
          </span>
        ) : (
          <span key={index} data-kind={row.kind}>
            <span aria-hidden="true">{marks[row.kind]} </span>
            <span className="sr-only">{names[row.kind]}</span>
            {row.text}
          </span>
        ),
      )}
    </pre>
  )
}

function Assistant({ slide }: { slide: SlideSummary }) {
  const project = useWorkspaceStore((s) => s.project)
  const problems = useWorkspaceStore((s) => s.diagnostics[slide.id])
  const draft = useAiStore((s) => s.draft)
  const setDraft = useAiStore((s) => s.setDraft)
  const applied = useAiStore((s) => s.applied[slide.id])
  const path = primaryFile(slide)
  const templatePath = ENGINES[deckEngine(project?.manifest)].templatePath
  const saved = useSourceStore((s) =>
    JSON.stringify([s.buffers[path]?.saved, s.buffers[templatePath]?.saved]),
  )
  // Sources with edits the backend has not seen. AI actions wait for them.
  const findUnsaved = useCallback(
    (s: ReturnType<typeof useSourceStore.getState>) =>
      [path, templatePath].find(
        (file) =>
          isDirty(s.buffers[file]) ||
          s.buffers[file]?.saving ||
          s.externalChanges[file],
      ),
    [path, templatePath],
  )
  const unsaved = useSourceStore(findUnsaved)

  const [status, setStatus] = useState<AiStatus | null>(null)
  const [context, setContext] = useState<AiContext | null>(null)
  const [reload, setReload] = useState(0)
  const [agreed, setAgreed] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'streaming' | 'applying'>('idle')
  const [output, setOutput] = useState('')
  const [proposal, setProposal] = useState<AiProposal | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loadError, setLoadError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const pending = useRef<string | null>(null)

  const discard = useCallback(() => {
    const id = pending.current
    pending.current = null
    // A proposal the backend already forgot needs no further action.
    if (id) void api.aiReject(id).catch(() => {})
  }, [])

  useEffect(
    () => () => {
      controller.current?.abort()
      discard()
    },
    [discard],
  )

  useEffect(() => {
    let current = true
    api.aiStatus().then(
      (next) => current && setStatus(next),
      (caught) => current && setLoadError(message(caught)),
    )
    return () => {
      current = false
    }
  }, [])

  useEffect(() => {
    let current = true
    api.aiContext(slide.id).then(
      (next) => {
        if (!current) return
        setContext(next)
        setLoadError('')
      },
      (caught) => {
        if (!current) return
        setContext(null)
        setLoadError(message(caught))
      },
    )
    return () => {
      current = false
    }
  }, [slide.id, saved, problems, project, reload])

  const consented =
    !!context &&
    (agreed || sessionStorage.getItem(consentKey(context.provider)) === 'true')

  function consent(value: boolean) {
    if (!context) return
    if (value) sessionStorage.setItem(consentKey(context.provider), 'true')
    else sessionStorage.removeItem(consentKey(context.provider))
    setAgreed(value)
  }

  const canSend =
    !!context && consented && !!draft.trim() && !unsaved && phase === 'idle'

  async function send() {
    if (!canSend || findUnsaved(useSourceStore.getState())) return
    discard()
    const abort = new AbortController()
    controller.current = abort
    setProposal(null)
    setOutput('')
    setError('')
    setNotice('')
    setPhase('streaming')
    try {
      const result = await api.aiPropose(
        {
          slideId: slide.id,
          prompt: draft.trim(),
          contextHash: context.contextHash,
          consent: true,
        },
        {
          signal: abort.signal,
          onDelta: (text) => setOutput((current) => current + text),
        },
      )
      pending.current = result.proposalId
      if (abort.signal.aborted) discard()
      else setProposal(result)
    } catch (caught) {
      if (caught instanceof ApiClientError && caught.code === 'AI_CANCELLED') {
        setNotice('Cancelled. Nothing was changed.')
      } else {
        if (
          caught instanceof ApiClientError &&
          caught.code === 'AI_CONTEXT_CHANGED'
        )
          setReload((count) => count + 1)
        setError(message(caught))
      }
    } finally {
      setPhase('idle')
    }
  }

  /** Runs an accept or undo, then brings the clean editor buffer up to date. */
  async function change(action: () => Promise<string>, done: string) {
    setError('')
    setNotice('')
    if (findUnsaved(useSourceStore.getState())) {
      setError('Save your changes first. Nothing was written.')
      return
    }
    setPhase('applying')
    try {
      const changedPath = await action()
      // If the user typed meanwhile, the editor reports a conflict instead.
      await useSourceStore.getState().checkExternalChanges([changedPath])
      setNotice(done)
    } catch (caught) {
      setError(message(caught))
    } finally {
      setPhase('idle')
    }
  }

  function accept(accepted: AiProposal) {
    void change(async () => {
      pending.current = null
      try {
        const result = await api.aiAccept(accepted.proposalId)
        useAiStore.setState((s) => ({
          applied: {
            ...s.applied,
            [slide.id]: {
              path: result.path,
              checkpointId: result.checkpointId,
            },
          },
        }))
        return result.path
      } finally {
        // The backend consumes a proposal whether or not it could be applied.
        setProposal(null)
      }
    }, 'Applied. Build the slide to preview the change.')
  }

  function undo(checkpointId: string) {
    void change(async () => {
      try {
        const result = await api.aiUndo(checkpointId)
        forgetApplied()
        return result.path
      } catch (caught) {
        if (
          caught instanceof ApiClientError &&
          caught.code === 'CHECKPOINT_NOT_FOUND'
        )
          forgetApplied()
        throw caught
      }
    }, 'Undone. The previous source was restored.')
  }

  function forgetApplied() {
    useAiStore.setState((s) => {
      const next = { ...s.applied }
      delete next[slide.id]
      return { applied: next }
    })
  }

  if (status && !status.configured) {
    return (
      <div className="ai-body">
        <p>
          <strong>No AI provider is configured.</strong>
        </p>
        <p>
          Set <code>OPENAI_API_KEY</code> in the environment of the Kernova
          Slides backend and restart it. <code>SLIDEFORGE_OPENAI_MODEL</code>{' '}
          optionally chooses the model. The key stays on the backend and is
          never stored in your project.
        </p>
      </div>
    )
  }

  const recipient =
    context?.provider === 'fake'
      ? 'the built-in mock (nothing leaves this computer)'
      : `OpenAI (${context?.model})`

  return (
    <div className="ai-body">
      <p className="ai-target">
        Edits only <code>{path}</code>. Nothing is written until you accept.
      </p>
      {loadError && (
        <p role="alert" className="ai-error">
          {loadError}
        </p>
      )}
      {context && (
        <>
          <details className="ai-disclosure" open={!consented || undefined}>
            <summary>What is sent to {recipient}</summary>
            <p>
              Your request, plus exactly the following instructions, slide
              source, deck template and diagnostics:
            </p>
            <pre tabIndex={0} aria-label="Content sent to the AI provider">
              {context.instructions}
              {'\n\n'}
              {context.content}
            </pre>
          </details>
          <label className="ai-consent">
            <input
              type="checkbox"
              checked={consented}
              onChange={(event) => consent(event.target.checked)}
            />
            I agree to send this content to {recipient}
          </label>
        </>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void send()
        }}
      >
        <label htmlFor="ai-prompt">Request</label>
        <textarea
          id="ai-prompt"
          rows={4}
          maxLength={4000}
          value={draft}
          placeholder="For example: turn this into three concise bullet points"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault()
              void send()
            }
          }}
        />
        {unsaved && (
          <div className="ai-warning" role="status">
            <span>Save {unsaved} before using the assistant.</span>
            <Button
              size="small"
              onClick={() => void useSourceStore.getState().save(unsaved)}
            >
              Save
            </Button>
          </div>
        )}
        <div className="ai-actions">
          {phase === 'streaming' ? (
            <Button onClick={() => controller.current?.abort()}>Cancel</Button>
          ) : null}
          <Button type="submit" tone="primary" disabled={!canSend}>
            {phase === 'streaming' ? 'Generating…' : 'Send'}
          </Button>
        </div>
      </form>
      {error && (
        <p role="alert" className="ai-error">
          {error}
        </p>
      )}
      <p role="status" className="ai-notice">
        {notice}
      </p>
      {phase === 'streaming' && output && (
        <pre className="ai-stream" aria-label="Model response">
          {output}
        </pre>
      )}
      {proposal && (
        <section aria-label="Proposed edit">
          <Diff proposal={proposal} />
          <div className="ai-actions">
            <Button
              disabled={phase !== 'idle'}
              onClick={() => {
                discard()
                setProposal(null)
                setError('')
                setNotice('Rejected. Nothing was changed.')
              }}
            >
              Reject
            </Button>
            <Button
              tone="primary"
              disabled={phase !== 'idle' || !!unsaved}
              onClick={() => accept(proposal)}
            >
              Accept
            </Button>
          </div>
        </section>
      )}
      {applied && !proposal && (
        <div className="ai-actions">
          <Button
            disabled={phase !== 'idle' || !!unsaved}
            onClick={() => undo(applied.checkpointId)}
          >
            Undo AI edit
          </Button>
        </div>
      )}
    </div>
  )
}

export function AiPanel({ slide }: { slide: SlideSummary | null }) {
  const projectEpoch = useWorkspaceStore((s) => s.projectEpoch)
  const close = useAiStore((s) => s.close)
  return (
    <aside className="ai-panel" aria-label="AI assistant">
      <header>
        <h2>AI assistant</h2>
        <IconButton label="Close AI assistant" onClick={close}>
          <X size={15} aria-hidden="true" />
        </IconButton>
      </header>
      {slide?.type === 'text' ? (
        <Assistant key={`${projectEpoch}:${slide.id}`} slide={slide} />
      ) : (
        <p className="ai-body">Select a text slide to edit it with AI.</p>
      )}
    </aside>
  )
}
