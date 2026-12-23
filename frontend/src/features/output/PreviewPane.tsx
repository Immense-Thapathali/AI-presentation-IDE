import { useState, type CSSProperties, type ReactNode } from 'react'
import type { SlideSummary } from '../../api/types'
import { Badge, Button, EmptyState } from '../../ui'
import {
  defaultArtifactUrl,
  withVersion,
  type ArtifactResolver,
} from './artifacts'
import { LazyPdfViewer } from './LazyPdfViewer'

export type VideoQuality = 'low' | 'high'

export interface PreviewPaneProps {
  slide: SlideSummary | null
  /** Output comes from the mock builder; labelled separately from stale. */
  mock: boolean
  resolveArtifact?: ArtifactResolver
  /** Changes whenever the slide is rebuilt, to bust caches. */
  buildVersion?: string | number
  page?: number
  onPageChange?: (page: number) => void
  caption?: string
  /** Built video qualities; defaults to ['low']. */
  availableQualities?: readonly VideoQuality[]
  diagnosticCount?: number
  busy?: boolean
  onShowDiagnostics?: (slideId: string) => void
  onBuild?: (slideId: string) => void
  onRenderVideo?: (slideId: string, quality: VideoQuality) => void
  onVerifyVideo?: (slideId: string, verified: boolean) => void
  onError?: (error: Error) => void
}

const bar: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'var(--space-2)',
  padding: 'var(--space-2) var(--space-3)',
  borderBottom: '1px solid var(--border-hairline)',
}
const banner = (tone: 'warn' | 'error'): CSSProperties => ({
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-2)',
  padding: 'var(--space-2) var(--space-3)',
  background: `var(--${tone}-tint)`,
  color: `var(--${tone})`,
  borderBottom: '1px solid var(--border-hairline)',
})

function Banner({
  tone,
  children,
}: {
  tone: 'warn' | 'error'
  children: ReactNode
}) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} style={banner(tone)}>
      {children}
    </div>
  )
}

export function PreviewPane({
  slide,
  mock,
  resolveArtifact = defaultArtifactUrl,
  buildVersion,
  page,
  onPageChange,
  caption,
  availableQualities = ['low'],
  diagnosticCount = 0,
  busy = false,
  onShowDiagnostics,
  onBuild,
  onRenderVideo,
  onVerifyVideo,
  onError,
}: PreviewPaneProps) {
  const [failure, setFailure] = useState<{ key: string; error: Error } | null>(
    null,
  )
  const key = `${slide?.id}|${buildVersion}|${slide?.status}`
  const loadError = failure?.key === key ? failure.error : null

  if (!slide) {
    return (
      <EmptyState
        title="No slide selected"
        detail="Select a slide to see its built output."
      />
    )
  }
  const hasOutput =
    slide.type === 'text'
      ? Boolean(slide.pageCount) || slide.status === 'ready'
      : availableQualities.length > 0 && slide.status !== 'never-built'
  const fail = (e: Error) => {
    setFailure({ key, error: e })
    onError?.(e)
  }

  const header = (
    <div style={bar}>
      <strong style={{ flex: 1, minWidth: 0 }}>{slide.title}</strong>
      {mock ? <Badge tone="muted">Mock output</Badge> : null}
      {slide.status === 'stale' ? <Badge tone="stale">Stale</Badge> : null}
      {slide.status === 'building' ? (
        <Badge tone="building">Building</Badge>
      ) : null}
      {slide.status === 'failed' ? <Badge tone="failed">Failed</Badge> : null}
      {diagnosticCount > 0 ? (
        <Button
          size="small"
          onClick={() => onShowDiagnostics?.(slide.id)}
          disabled={!onShowDiagnostics}
        >
          {diagnosticCount} problem{diagnosticCount === 1 ? '' : 's'}
        </Button>
      ) : null}
    </div>
  )

  if (!hasOutput) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {header}
        <EmptyState
          title="Not built yet"
          detail="Build this slide to see its output."
          action={
            onBuild ? (
              <Button
                tone="primary"
                disabled={busy}
                onClick={() => onBuild(slide.id)}
              >
                Build slide
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  const quality: VideoQuality = availableQualities.includes('high')
    ? 'high'
    : 'low'
  let urls: { pdf?: string; video?: string; poster?: string } = {}
  let resolveError: Error | null = null
  try {
    const url = (f: string) =>
      withVersion(resolveArtifact(slide.id, f), buildVersion)
    if (slide.type === 'text') {
      urls = { pdf: url('slide.pdf') }
    } else if (availableQualities.includes(quality)) {
      urls = { video: url(`scene.${quality}.mp4`), poster: url('poster.png') }
    } else {
      throw new Error('No built video quality is available')
    }
  } catch (e) {
    resolveError = e instanceof Error ? e : new Error(String(e))
  }

  let body: ReactNode
  if (resolveError) {
    body = <Banner tone="error">{resolveError.message}</Banner>
  } else if (urls.pdf) {
    body = (
      <LazyPdfViewer
        src={urls.pdf}
        page={page}
        onPageChange={onPageChange}
        onError={fail}
        ariaLabel={`${slide.title}, page`}
      />
    )
  } else {
    body = (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-3)',
          padding: 'var(--space-3)',
          overflow: 'auto',
          height: '100%',
        }}
      >
        <video
          key={`${slide.id}:${quality}:${buildVersion ?? ''}`}
          controls
          preload="metadata"
          poster={urls.poster}
          src={urls.video}
          style={{ width: '100%', background: '#000', borderRadius: 4 }}
          onError={() =>
            fail(new Error(`Could not load the ${quality} quality video`))
          }
        />
        {caption ? <p style={{ margin: 0 }}>{caption}</p> : null}
        <div
          style={{
            display: 'flex',
            gap: 'var(--space-2)',
            alignItems: 'center',
          }}
        >
          <Badge tone={quality === 'high' ? 'complete' : 'muted'}>
            {quality === 'high' ? 'High quality' : 'Low quality'}
          </Badge>
          {slide.verified ? <Badge tone="verified">Verified</Badge> : null}
          <span style={{ flex: 1 }} />
          <Button
            size="small"
            disabled={busy || !onVerifyVideo || slide.status !== 'ready'}
            onClick={() => onVerifyVideo?.(slide.id, !slide.verified)}
          >
            {slide.verified ? 'Unverify' : 'Mark verified'}
          </Button>
          <Button
            size="small"
            tone="primary"
            disabled={
              busy ||
              !onRenderVideo ||
              quality === 'high' ||
              !slide.verified ||
              slide.status !== 'ready'
            }
            title={
              slide.verified
                ? undefined
                : 'Mark verified before rendering final quality'
            }
            onClick={() => onRenderVideo?.(slide.id, 'high')}
          >
            Render final quality
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        background: 'var(--bg-panel)',
      }}
    >
      {header}
      {slide.status === 'stale' ? (
        <Banner tone="warn">
          Source changed since the last build. Showing the previous output.
          {onBuild ? (
            <Button
              size="small"
              disabled={busy}
              onClick={() => onBuild(slide.id)}
            >
              Rebuild
            </Button>
          ) : null}
        </Banner>
      ) : null}
      {slide.status === 'failed' ? (
        <Banner tone="error">
          The last build failed. Showing the last successful output, if any.
        </Banner>
      ) : null}
      {loadError ? <Banner tone="error">{loadError.message}</Banner> : null}
      <div style={{ flex: 1, minHeight: 0 }}>{body}</div>
    </div>
  )
}
