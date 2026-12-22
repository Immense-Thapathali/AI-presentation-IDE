import { describe, expect, it } from 'vitest';
import { sha256Hex } from './hash';

describe('sha256Hex', () => {
  it('matches the backend read_file.hash semantics for UTF-8 text', async () => {
    // Known SHA-256 of an empty string.
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('produces different hashes for different content', async () => {
    const a = await sha256Hex('\\begin{frame}\\end{frame}\n');
    const b = await sha256Hex('\\begin{frame}\\titlepage\\end{frame}\n');
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });
});
