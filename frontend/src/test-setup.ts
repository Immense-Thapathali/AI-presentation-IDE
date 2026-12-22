import '@testing-library/jest-dom/vitest';

if (typeof globalThis.EventSource === 'undefined') {
  class StubEventSource {
    addEventListener(): void {}
    removeEventListener(): void {}
    close(): void {}
  }
  // jsdom does not implement EventSource; stub it so components can subscribe without crashing in tests.
  (globalThis as unknown as { EventSource: typeof StubEventSource }).EventSource = StubEventSource;
}

// jsdom has no real layout engine, so CodeMirror's measurement pass (which needs
// Range.getClientRects/getBoundingClientRect) throws during tests that mount the editor.
// Stub both with empty/zeroed results, matching the standard jsdom workaround for CodeMirror 6.
if (typeof Range !== 'undefined') {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}),
  }) as DOMRect;
}

