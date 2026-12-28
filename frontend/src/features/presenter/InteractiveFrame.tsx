import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'
import { Button } from '../../ui'
import {
  buildInteractiveSrcDoc,
  interactiveParameterValues,
  type InteractiveValues,
} from './interactiveRuntime'

type PreparedSlide = {
  source: string
  parameters: InteractiveValues
}

function messageText(value: unknown) {
  return typeof value === 'string'
    ? value.slice(0, 4000)
    : 'Interactive slide failed.'
}

function StaticFallback({
  title,
  fallback,
}: {
  title: string
  fallback: string
}) {
  return (
    <figure className="presenter-video presenter-interactive">
      <strong>{title}</strong>
      <div className="presenter-interactive-stage">
        <img
          src={fallback}
          alt={`${title} static fallback`}
          className="presenter-interactive-poster"
        />
      </div>
    </figure>
  )
}

function ActiveInteractiveFrame({
  id,
  title,
  fallback,
  parameters,
  onReset,
}: {
  id: string
  title: string
  fallback: string
  parameters?: InteractiveValues
  onReset: () => void
}) {
  const [prepared, setPrepared] = useState<PreparedSlide | null>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const iframe = useRef<HTMLIFrameElement>(null)
  const reportDiagnostic = useWorkspaceStore(
    (state) => state.reportInteractiveDiagnostic,
  )
  const clearDiagnostic = useWorkspaceStore(
    (state) => state.clearInteractiveDiagnostic,
  )

  useEffect(() => {
    let current = true
    void Promise.all([
      api.readFile(`slides/${id}/slide.js`),
      api.readFile(`slides/${id}/slide.json`),
    ]).then(
      ([source, metadata]) => {
        if (!current) return
        try {
          setPrepared({
            source: source.content,
            parameters: interactiveParameterValues(metadata.content),
          })
        } catch (caught) {
          const message = messageText(
            caught instanceof Error ? caught.message : caught,
          )
          setError(message)
          reportDiagnostic(id, message)
        }
      },
      (caught: unknown) => {
        if (!current) return
        const message = messageText(
          caught instanceof Error ? caught.message : caught,
        )
        setError(message)
        reportDiagnostic(id, message)
      },
    )
    return () => {
      current = false
    }
  }, [id, reportDiagnostic])

  useEffect(() => {
    const receive = (event: MessageEvent<unknown>) => {
      if (
        event.source !== iframe.current?.contentWindow ||
        event.origin !== 'null' ||
        typeof event.data !== 'object' ||
        event.data === null
      ) {
        return
      }
      const data = event.data as { type?: unknown; message?: unknown }
      if (data.type === 'interactive-ready') {
        setReady(true)
        setError('')
        clearDiagnostic(id)
      } else if (data.type === 'interactive-error') {
        const message = messageText(data.message)
        setReady(false)
        setError(message)
        reportDiagnostic(id, message)
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [clearDiagnostic, id, reportDiagnostic])

  const initialize = () => {
    if (!prepared) return
    iframe.current?.contentWindow?.postMessage(
      {
        type: 'interactive-init',
        parameters: parameters ?? prepared.parameters,
      },
      '*',
    )
  }

  useEffect(() => {
    if (!ready || !parameters) return
    iframe.current?.contentWindow?.postMessage(
      { type: 'interactive-parameters', parameters },
      '*',
    )
  }, [parameters, ready])

  const retry = () => {
    clearDiagnostic(id)
    onReset()
  }

  return (
    <figure className="presenter-video presenter-interactive">
      <strong>{title}</strong>
      <div className="presenter-interactive-stage">
        <img
          src={fallback}
          alt={`${title} static fallback`}
          className="presenter-interactive-poster"
          hidden={ready}
        />
        {prepared && (
          <iframe
            ref={iframe}
            title={`${title} interactive canvas`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={buildInteractiveSrcDoc(prepared.source)}
            className="presenter-interactive-frame"
            data-ready={ready ? 'true' : 'false'}
            onLoad={initialize}
          />
        )}
        {error && (
          <div className="presenter-interactive-error" role="alert">
            <span>{error}</span>
            <Button size="small" onClick={retry}>
              Reset interactive slide
            </Button>
          </div>
        )}
      </div>
      {!error && !ready && (
        <figcaption role="status">Starting interactive slide…</figcaption>
      )}
    </figure>
  )
}

export function InteractiveFrame({
  id,
  title,
  fallback,
  active,
  parameters,
}: {
  id: string
  title: string
  fallback: string
  active: boolean
  parameters?: InteractiveValues
}) {
  const [attempt, setAttempt] = useState(0)
  if (!active) return <StaticFallback title={title} fallback={fallback} />
  return (
    <ActiveInteractiveFrame
      key={`${id}:${attempt}`}
      id={id}
      title={title}
      fallback={fallback}
      parameters={parameters}
      onReset={() => setAttempt((value) => value + 1)}
    />
  )
}
