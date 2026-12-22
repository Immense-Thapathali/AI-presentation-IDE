// Pure index-navigation helpers for the presenter. Kept free of React/DOM so
// they can be unit tested in isolation and reused by both presenter windows.

export function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}

export function nextIndex(index: number, length: number): number {
  return clampIndex(index + 1, length);
}

export function prevIndex(index: number, length: number): number {
  return clampIndex(index - 1, length);
}

export function homeIndex(): number {
  return 0;
}

export function endIndex(length: number): number {
  return clampIndex(length - 1, length);
}

/** Digits typed by the presenter are 1-based slide numbers (e.g. "12" + Enter). */
export function jumpIndex(slideNumber: number, length: number): number {
  return clampIndex(slideNumber - 1, length);
}
