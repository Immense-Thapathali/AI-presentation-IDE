import { useRef } from 'react';
import { Film, Plus } from 'lucide-react';
import { Badge, EmptyState, Button } from '../ui';
import type { SlideSummary } from '../api/types';
import { apiClient } from '../api/client';

const statusTone: Record<SlideSummary['status'], 'neutral' | 'success' | 'warning' | 'danger'> = {
  'never-built': 'neutral',
  stale: 'warning',
  building: 'neutral',
  ready: 'success',
  failed: 'danger',
};

const statusLabel: Record<SlideSummary['status'], string> = {
  'never-built': 'Never built',
  stale: 'Stale',
  building: 'Building…',
  ready: 'Fresh',
  failed: 'Failed',
};

export function SlideList({
  slides,
  activeSlideId,
  onSelect,
  onCreate,
}: {
  slides: SlideSummary[];
  activeSlideId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
}) {
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const moveSelection = (currentIndex: number, delta: number) => {
    const nextIndex = Math.max(0, Math.min(slides.length - 1, currentIndex + delta));
    const next = slides[nextIndex];
    if (next) {
      onSelect(next.id);
      rowRefs.current[next.id]?.focus();
    }
  };

  return (
    <section className="slide-list" aria-label="Slides">
      <div className="list-heading">
        {slides.length} SLIDES
        <Button variant="ghost" onClick={onCreate} aria-label="Add slide"><Plus size={15} /></Button>
      </div>
      {slides.length ? slides.map((slide, index) => (
        <button
          ref={(node) => { rowRefs.current[slide.id] = node; }}
          className={`slide-row ${slide.id === activeSlideId ? 'selected' : ''}`}
          key={slide.id}
          aria-current={slide.id === activeSlideId ? 'true' : undefined}
          onClick={() => onSelect(slide.id)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') { event.preventDefault(); moveSelection(index, 1); }
            else if (event.key === 'ArrowUp') { event.preventDefault(); moveSelection(index, -1); }
            else if (event.key === 'Home') { event.preventDefault(); moveSelection(index, -slides.length); }
            else if (event.key === 'End') { event.preventDefault(); moveSelection(index, slides.length); }
          }}
        >
          <span className={`slide-thumb ${slide.type === 'video' ? 'video-thumb' : ''}`} aria-hidden="true">
            {slide.type === 'video' && apiClient.mode === 'http' ? (
              <img
                src={apiClient.artifactUrl(slide.id, 'poster.png')}
                alt=""
                onError={(event) => { event.currentTarget.style.display = 'none'; }}
              />
            ) : null}
            {slide.type === 'video' ? <Film size={14} /> : <span>{String(index + 1).padStart(2, '0')}</span>}
          </span>
          <span className="slide-row-info"><strong>{slide.title}</strong><span>{slide.type} · {slide.depth}</span></span>
          <Badge tone={statusTone[slide.status]}>{statusLabel[slide.status]}</Badge>
        </button>
      )) : (
        <EmptyState
          title="No slides yet"
          description="Create a source-authored slide to start your project."
          action={<Button variant="primary" onClick={onCreate}><Plus size={14} /> New slide</Button>}
        />
      )}
    </section>
  );
}
