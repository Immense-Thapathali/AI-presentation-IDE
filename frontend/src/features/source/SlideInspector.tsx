/** Details and actions for the selected slide in the simple editor. */
import { useState } from 'react'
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
  canMoveUp: boolean
  canMoveDown: boolean
  onUpdate: (patch: { title?: string; depth?: SlideDepth }) => void
  onChangeLayout: () => void
  onDuplicate: () => void
  onDelete: () => void
  onMove: (delta: -1 | 1) => void
  onEditSource: () => void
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
  canMoveUp,
  canMoveDown,
  onUpdate,
  onChangeLayout,
  onDuplicate,
  onDelete,
  onMove,
  onEditSource,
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
              </label>
            </>
          )}
          <div className="studio-inspector-actions">
            {slide.type === 'text' && (
              <Button onClick={onChangeLayout}>Change layout…</Button>
            )}
            <Button onClick={onDuplicate}>Duplicate</Button>
            <Button disabled={!canMoveUp} onClick={() => onMove(-1)}>
              Move earlier
            </Button>
            <Button disabled={!canMoveDown} onClick={() => onMove(1)}>
              Move later
            </Button>
            <Button onClick={onDelete}>Delete…</Button>
            {!many && <Button onClick={onEditSource}>Edit source</Button>}
          </div>
        </>
      )}
    </section>
  )
}
