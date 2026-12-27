import { AiError, type AiProvider, type AiRequest } from './provider.js';

export const DEFAULT_OPENAI_MODEL = 'gpt-5-mini';
const ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const TIMEOUT_MS = 180_000;

function statusError(status: number): AiError {
  if (status === 401 || status === 403) {
    return new AiError('AI_AUTH', 'OpenAI rejected the API key. Check OPENAI_API_KEY and restart the backend.');
  }
  if (status === 404) {
    return new AiError('AI_MODEL_UNAVAILABLE', 'The OpenAI model is not available to this key. Set SLIDEFORGE_OPENAI_MODEL.');
  }
  if (status === 429) {
    return new AiError('AI_RATE_LIMITED', 'OpenAI rate limit or quota reached. Wait and try again, or check your plan.');
  }
  if (status >= 500) {
    return new AiError('AI_PROVIDER_ERROR', 'OpenAI is temporarily unavailable. Try again later.');
  }
  return new AiError('AI_REQUEST_REJECTED', `OpenAI rejected the request (HTTP ${status}). The slide may be too large.`);
}

interface Chunk {
  choices?: { delta?: { content?: unknown; refusal?: unknown }; finish_reason?: string | null }[];
  error?: unknown;
}

export class OpenAiProvider implements AiProvider {
  readonly id = 'openai';
  readonly model: string;
  readonly #apiKey: string;
  readonly #fetch: typeof fetch;

  constructor(options: { apiKey?: string | undefined; model?: string | undefined; fetch?: typeof fetch } = {}) {
    this.#apiKey = options.apiKey?.trim() ?? '';
    this.model = options.model?.trim() || DEFAULT_OPENAI_MODEL;
    this.#fetch = options.fetch ?? fetch;
  }

  get configured(): boolean {
    return this.#apiKey !== '';
  }

  async *stream(request: AiRequest, signal: AbortSignal): AsyncIterable<string> {
    // Errors from fetch can quote header values, so none of them are propagated.
    const network = (): Error => signal.aborted
      ? signal.reason as Error
      : new AiError('AI_NETWORK', 'Could not reach OpenAI, or the connection was interrupted.');
    let response: Response;
    try {
      response = await this.#fetch(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.#apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          stream: true,
          messages: [
            { role: 'system', content: request.instructions },
            { role: 'user', content: request.input },
          ],
        }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
        redirect: 'error',
      });
    } catch {
      throw network();
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw statusError(response.status);
    }

    const decoder = new TextDecoder();
    let pending = '';
    let finished = false;
    try {
      for await (const bytes of response.body as unknown as AsyncIterable<Uint8Array>) {
        pending += decoder.decode(bytes, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') return;
          const chunk = JSON.parse(data) as Chunk;
          if (chunk.error) throw new AiError('AI_PROVIDER_ERROR', 'OpenAI reported an error while generating.');
          const choice = chunk.choices?.[0];
          if (choice?.delta?.refusal) throw new AiError('AI_INVALID_OUTPUT', 'The model declined this request.');
          if (typeof choice?.delta?.content === 'string') yield choice.delta.content;
          if (choice?.finish_reason) {
            if (choice.finish_reason !== 'stop') {
              throw new AiError('AI_INVALID_OUTPUT', 'The model response was cut off or filtered.');
            }
            finished = true;
          }
        }
      }
    } catch (error) {
      if (error instanceof AiError) throw error;
      throw network();
    }
    if (!finished) throw network();
  }
}
