import { afterEach, describe, expect, it, vi } from 'vitest';
import { PresenterChannel, type PresenterMessage } from './channel';

describe('PresenterChannel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('delivers messages to listeners via BroadcastChannel', async () => {
    const sender = new PresenterChannel('bc-test');
    const receiver = new PresenterChannel('bc-test');
    const received: PresenterMessage[] = [];
    receiver.onMessage((message) => received.push(message));
    const message: PresenterMessage = { type: 'close' };
    sender.postMessage(message);
    // Real BroadcastChannel delivery is asynchronous, unlike the localStorage fallback.
    await vi.waitFor(() => expect(received).toEqual([message]));
    sender.close();
    receiver.close();
  });

  it('falls back to localStorage-event sync when BroadcastChannel is unavailable', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const receiver = new PresenterChannel('storage-test');
    const received: PresenterMessage[] = [];
    receiver.onMessage((message) => received.push(message));

    const message: PresenterMessage = { type: 'close' };
    // In real browsers the `storage` event is only delivered to *other*
    // windows (never the one that wrote the value), matching BroadcastChannel's
    // own same-window exclusion; simulate that cross-window delivery here.
    window.dispatchEvent(new StorageEvent('storage', {
      key: 'storage-test:message',
      newValue: JSON.stringify(message),
    }));

    expect(received).toEqual([message]);
    receiver.close();
  });

  it('ignores storage events for unrelated keys', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const receiver = new PresenterChannel('storage-test-2');
    const received: PresenterMessage[] = [];
    receiver.onMessage((message) => received.push(message));
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated', newValue: '{}' }));
    expect(received).toHaveLength(0);
    receiver.close();
  });

  it('stops delivering messages after close', () => {
    const sender = new PresenterChannel('bc-test-close');
    const receiver = new PresenterChannel('bc-test-close');
    const received: PresenterMessage[] = [];
    receiver.onMessage((message) => received.push(message));
    receiver.close();
    sender.postMessage({ type: 'close' });
    expect(received).toHaveLength(0);
    sender.close();
  });
});
