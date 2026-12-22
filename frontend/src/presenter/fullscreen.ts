export function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (value: number) => value.toString().padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

type FullscreenCapableElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};
type FullscreenCapableDocument = Document & {
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenElement?: Element | null;
};

/** Requests fullscreen with a graceful no-op fallback when unsupported (e.g. iframes, some browsers). */
export async function requestFullscreen(element: HTMLElement): Promise<void> {
  const target = element as FullscreenCapableElement;
  try {
    if (target.requestFullscreen) await target.requestFullscreen();
    else if (target.webkitRequestFullscreen) await target.webkitRequestFullscreen();
  } catch {
    /* Fullscreen can be denied by browser policy; the layout still fills the viewport via CSS. */
  }
}

export async function exitFullscreen(): Promise<void> {
  const doc = document as FullscreenCapableDocument;
  try {
    if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
    else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
  } catch {
    /* Ignore: nothing to exit or browser denied the request. */
  }
}

export function isFullscreenSupported(): boolean {
  return typeof document !== 'undefined' && (document.fullscreenEnabled ?? true);
}
