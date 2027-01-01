import { useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  CircleDashed,
  CircleX,
  FileText,
  Film,
  History,
  LoaderCircle,
  MousePointerClick,
} from 'lucide-react'
import type {
  DeckEngine,
  PagePoint,
  SlideId,
  SlideSummary,
  VideoQuality,
} from '../../api'
import { Badge, Button, EmptyState } from '../../ui'
import { SlideNumberOverlay } from '../numbering/SlideNumberOverlay'
import type { SlideNumberLabel } from '../numbering/slideNumberLabels'
import {
  defaultArtifactUrl,
  withVersion,
  type ArtifactResolver,
  type BuildCheck,
} from './artifacts'
import { LazyPdfViewer } from './LazyPdfViewer'
import './banner.css'
import './output.css'

export interface PreviewPaneProps {
  slide: SlideSummary | null
  /** The deck-wide number shown on this slide, when the deck shows numbers. */
  slideNumber?: SlideNumberLabel | undefined
  output: BuildCheck
  checkingOutput?: boolean
  resolveArtifact?: ArtifactResolver
  resolveImportedVideo?: (slideId: SlideId, kind: 'media' | 'poster') => string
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
  engine?: DeckEngine
  /** Still image of an interactive slide, which runs live in the show. */
  resolveFallback?: (slideId: SlideId) => string
  /** Jumps to the source under a PDF point; enables click-to-source. */
  onLocateSource?: (slideId: string, point: PagePoint) => void
  onNotice?: (message: string) => void
  /** Zoom of a built text slide, relative to its fitted size. */
  zoom?: number
  onZoomChange?: (zoom: number) => void
}

function sourceLinkBlocker(
  slide: SlideSummary,
  mock: boolean,
  engine: DeckEngine,
): string | null {
  if (mock)
    return 'Click-to-source is unavailable for mock builds. Use real builds to enable it.'
  if (engine === 'typst')
    return 'Click-to-source is unavailable for Typst decks: Typst reports no source positions.'
  if (slide.status !== 'ready')
    return 'Rebuild this slide to use click-to-source; the preview is out of date.'
  return null
}

function Banner({
  tone,
  children,
}: {
  tone: 'warn' | 'error'
  children: ReactNode
}) {
  const Icon = tone === 'error' ? AlertTriangle : History
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className="surface-banner"
      data-tone={tone}
    >
      <Icon size={15} aria-hidden="true" />
      {children}
    </div>
  )
}

function Placeholder({
  status,
  children,
}: {
  status?: SlideSummary['status']
  children: ReactNode
}) {
  const Icon =
    status === 'failed'
      ? CircleX
      : status === 'building'
        ? LoaderCircle
        : status
          ? CircleDashed
          : MousePointerClick
  return (
    <div className="output-stage">
      <div className="output-placeholder" data-status={status}>
        <Icon size={26} strokeWidth={1.4} aria-hidden="true" />
        {children}
      </div>
    </div>
  )
}

export function PreviewPane({
  slide,
  slideNumber,
  output,
  checkingOutput = false,
  resolveArtifact = defaultArtifactUrl,
  resolveImportedVideo,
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
  engine = 'beamer',
  resolveFallback,
  onLocateSource,
  onNotice,
  zoom,
  onZoomChange,
}: PreviewPaneProps) {
  const [failure, setFailure] = useState<{ key: string; error: Error } | null>(
    null,
  )
  const imported = slide?.videoSource === 'imported'
  const interactive = slide?.type === 'interactive'
  const savedOutput = imported
    ? {
        type: 'video' as const,
        file: 'scene.low.mp4' as const,
        quality: 'low' as const,
        mock: false,
        version: 'imported',
      }
    : output === 'unavailable'
      ? null
      : output
  const key = `${slide?.id}|${savedOutput?.version}|${slide?.status}`
  const loadError = failure?.key === key ? failure.error : null

  if (!slide) {
    return (
      <div className="output-preview">
        <Placeholder>
          <EmptyState
            title="No slide selected"
            detail="Select a slide to see its built output."
          />
        </Placeholder>
      </div>
    )
  }
  const fail = (e: Error) => {
    setFailure({ key, error: e })
    onError?.(e)
  }

  const TypeIcon =
    slide.type === 'video'
      ? Film
      : slide.type === 'interactive'
        ? MousePointerClick
        : FileText
  const header = (
    <div className="output-header">
      <TypeIcon size={15} className="output-type" aria-hidden="true" />
      <strong title={slide.title}>{slide.title}</strong>
      {savedOutput?.mock ? <Badge tone="warning">Mock output</Badge> : null}
      {slide.status === 'stale' && !interactive ? (
        <Badge tone="stale">Stale</Badge>
      ) : null}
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
          <AlertTriangle size={12} aria-hidden="true" />
          {diagnosticCount} problem{diagnosticCount === 1 ? '' : 's'}
        </Button>
      ) : null}
    </div>
  )

  const numberOverlay = slideNumber ? (
    <SlideNumberOverlay label={slideNumber} />
  ) : null

  if (interactive) {
    const still = resolveFallback && !loadError && (
      <img
        src={resolveFallback(slide.id)}
        alt={`Still image of ${slide.title}`}
        onError={() => setFailure({ key, error: new Error('No image') })}
      />
    )
    return (
      <div className="output-preview">
        {header}
        {still ? (
          <figure className="output-stage output-interactive">
            {numberOverlay ? (
              <div className="slide-number-host">
                {still}
                {numberOverlay}
              </div>
            ) : (
              still
            )}
            <figcaption>
              Still image. This slide runs live in the slide show and needs no
              build.
            </figcaption>
          </figure>
        ) : (
          <Placeholder>
            <EmptyState
              title="Interactive slide"
              detail="It runs live in the slide show and needs no build."
            />
          </Placeholder>
        )}
      </div>
    )
  }

  if (!savedOutput) {
    return (
      <div className="output-preview">
        {header}
        {checkingOutput ? (
          <div className="output-stage">
            <div role="status" className="output-skeleton">
              Checking saved build output…
            </div>
          </div>
        ) : output === 'unavailable' ? (
          <Banner tone="error">
            <span className="surface-banner-text">
              Could not check saved build output.
            </span>
          </Banner>
        ) : (
          <Placeholder status={slide.status}>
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
          </Placeholder>
        )}
      </div>
    )
  }

  let mediaUrl: string | undefined
  let poster: string | undefined
  let resolveError: Error | null = null
  try {
    if (imported) {
      if (!resolveImportedVideo) {
        throw new Error('Imported video URLs are unavailable.')
      }
      mediaUrl = resolveImportedVideo(slide.id, 'media')
      poster = resolveImportedVideo(slide.id, 'poster')
    } else {
      const url = (f: string) =>
        withVersion(resolveArtifact(slide.id, f), savedOutput.version)
      mediaUrl = url(savedOutput.file)
      if (savedOutput.type === 'video') poster = url('poster.png')
    }
  } catch (e) {
    resolveError = e instanceof Error ? e : new Error(String(e))
  }

  let body: ReactNode
  if (resolveError || mediaUrl === undefined) {
    body = (
      <Banner tone="error">
        <span className="surface-banner-text">
          {resolveError?.message ?? 'Build output URL is unavailable.'}
        </span>
      </Banner>
    )
  } else if (savedOutput.type === 'text') {
    const blocker = sourceLinkBlocker(slide, savedOutput.mock, engine)
    body = (
      <LazyPdfViewer
        src={mediaUrl}
        page={page}
        onPageChange={onPageChange}
        zoom={zoom}
        onZoomChange={onZoomChange}
        onError={fail}
        overlay={numberOverlay}
        ariaLabel={`${slide.title}, page`}
        clickHint={
          onLocateSource ? (blocker ?? 'Click to jump to source') : undefined
        }
        onPageClick={
          onLocateSource &&
          ((point) =>
            blocker ? onNotice?.(blocker) : onLocateSource(slide.id, point))
        }
      />
    )
  } else {
    const { quality, version } = savedOutput
    body = (
      <div className="output-video">
        <div
          className="output-video-viewport"
          data-testid="preview-video-viewport"
          style={{ flex: '1 1 0%', minHeight: 120, overflow: 'hidden' }}
        >
          <div className="output-video-frame" style={{ position: 'relative' }}>
            {numberOverlay}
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
              }}
              onError={() =>
                fail(new Error(`Could not load the ${quality} quality video`))
              }
            />
          </div>
        </div>
        {caption ? <p className="output-caption">{caption}</p> : null}
        <div className="output-video-actions">
          <Badge tone={imported || quality === 'high' ? 'complete' : 'muted'}>
            {imported
              ? 'Imported video'
              : quality === 'high'
                ? 'High quality'
                : 'Low quality'}
          </Badge>
          {slide.status === 'ready' && slide.verified ? (
            <Badge tone="verified">Verified</Badge>
          ) : null}
          <span className="output-spacer" />
          {!imported && (
            <Button
              size="small"
              disabled={busy || !onVerifyVideo || slide.status !== 'ready'}
              onClick={() => onVerifyVideo?.(slide.id, !slide.verified)}
            >
              {slide.verified ? 'Unverify' : 'Mark verified'}
            </Button>
          )}
          {!imported && quality !== 'high' && (
            <Button
              size="small"
              tone="primary"
              disabled={
                busy ||
                !onRenderVideo ||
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
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="output-preview">
      {header}
      {slide.status === 'stale' ? (
        <Banner tone="warn">
          <span className="surface-banner-text">
            Source changed since the last build. Showing the previous output.
          </span>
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
          <span className="surface-banner-text">
            The last build failed. Showing the last successful output, if any.
          </span>
        </Banner>
      ) : null}
      {loadError ? (
        <Banner tone="error">
          <span className="surface-banner-text">{loadError.message}</span>
        </Banner>
      ) : null}
      <div className="output-body">{body}</div>
    </div>
  )
}
