import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { useWorkspaceStore } from '../../store/workspace'
import { Button } from '../../ui'
import {
  buildInteractiveSrcDoc,
  interactiveRenderer,
  interactiveParameterValues,
  parseInteractiveCamera,
  type InteractiveCamera,
  type InteractiveRenderer,
  type InteractiveValues,
} from './interactiveRuntime'

type PreparedSlide = {
  source: string
  renderer: InteractiveRenderer
  parameters: InteractiveValues
}

type PreparedDocument = {
  prepared: PreparedSlide
  source: string
}

function messageText(value: unknown) {
  return typeof value === 'string'
    ? value.slice(0, 4000)
    : 'Interactive slide failed.'
}

const showKeys = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'Escape',
  'Enter',
  'Backspace',
  ' ',
  ...'0123456789.,<>-',
  ...'bcefgklmnpstw',
  ...'BCEFGKLMNPSTW',
])

/** Replays a shortcut key pressed inside the sandboxed frame on this window. */
export function forwardKey(data: Record<string, unknown>) {
  const { event, key } = data
  if (
    (event !== 'keydown' && event !== 'keyup') ||
    typeof key !== 'string' ||
    !showKeys.has(key)
  )
    return
  window.dispatchEvent(
    new KeyboardEvent(event, {
      key,
      repeat: data.repeat === true,
      altKey: data.altKey === true,
      ctrlKey: data.ctrlKey === true,
      metaKey: data.metaKey === true,
      shiftKey: data.shiftKey === true,
      cancelable: true,
    }),
  )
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
  camera,
  onCameraChange,
  onReset,
}: {
  id: string
  title: string
  fallback: string
  parameters?: InteractiveValues
  camera?: InteractiveCamera
  onCameraChange?: (camera: InteractiveCamera) => void
  onReset: () => void
}) {
  const [prepared, setPrepared] = useState<PreparedSlide | null>(null)
  const [srcDoc, setSrcDoc] = useState<PreparedDocument | null>(null)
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
            renderer: interactiveRenderer(metadata.content),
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
    if (!prepared) return
    let current = true
    void buildInteractiveSrcDoc(prepared.source, prepared.renderer).then(
      (source) => {
        if (current) setSrcDoc({ prepared, source })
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
  }, [id, prepared, reportDiagnostic])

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
      const data = event.data as {
        type?: unknown
        message?: unknown
        camera?: unknown
      }
      if (data.type === 'interactive-ready') {
        setReady(true)
        setError('')
        clearDiagnostic(id)
      } else if (data.type === 'interactive-error') {
        const message = messageText(data.message)
        setReady(false)
        setError(message)
        reportDiagnostic(id, message)
      } else if (data.type === 'interactive-key') {
        forwardKey(data as Record<string, unknown>)
      } else if (data.type === 'interactive-camera') {
        const nextCamera = parseInteractiveCamera(data.camera)
        if (nextCamera) onCameraChange?.(nextCamera)
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [clearDiagnostic, id, onCameraChange, reportDiagnostic])

  const initialize = () => {
    if (!prepared) return
    iframe.current?.contentWindow?.postMessage(
      {
        type: 'interactive-init',
        // The show passes {} until it has read the slide settings.
        parameters: { ...prepared.parameters, ...parameters },
      },
      '*',
    )
  }

  useEffect(() => {
    if (!ready || !prepared || !parameters) return
    iframe.current?.contentWindow?.postMessage(
      {
        type: 'interactive-parameters',
        parameters: { ...prepared.parameters, ...parameters },
      },
      '*',
    )
  }, [parameters, prepared, ready])

  useEffect(() => {
    if (!ready || !camera) return
    iframe.current?.contentWindow?.postMessage(
      { type: 'interactive-camera', camera },
      '*',
    )
  }, [camera, ready])

  useEffect(
    () => () =>
      iframe.current?.contentWindow?.postMessage(
        { type: 'interactive-dispose' },
        '*',
      ),
    [],
  )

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
        {prepared && srcDoc?.prepared === prepared && (
          <iframe
            ref={iframe}
            title={`${title} interactive canvas`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={srcDoc.source}
            className="presenter-interactive-frame"
            data-ready={ready ? 'true' : 'false'}
            onLoad={initialize}
          />
        )}
        {prepared?.renderer === 'webgl' && (
          <div className="presenter-interactive-actions">
            <Button
              size="small"
              onClick={() =>
                iframe.current?.contentWindow?.postMessage(
                  { type: 'interactive-reset-view' },
                  '*',
                )
              }
              disabled={!ready}
            >
              Reset view
            </Button>
          </div>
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
  camera,
  onCameraChange,
}: {
  id: string
  title: string
  fallback: string
  active: boolean
  parameters?: InteractiveValues
  camera?: InteractiveCamera
  onCameraChange?: (camera: InteractiveCamera) => void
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
      camera={camera}
      onCameraChange={onCameraChange}
      onReset={() => setAttempt((value) => value + 1)}
    />
  )
}
