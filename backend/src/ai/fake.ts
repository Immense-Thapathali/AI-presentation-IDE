import { setTimeout as delay } from 'node:timers/promises';
import { AiError, type AiProvider, type AiRequest } from './provider.js';

/**
 * Deterministic offline provider for tests. Reachable only through
 * SLIDEFORGE_AI_PROVIDER=fake or explicit server wiring.
 * Prompt markers: [fake:rate_limit], [fake:invalid], [fake:slow].
 */
export class FakeAiProvider implements AiProvider {
  readonly id = 'fake';
  readonly model = 'fake';
  readonly configured = true;

  async *stream({ input }: AiRequest, signal: AbortSignal): AsyncIterable<string> {
    const prompt = input.slice(input.lastIndexOf('\nRequest:\n'));
    const source = /<current-file>\n([\s\S]*?)\n?<\/current-file>/.exec(input)?.[1] ?? '';
    if (prompt.includes('[fake:rate_limit]')) {
      throw new AiError('AI_RATE_LIMITED', 'Fake rate limit reached.');
    }
    if (prompt.includes('[fake:invalid]')) {
      yield 'I cannot help with that.';
      return;
    }
    yield '<slideforge-file>\n';
    if (prompt.includes('[fake:slow]')) await delay(60_000, undefined, { signal });
    const kept = source.split('\n').filter((line) => !line.includes('MOCK_ERROR')).join('\n');
    const end = kept.lastIndexOf('\\end{frame}');
    yield end === -1
      ? `${kept}\n// Fake AI edit\n`
      : `${kept.slice(0, end)}% Fake AI edit\n${kept.slice(end)}\n`;
    yield '</slideforge-file>';
  }
}
