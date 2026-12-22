import { sha256Hex } from './hash';
import { demoMockFiles, demoProject } from './mock-data';
import {
  ConflictError,
  type Diagnostic,
  type EventName,
  type FileNode,
  type Health,
  type Job,
  type Project,
  type WriteFileResult,
} from './types';

export type BuildScope = 'slide' | 'all';
export type VideoQuality = 'low' | 'high';
export type EventHandler = (event: EventName, data: unknown) => void;

export interface ApiClient {
  readonly mode: 'http' | 'mock';
  getProject(): Promise<Project>;
  openProject(path: string): Promise<Project>;
  createProject(path: string, title: string): Promise<Project>;
  getHealth(): Promise<Health>;
  getFileTree(): Promise<FileNode>;
  readFile(path: string): Promise<{ path: string; content: string }>;
  writeFile(path: string, content: string, expectedHash?: string): Promise<WriteFileResult>;
  createBuild(scope: BuildScope, slideId: string | null, force?: boolean): Promise<Job>;
  renderVideo(slideId: string, quality: VideoQuality): Promise<Job>;
  verifyVideo(slideId: string, verified: boolean): Promise<void>;
  listJobs(): Promise<Job[]>;
  cancelJob(id: string): Promise<Job>;
  listDiagnostics(slideId?: string): Promise<Diagnostic[]>;
  artifactUrl(slideId: string, filePath: string): string;
  subscribeEvents(onEvent: EventHandler): () => void;
}

export class HttpApiClient implements ApiClient {
  readonly mode = 'http' as const;
  constructor(private readonly baseUrl = import.meta.env.VITE_API_BASE_URL ?? '') {}

  getProject(): Promise<Project> {
    return this.request<Project>('/api/project');
  }

  openProject(path: string): Promise<Project> {
    return this.request<Project>('/api/project/open', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
  }

  createProject(path: string, title: string): Promise<Project> {
    return this.request<Project>('/api/project/create', {
      method: 'POST',
      body: JSON.stringify({ path, title }),
    });
  }

  getHealth(): Promise<Health> {
    return this.request<Health>('/api/health');
  }

  async getFileTree(): Promise<FileNode> {
    const { tree } = await this.request<{ tree: FileNode }>('/api/files/tree');
    return tree;
  }

  readFile(path: string): Promise<{ path: string; content: string }> {
    return this.request(`/api/files?path=${encodeURIComponent(path)}`);
  }

  async writeFile(path: string, content: string, expectedHash?: string): Promise<WriteFileResult> {
    try {
      return await this.request<WriteFileResult>('/api/files', {
        method: 'PUT',
        body: JSON.stringify({ path, content, ...(expectedHash ? { expectedHash } : {}) }),
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONFLICT') {
        const currentHash = (error.details?.currentHash as string | null | undefined) ?? null;
        throw new ConflictError(error.message, currentHash);
      }
      throw error;
    }
  }

  createBuild(scope: BuildScope, slideId: string | null, force = false): Promise<Job> {
    return this.request<Job>('/api/builds', {
      method: 'POST',
      body: JSON.stringify({ scope, slideId, force }),
    });
  }

  renderVideo(slideId: string, quality: VideoQuality): Promise<Job> {
    return this.request<Job>(`/api/videos/${encodeURIComponent(slideId)}/render`, {
      method: 'POST',
      body: JSON.stringify({ quality }),
    });
  }

  async verifyVideo(slideId: string, verified: boolean): Promise<void> {
    await this.request(`/api/videos/${encodeURIComponent(slideId)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ verified }),
    });
  }

  async listJobs(): Promise<Job[]> {
    const { jobs } = await this.request<{ jobs: Job[] }>('/api/jobs');
    return jobs;
  }

  cancelJob(id: string): Promise<Job> {
    return this.request<Job>(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
  }

  async listDiagnostics(slideId?: string): Promise<Diagnostic[]> {
    const query = slideId ? `?slideId=${encodeURIComponent(slideId)}` : '';
    const { diagnostics } = await this.request<{ diagnostics: Diagnostic[] }>(`/api/diagnostics${query}`);
    return diagnostics;
  }

  artifactUrl(slideId: string, filePath: string): string {
    return `${this.baseUrl}/artifacts/${encodeURIComponent(slideId)}/build/${filePath
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
  }

  subscribeEvents(onEvent: EventHandler): () => void {
    const source = new EventSource(`${this.baseUrl}/api/events`);
    const eventNames: EventName[] = [
      'job.created', 'job.updated', 'job.log', 'slide.status',
      'diagnostics.updated', 'file.changed', 'project.reloaded',
    ];
    const listeners = eventNames.map((name) => {
      const listener = (event: MessageEvent<string>) => {
        try {
          onEvent(name, JSON.parse(event.data));
        } catch {
          /* Ignore malformed event payloads. */
        }
      };
      source.addEventListener(name, listener);
      return { name, listener };
    });
    return () => {
      for (const { name, listener } of listeners) source.removeEventListener(name, listener);
      source.close();
    };
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
      });
    } catch {
      throw new Error('The SlideForge backend could not be reached. Check that it is running, then retry.');
    }

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as
        | { error?: { code?: string; message?: string; details?: Record<string, unknown> } }
        | null;
      throw new ApiError(
        payload?.error?.message ?? `Backend request failed (${response.status}).`,
        payload?.error?.code,
        payload?.error?.details,
      );
    }
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }
}

export class ApiError extends Error {
  readonly code?: string;
  readonly details?: Record<string, unknown>;
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
  }
}

let mockJobCounter = 0;
const mockJobs: Job[] = [];

function mockJob(kind: Job['kind'], slideId: string | null, quality: VideoQuality | null = null): Job {
  mockJobCounter += 1;
  const job: Job = {
    id: `mock-job-${mockJobCounter}`,
    kind,
    slideId,
    quality,
    status: 'succeeded',
    progress: 1,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
  mockJobs.unshift(job);
  return job;
}

export class MockApiClient implements ApiClient {
  readonly mode = 'mock' as const;
  private readonly files = new Map(demoMockFiles);

  async getProject(): Promise<Project> {
    return structuredClone(demoProject);
  }

  async openProject(_path: string): Promise<Project> {
    return structuredClone(demoProject);
  }

  async createProject(_path: string, title: string): Promise<Project> {
    return {
      manifest: { ...structuredClone(demoProject.manifest), title, author: '', slides: [] },
      slides: [],
    };
  }

  async getHealth(): Promise<Health> {
    return {
      builderMode: 'mock',
      builderModeReason: 'Mock mode is enabled. Builds are simulated.',
      tools: {
        latex: { found: false, version: null, path: null },
        python: { found: false, version: null, path: null },
        manim: { found: false, version: null, path: null },
        ffmpeg: { found: false, version: null, path: null },
      },
    };
  }

  async getFileTree(): Promise<FileNode> {
    const root: FileNode = { name: 'demo-lecture', path: '', type: 'directory', children: [] };
    for (const path of this.files.keys()) {
      let node = root;
      const segments = path.split('/');
      segments.forEach((segment, index) => {
        const isLeaf = index === segments.length - 1;
        node.children ??= [];
        let child = node.children.find((candidate) => candidate.name === segment);
        if (!child) {
          child = { name: segment, path: segments.slice(0, index + 1).join('/'), type: isLeaf ? 'file' : 'directory' };
          if (!isLeaf) child.children = [];
          node.children.push(child);
        }
        node = child;
      });
    }
    return root;
  }

  async readFile(path: string): Promise<{ path: string; content: string }> {
    const content = this.files.get(path);
    if (content === undefined) throw new ApiError(`File not found: ${path}`, 'FILE_NOT_FOUND');
    return { path, content };
  }

  async writeFile(path: string, content: string, expectedHash?: string): Promise<WriteFileResult> {
    const existing = this.files.get(path);
    if (existing !== undefined && expectedHash) {
      const currentHash = await sha256Hex(existing);
      if (currentHash !== expectedHash) throw new ConflictError('The file changed since it was read.', currentHash);
    }
    this.files.set(path, content);
    return { path, written: true };
  }

  async createBuild(scope: BuildScope, slideId: string | null): Promise<Job> {
    return mockJob(scope === 'slide' ? 'build-slide' : 'build-all', slideId);
  }

  async renderVideo(slideId: string, quality: VideoQuality): Promise<Job> {
    return mockJob('render-video', slideId, quality);
  }

  async verifyVideo(): Promise<void> {}

  async listJobs(): Promise<Job[]> {
    return structuredClone(mockJobs);
  }

  async cancelJob(id: string): Promise<Job> {
    const job = mockJobs.find((candidate) => candidate.id === id);
    if (!job) throw new ApiError(`Job not found: ${id}`, 'JOB_NOT_FOUND');
    return structuredClone(job);
  }

  async listDiagnostics(): Promise<Diagnostic[]> {
    return [];
  }

  artifactUrl(): string {
    return '';
  }

  subscribeEvents(): () => void {
    return () => {};
  }
}

export const apiClient: ApiClient =
  import.meta.env.VITE_API_MODE === 'mock' ? new MockApiClient() : new HttpApiClient();
