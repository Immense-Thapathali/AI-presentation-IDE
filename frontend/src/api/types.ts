import type { components } from './schema';

export type SlideType = components['schemas']['SlideType'];
export type SlideDepth = components['schemas']['SlideDepth'];
export type SlideStatus = components['schemas']['SlideStatus'];
export type SlideSummary = components['schemas']['SlideSummary'];
export type ProjectManifest = Omit<components['schemas']['slideforge.schema'], '$defs'>;
export type Project = Omit<components['schemas']['Project'], 'manifest'> & { manifest: ProjectManifest };
export type Health = components['schemas']['Health'];
export type FileNode = components['schemas']['FileNode'];
export type FileContent = components['schemas']['FileContent'];
export type BuildMetadata = components['schemas']['BuildMetadata'];
export type Job = components['schemas']['Job'];
export type JobKind = Job['kind'];
export type JobStatus = Job['status'];
export type Diagnostic = components['schemas']['Diagnostic'];
export type EventName = components['schemas']['EventName'];
export type JobEventData = components['schemas']['JobEventData'];
export type JobLogEventData = components['schemas']['JobLogEventData'];
export type SlideStatusEventData = components['schemas']['SlideStatusEventData'];
export type DiagnosticsUpdatedEventData = components['schemas']['DiagnosticsUpdatedEventData'];
export type FileChangedEventData = components['schemas']['FileChangedEventData'];
export type ProjectReloadedEventData = components['schemas']['ProjectReloadedEventData'];

export type WriteFileResult = { path: string; written: true };

export class ConflictError extends Error {
  readonly currentHash: string | null;
  constructor(message: string, currentHash: string | null) {
    super(message);
    this.name = 'ConflictError';
    this.currentHash = currentHash;
  }
}
