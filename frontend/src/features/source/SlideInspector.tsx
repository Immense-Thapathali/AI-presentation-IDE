/** Details and text of the selected slide in the simple editor. */
import { useState, type ReactNode } from 'react'
import type { SlideDepth, SlideSummary } from '../../api'
import { Button } from '../../ui'

const DEPTHS: Record<SlideDepth, string> = {
  core: 'Core',
  'deep-dive': 'Deep dive',
  appendix: 'Appendix',
}

export interface SlideInspectorProps {
  slide: SlideSummary | undefined
  selectedCount: number
  onUpdate: (patch: { title?: string; depth?: SlideDepth }) => void
  onChangeLayout: () => void
  onEditSource: () => void
  /** Editable text of a single text slide. */
  children?: ReactNode
}

function TitleField({
  title,
  onRename,
}: {
  title: string
  onRename: (title: string) => void
}) {
  const [draft, setDraft] = useState(title)
  const commit = () => {
    const next = draft.trim()
    if (next && next !== title) onRename(next)
    else setDraft(title)
  }
  return (
    <label className="studio-inspector-field">
      Title
      <input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
        }}
      />
    </label>
  )
}

export function SlideInspector({
  slide,
  selectedCount,
  onUpdate,
  onChangeLayout,
  onEditSource,
  children,
}: SlideInspectorProps) {
  const many = selectedCount > 1
  return (
    <section className="studio-inspector" aria-label="Slide inspector">
      <h2>{many ? `${selectedCount} slides selected` : 'Slide'}</h2>
      {!slide ? (
        <p>Select a slide to see its details.</p>
      ) : (
        <>
          {!many && (
            <>
              <TitleField
                key={`${slide.id}:${slide.title}`}
                title={slide.title}
                onRename={(title) => onUpdate({ title })}
              />
              <label className="studio-inspector-field">
                Depth
                <select
                  value={slide.depth}
                  onChange={(event) =>
                    onUpdate({ depth: event.target.value as SlideDepth })
                  }
                >
                  {Object.entries(DEPTHS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <small>
                  Deep dives and appendix slides can be left out of a PDF.
                </small>
              </label>
            </>
          )}
          {!many && slide.type === 'text' && children}
          <div className="studio-inspector-actions">
            {slide.type === 'text' && (
              <Button onClick={onChangeLayout}>Change layout…</Button>
            )}
            {!many && <Button onClick={onEditSource}>Edit source</Button>}
          </div>
        </>
      )}
    </section>
  )
}
