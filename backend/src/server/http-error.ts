export interface HttpErrorOptions {
  statusCode: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export class HttpError extends Error {
  constructor(readonly options: HttpErrorOptions) {
    super(options.message);
  }
}

export function requestError(message: string): never {
  throw new HttpError({ statusCode: 400, code: 'INVALID_REQUEST', message });
}

export function recordBody(value: unknown, allowed: readonly string[], required: readonly string[]) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return requestError('Request body must be an object.');
  }
  const body = value as Record<string, unknown>;
  if (
    Object.keys(body).some((key) => !allowed.includes(key)) ||
    required.some((key) => !(key in body))
  ) {
    return requestError('Request body has missing or unsupported fields.');
  }
  return body;
}
