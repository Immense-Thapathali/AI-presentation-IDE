// Kept free of platform dependencies: the exporter, preview and slide show share these rules.

export const SLIDE_NUMBER_POSITIONS = ['left', 'center', 'right'] as const;
export type SlideNumberPosition = typeof SLIDE_NUMBER_POSITIONS[number];
export const MAX_SLIDE_NUMBER_START = 9999;

export interface SlideNumberSettings {
  enabled: boolean;
  position: SlideNumberPosition;
  /** Number of the first numbered slide. */
  start: number;
  /** Leaves the first slide of the deck unnumbered. */
  skipTitle: boolean;
}

export const DEFAULT_SLIDE_NUMBERS: SlideNumberSettings = {
  enabled: false,
  position: 'right',
  start: 1,
  skipTitle: false,
};

/** Fractions of the slide height (font, baseline) and width (side inset). */
export const SLIDE_NUMBER_STYLE = {
  fontSize: 0.035,
  // High enough to clear a theme footline bar such as Beamer's Madrid.
  baseline: 0.048,
  inset: 0.025,
  /** Drawn with the difference blend mode, so it reads on light and dark slides. */
  gray: 0.62,
} as const;

export function isSlideNumberSettings(value: unknown): value is SlideNumberSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { enabled, position, start, skipTitle } = value as Record<string, unknown>;
  return Object.keys(value).length === 4 &&
    typeof enabled === 'boolean' &&
    SLIDE_NUMBER_POSITIONS.some((item) => item === position) &&
    Number.isInteger(start) && (start as number) >= 0 && (start as number) <= MAX_SLIDE_NUMBER_START &&
    typeof skipTitle === 'boolean';
}

/**
 * Numbers by deck order, one per slide: every page of a multi-page slide shares it,
 * and filtered or partial output keeps the numbers of the full presentation.
 */
export function slideNumbers(
  order: readonly string[],
  settings: SlideNumberSettings | undefined,
): Map<string, number> {
  if (!settings?.enabled) return new Map();
  const numbered = settings.skipTitle ? order.slice(1) : order;
  return new Map(numbered.map((id, index) => [id, settings.start + index]));
}

/** Parses "1-3, 5" into sorted 1-based slide positions; null when invalid or out of range. */
export function parseSlideRange(input: string, count: number): number[] | null {
  const positions = new Set<number>();
  for (const part of input.split(',')) {
    const match = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(part);
    if (!match) return null;
    const first = Number(match[1]);
    const last = Number(match[2] ?? match[1]);
    if (first < 1 || last < first || last > count) return null;
    for (let position = first; position <= last; position += 1) positions.add(position);
  }
  return [...positions].sort((left, right) => left - right);
}
