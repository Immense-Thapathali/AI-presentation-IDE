export type AiErrorCode =
  | 'AI_AUTH'
  | 'AI_RATE_LIMITED'
  | 'AI_MODEL_UNAVAILABLE'
  | 'AI_REQUEST_REJECTED'
  | 'AI_PROVIDER_ERROR'
  | 'AI_NETWORK'
  | 'AI_INVALID_OUTPUT';

/** Messages must be safe to show and log: never include provider response text or headers. */
export class AiError extends Error {
  constructor(readonly code: AiErrorCode, message: string) {
    super(message);
    this.name = 'AiError';
  }
}

export interface AiRequest {
  instructions: string;
  input: string;
}

export interface AiProvider {
  readonly id: 'openai' | 'fake';
  readonly model: string;
  readonly configured: boolean;
  stream(request: AiRequest, signal: AbortSignal): AsyncIterable<string>;
}
