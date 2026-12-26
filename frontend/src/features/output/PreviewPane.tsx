import { useState, type CSSProperties, type ReactNode } from 'react'
import type { SlideSummary, VideoQuality } from '../../api'
import { Badge, Button, EmptyState } from '../../ui'
import {
  defaultArtifactUrl,
  withVersion,
  type ArtifactResolver,
  type BuildCheck,
} from './artifacts'
import { LazyPdfViewer } from './LazyPdfViewer'

export interface PreviewPaneProps {
  slide: SlideSummary | null
  output: BuildCheck
  checkingOutput?: boolean
  resolveArtifact?: ArtifactResolver
  page?: number
  onPageChange?: (page: number) => void
  caption?: string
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
  output,
  checkingOutput = false,
  resolveArtifact = defaultArtifactUrl,
  page,
  onPageChange,
  caption,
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
  const savedOutput = output === 'unavailable' ? null : output
  const key = `${slide?.id}|${savedOutput?.version}|${slide?.status}`
  const loadError = failure?.key === key ? failure.error : null

  if (!slide) {
    return (
      <EmptyState
        title="No slide selected"
        detail="Select a slide to see its built output."
      />
    )
  }
  const fail = (e: Error) => {
    setFailure({ key, error: e })
    onError?.(e)
  }

  const header = (
    <div style={bar}>
      <strong style={{ flex: 1, minWidth: 0 }}>{slide.title}</strong>
      {savedOutput?.mock ? <Badge tone="warning">Mock output</Badge> : null}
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

  if (!savedOutput) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {header}
        {checkingOutput ? (
          <div role="status" style={bar}>
            Checking saved build output…
          </div>
        ) : output === 'unavailable' ? (
          <Banner tone="error">Could not check saved build output.</Banner>
        ) : (
          <EmptyState
            title={
              slide.status === 'never-built'
                ? 'Not built yet'
                : slide.status === 'building'
                  ? 'Build in progress'
                  : 'No saved build output'
            }
            detail={
              slide.status === 'building'
                ? 'Output appears after a successful build.'
                : 'Build this slide to see its output.'
            }
            action={
              onBuild && slide.status !== 'building' ? (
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
        )}
      </div>
    )
  }

  let mediaUrl: string | undefined
  let poster: string | undefined
  let resolveError: Error | null = null
  try {
    const url = (f: string) =>
      withVersion(resolveArtifact(slide.id, f), savedOutput.version)
    mediaUrl = url(savedOutput.file)
    if (savedOutput.type === 'video') poster = url('poster.png')
  } catch (e) {
    resolveError = e instanceof Error ? e : new Error(String(e))
  }

  let body: ReactNode
  if (resolveError || mediaUrl === undefined) {
    body = (
      <Banner tone="error">
        {resolveError?.message ?? 'Build output URL is unavailable.'}
      </Banner>
    )
  } else if (savedOutput.type === 'text') {
    body = (
      <LazyPdfViewer
        src={mediaUrl}
        page={page}
        onPageChange={onPageChange}
        onError={fail}
        ariaLabel={`${slide.title}, page`}
      />
    )
  } else {
    const { quality, version } = savedOutput
    body = (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-3)',
          padding: 'var(--space-3)',
          overflow: 'auto',
          height: '100%',
          minHeight: 0,
          minWidth: 0,
          boxSizing: 'border-box',
        }}
      >
        <div
          data-testid="preview-video-viewport"
          style={{
            display: 'flex',
            flex: '1 1 0%',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 120,
            minWidth: 0,
            overflow: 'hidden',
          }}
        >
          <video
            key={`${slide.id}:${version}`}
            controls
            preload="metadata"
            poster={poster}
            src={mediaUrl}
            style={{
              width: '100%',
              height: '100%',
              maxWidth: '100%',
              maxHeight: '100%',
              minWidth: 0,
              minHeight: 0,
              objectFit: 'contain',
              background: '#000',
              borderRadius: 4,
            }}
            onError={() =>
              fail(new Error(`Could not load the ${quality} quality video`))
            }
          />
        </div>
        {caption ? (
          <p style={{ flex: '0 0 auto', margin: 0, overflowWrap: 'anywhere' }}>
            {caption}
          </p>
        ) : null}
        <div
          style={{
            display: 'flex',
            flex: '0 0 auto',
            flexWrap: 'wrap',
            gap: 'var(--space-2)',
            alignItems: 'center',
            minWidth: 0,
          }}
        >
          <Badge tone={quality === 'high' ? 'complete' : 'muted'}>
            {quality === 'high' ? 'High quality' : 'Low quality'}
          </Badge>
          {slide.status === 'ready' && slide.verified ? (
            <Badge tone="verified">Verified</Badge>
          ) : null}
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
