// Synchronizes presenter state between the main `/present` window and the
// secondary `/presenter-view` window. Uses BroadcastChannel when available and
// falls back to localStorage `storage` events (delivered only to *other*
// windows, matching BroadcastChannel's own same-window exclusion) so the two
// windows still stay in sync in environments without BroadcastChannel.

import type { SlideSummary } from '../api/types';

export type TimerMode = 'elapsed' | 'countdown';
export type PointerMode = 'none' | 'pen' | 'laser';

export type PresenterStateMessage = {
  type: 'state';
  index: number;
  total: number;
  slide: SlideSummary | null;
  nextSlide: SlideSummary | null;
  page: number;
  notes: string;
  blackout: boolean;
  timerMode: TimerMode;
  timerSeconds: number;
  timerRunning: boolean;
};

export type PresenterPointerMessage = {
  type: 'pointer';
  mode: PointerMode;
  point: { x: number; y: number } | null;
  clear: boolean;
};

export type PresenterCloseMessage = { type: 'close' };

export type PresenterMessage = PresenterStateMessage | PresenterPointerMessage | PresenterCloseMessage;

const DEFAULT_CHANNEL_NAME = 'slideforge-presenter';

export class PresenterChannel {
  private readonly channel: BroadcastChannel | null;
  private readonly listeners = new Set<(message: PresenterMessage) => void>();
  private readonly storageListener?: (event: StorageEvent) => void;
  private readonly storageKey: string;

  constructor(name = DEFAULT_CHANNEL_NAME) {
    this.storageKey = `${name}:message`;
    this.channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(name) : null;
    if (this.channel) {
      this.channel.onmessage = (event: MessageEvent<PresenterMessage>) => {
        for (const listener of this.listeners) listener(event.data);
      };
    } else if (typeof window !== 'undefined') {
      this.storageListener = (event: StorageEvent) => {
        if (event.key !== this.storageKey || !event.newValue) return;
        try {
          const message = JSON.parse(event.newValue) as PresenterMessage;
          for (const listener of this.listeners) listener(message);
        } catch {
          /* Ignore malformed payloads from other contexts. */
        }
      };
      window.addEventListener('storage', this.storageListener);
    }
  }

  postMessage(message: PresenterMessage): void {
    if (this.channel) {
      this.channel.postMessage(message);
      return;
    }
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(message));
    } catch {
      /* Storage can be disabled by browser policy; sync is best-effort. */
    }
  }

  onMessage(listener: (message: PresenterMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.channel?.close();
    if (this.storageListener && typeof window !== 'undefined') {
      window.removeEventListener('storage', this.storageListener);
    }
    this.listeners.clear();
  }
}
