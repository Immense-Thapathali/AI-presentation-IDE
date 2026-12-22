import { useState } from 'react';
import type { SlideDepth, SlideSummary } from '../api/types';
import { Badge, Button, Dialog, EmptyState } from '../ui';
import { ALL_DEPTHS } from './depthFilter';
import { computePreflightIssues, type PreflightReason } from './preflight';

type Preset = { label: string; depths: SlideDepth[] };

const PRESETS: Preset[] = [
  { label: 'Full', depths: ALL_DEPTHS },
  { label: 'Core only', depths: ['core'] },
  { label: 'Skip appendix', depths: ['core', 'deep-dive'] },
];

const REASON_LABEL: Record<PreflightReason, string> = {
  'never-built': 'Never built',
  stale: 'Stale',
  failed: 'Failed',
};

const REASON_TONE: Record<PreflightReason, 'warning' | 'danger'> = {
  'never-built': 'warning',
  stale: 'warning',
  failed: 'danger',
};

export function PreflightDialog({
  open,
  slides,
  onClose,
  onStart,
}: {
  open: boolean;
  slides: SlideSummary[];
  onClose: () => void;
  onStart: (depths: Set<SlideDepth>) => void;
}) {
  const [presetIndex, setPresetIndex] = useState(0);
  const issues = computePreflightIssues(slides);

  return (
    <Dialog open={open} title="Pre-flight check" onClose={onClose}>
      <p className="dialog-copy">
        Presenter mode only shows built outputs. Review slides that are not up to date before starting.
      </p>
      {issues.length === 0 ? (
        <EmptyState title="Every slide is built and up to date" description="You are ready to present." />
      ) : (
        <ul className="preflight-list" aria-label="Slides needing attention">
          {issues.map((issue) => (
            <li key={issue.slideId}>
              <span>{issue.title}</span>
              <Badge tone={REASON_TONE[issue.status]}>{REASON_LABEL[issue.status]}</Badge>
            </li>
          ))}
        </ul>
      )}
      <div className="preflight-presets" role="group" aria-label="Slide depth filter">
        {PRESETS.map((preset, index) => (
          <Button
            key={preset.label}
            variant={presetIndex === index ? 'primary' : 'ghost'}
            aria-pressed={presetIndex === index}
            onClick={() => setPresetIndex(index)}
          >
            {preset.label}
          </Button>
        ))}
      </div>
      <div className="component-row">
        <Button variant="primary" onClick={() => onStart(new Set(PRESETS[presetIndex].depths))}>
          {issues.length === 0 ? 'Start presenting' : 'Start anyway'}
        </Button>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </Dialog>
  );
}
