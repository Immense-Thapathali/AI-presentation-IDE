import { useEffect, useRef, useState } from 'react'
import { Badge, Button } from '../../ui'
import { ElapsedTimer } from './ElapsedTimer'
import { navigationDirection, type ViewState } from './model'
import { openChannel, type SessionMessage } from './session'
import { SlideFrame } from './SlideFrame'
import { InteractiveParameterControls } from './InteractiveParameterControls'
import './presenter.css'

type Connection =
  'waiting' | 'disconnected' | 'ended' | 'unsupported' | 'connected'

export function PresenterViewRoute() {
  const id = new URLSearchParams(window.location.search).get('session')
  return (
    <PresenterMonitor
      key={id}
      id={id && /^[a-f0-9]{32}$/.test(id) ? id : null}
    />
  )
}

function PresenterMonitor({ id }: { id: string | null }) {
  const [connection, setConnection] = useState<Connection>('waiting')
  const [view, setView] = useState<ViewState | null>(null)
  const channelRef = useRef<BroadcastChannel | null>(null)
  useEffect(() => {
    if (!id) return
    const channel = openChannel(id)
    if (!channel) {
      const unavailable = window.setTimeout(
        () => setConnection('unsupported'),
        0,
      )
      return () => window.clearTimeout(unavailable)
    }
    channelRef.current = channel
    const timeout = window.setTimeout(() => setConnection('disconnected'), 4000)
    const receive = (event: MessageEvent<SessionMessage>) => {
      if (event.data?.type === 'state') {
        window.clearTimeout(timeout)
        setView(event.data.state)
        setConnection('connected')
      } else if (event.data?.type === 'ended') {
        window.clearTimeout(timeout)
        setView(null)
        setConnection('ended')
      }
    }
    channel.addEventListener('message', receive)
    channel.postMessage({ type: 'request' } satisfies SessionMessage)
    const onPageShow = () =>
      channel.postMessage({ type: 'request' } satisfies SessionMessage)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('pageshow', onPageShow)
      channelRef.current = null
      channel.close()
    }
  }, [id])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return
      const direction = navigationDirection(event.key)
      const target = event.target
      if (
        !direction ||
        (target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.closest('input, textarea, select') ||
            ([' ', 'Enter'].includes(event.key) &&
              target.closest('button, a'))))
      )
        return
      event.preventDefault()
      channelRef.current?.postMessage({
        type: 'move',
        direction,
        repeat: event.repeat,
      } satisfies SessionMessage)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  if (!view) {
    const message = !id
      ? 'Open this view from a running presentation.'
      : connection === 'unsupported'
        ? 'This browser does not support presenter view synchronization.'
        : connection === 'ended'
          ? 'The presentation has ended.'
          : connection === 'disconnected'
            ? 'No presentation responded. Reopen this view from the audience window.'
            : 'Waiting for the audience window…'
    return (
      <main className="presenter-shell presenter-standby" data-theme="graphite">
        <span className="presenter-section-label">Presentation monitor</span>
        <h1>Presenter view</h1>
        <p className="presenter-muted" role="status">
          {message}
        </p>
        <Button onClick={() => window.close()}>Close window</Button>
      </main>
    )
  }

  const { current, next } = view
  return (
    <main className="presenter-shell presenter-monitor" data-theme="graphite">
      <header className="presenter-bar">
        <div className="presenter-identity">
          <span className="presenter-section-label">Presenter view</span>
          <h1>{view.title}</h1>
          {current.slide.mock && <Badge tone="warning">Mock output</Badge>}
          {view.blank && (
            <Badge tone="warning">
              {view.blank === 'black'
                ? 'Audience blackout'
                : 'Audience white screen'}
            </Badge>
          )}
        </div>
        <div className="presenter-controls">
          <span className="presenter-readout" aria-live="polite">
            Slide {current.cursor.index + 1} / {view.count}
          </span>
          <ElapsedTimer startedAt={view.startedAt} />
          <Button size="small" tone="ghost" onClick={() => window.close()}>
            Close window
          </Button>
        </div>
      </header>
      <div className="presenter-progress" aria-hidden="true">
        <span
          style={{
            width: `${((current.cursor.index + 1) / view.count) * 100}%`,
          }}
        />
      </div>
      <div className="presenter-monitor-grid">
        <section
          className="presenter-monitor-panel presenter-monitor-current"
          aria-label="Current slide"
        >
          <header>
            <span className="presenter-section-label">Current slide</span>
            {current.pages > 1 && (
              <span className="presenter-readout">
                Page {current.cursor.page} / {current.pages}
              </span>
            )}
          </header>
          <div className="presenter-monitor-frame">
            <div className="presenter-monitor-slide">
              <SlideFrame
                key={current.slide.id}
                frame={current}
                preview
                interactiveActive
                onInteractiveCameraChange={(slideId, camera) =>
                  channelRef.current?.postMessage({
                    type: 'interactive-camera',
                    slideId,
                    camera,
                  } satisfies SessionMessage)
                }
              />
            </div>
          </div>
          {current.slide.type === 'interactive' && (
            <InteractiveParameterControls
              declarations={current.interactiveParameters ?? {}}
              values={current.interactiveValues ?? {}}
              onChange={(name, value) =>
                channelRef.current?.postMessage({
                  type: 'interactive-parameters',
                  slideId: current.slide.id,
                  values: { [name]: value },
                } satisfies SessionMessage)
              }
            />
          )}
        </section>
        <section
          className="presenter-monitor-panel presenter-monitor-next"
          aria-label="Next slide"
        >
          <header>
            <span className="presenter-section-label">Next slide</span>
            {next && (
              <span className="presenter-muted">{next.slide.title}</span>
            )}
          </header>
          <div className="presenter-monitor-frame">
            <div className="presenter-monitor-slide">
              {next ? (
                <SlideFrame
                  key={next.slide.id}
                  frame={next}
                  preview
                  interactiveActive={false}
                />
              ) : (
                <p className="presenter-frame-empty">End of presentation</p>
              )}
            </div>
          </div>
        </section>
        <aside className="presenter-monitor-notes" aria-label="Speaker notes">
          <h2 className="presenter-section-label">Speaker notes</h2>
          <p>{view.notes || 'No notes for this slide.'}</p>
        </aside>
      </div>
    </main>
  )
}
