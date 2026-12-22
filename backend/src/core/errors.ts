export type ProjectErrorCode =
  | 'INVALID_PATH'
  | 'INVALID_PROJECT'
  | 'INVALID_SLIDE'
  | 'PROJECT_NOT_FOUND'
  | 'JOB_NOT_FOUND'
  | 'VIDEO_NOT_VERIFIED'
  | 'BUILDER_NOT_IMPLEMENTED'
  | 'SLIDE_NOT_FOUND'
  | 'SLIDE_ALREADY_EXISTS'
  | 'INVALID_ORDER'
  | 'STORAGE_ERROR';

export class ProjectError extends Error {
  constructor(
    readonly code: ProjectErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ProjectError';
  }
}

export function asStorageError(message: string, cause: unknown): ProjectError {
  return new ProjectError('STORAGE_ERROR', message, { cause });
}
