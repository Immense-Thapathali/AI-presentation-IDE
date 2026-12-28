export type ProjectErrorCode =
  | 'INVALID_PATH'
  | 'INVALID_REQUEST'
  | 'INVALID_PROJECT'
  | 'INVALID_SLIDE'
  | 'PROJECT_NOT_FOUND'
  | 'JOB_NOT_FOUND'
  | 'VIDEO_NOT_VERIFIED'
  | 'NOT_RENDERED'
  | 'stale_render'
  | 'not_verified'
  | 'CONFLICT'
  | 'EDIT_NOT_FOUND'
  | 'EDIT_AMBIGUOUS'
  | 'WRITE_FORBIDDEN'
  | 'BINARY_FILE'
  | 'FILE_TOO_LARGE'
  | 'SEARCH_LIMIT'
  | 'ASSET_INVALID'
  | 'ASSET_TOO_LARGE'
  | 'ASSET_EXISTS'
  | 'CHECKPOINT_NOT_FOUND'
  | 'INVALID_CHECKPOINT'
  | 'CHECKPOINT_LIMIT'
  | 'BUILDER_NOT_IMPLEMENTED'
  | 'TOOLCHAIN_NOT_READY'
  | 'PROJECT_UNTRUSTED'
  | 'SLIDE_NOT_FOUND'
  | 'SLIDE_ALREADY_EXISTS'
  | 'INVALID_ORDER'
  | 'INVALID_SECTION'
  | 'SECTION_NOT_FOUND'
  | 'SECTION_NOT_EMPTY'
  | 'STORAGE_ERROR'
  | 'TERMINAL_UNAVAILABLE'
  | 'COMMAND_TIMEOUT'
  | 'OUTPUT_LIMIT'
  | 'COMMAND_FAILED'
  | 'PREVIEW_UNAVAILABLE'
  | 'PREVIEW_FAILED'
  | 'PREVIEW_LIMIT'
  | 'EXPORT_EMPTY'
  | 'EXPORT_NOT_FOUND'
  | 'ENGINE_UNSUPPORTED'
  | 'BUILD_IN_PROGRESS'
  | 'OUTPUT_MISSING'
  | 'OUTPUT_STALE'
  | 'OUTPUT_FAILED'
  | 'SOURCE_MAP_UNAVAILABLE';

export class ProjectError extends Error {
  readonly details?: Record<string, unknown> | undefined;
  constructor(
    readonly code: ProjectErrorCode,
    message: string,
    options?: ErrorOptions & { details?: Record<string, unknown> },
  ) {
    super(message, options);
    this.name = 'ProjectError';
    this.details = options?.details;
  }
}

export function asStorageError(message: string, cause: unknown): ProjectError {
  return new ProjectError('STORAGE_ERROR', message, { cause });
}
