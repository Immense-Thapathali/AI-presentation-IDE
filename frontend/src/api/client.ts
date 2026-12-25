import type { FileContent, FileNode, Health, Job, Project, SlideSummary } from './types';
import { demoProject } from './mock-data';

export interface ApiClient {
  readonly mode: 'http' | 'mock';
  getProject(): Promise<Project>;
  openProject(path: string): Promise<Project>;
  createProject(path: string, title: string): Promise<Project>;
  getHealth(): Promise<Health>;
  buildSlide(slideId: string, force?: boolean): Promise<Job>;
  buildAll(force?: boolean): Promise<Job>;
  renderVideo(slideId: string, quality: 'low' | 'high'): Promise<Job>;
  verifyVideo(slideId: string, verified: boolean): Promise<SlideSummary>;
  getJob(id: string): Promise<Job>;
  getFileTree(): Promise<FileNode>;
  readFile(path: string): Promise<FileContent>;
  writeFile(path: string, content: string, expectedHash?: string): Promise<{ path: string; written: true }>;
  createSlide(type: 'text' | 'video', title: string, afterId?: string): Promise<SlideSummary>;
  duplicateSlide(id: string): Promise<SlideSummary>;
  patchSlide(id: string, patch: { title?: string; notes?: string; depth?: 'core' | 'deep-dive' | 'appendix'; caption?: string; sceneClass?: string }): Promise<SlideSummary>;
  deleteSlide(id: string): Promise<void>;
  reorderSlides(ids: string[]): Promise<SlideSummary[]>;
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

  buildSlide(slideId: string, force = false): Promise<Job> {
    return this.request<Job>('/api/builds', {
      method: 'POST',
      body: JSON.stringify({ scope: 'slide', slideId, force }),
    });
  }

  buildAll(force = false): Promise<Job> {
    return this.request<Job>('/api/builds', {
      method: 'POST',
      body: JSON.stringify({ scope: 'all', force }),
    });
  }

  renderVideo(slideId: string, quality: 'low' | 'high'): Promise<Job> {
    return this.request<Job>(`/api/videos/${encodeURIComponent(slideId)}/render`, {
      method: 'POST',
      body: JSON.stringify({ quality }),
    });
  }

  verifyVideo(slideId: string, verified: boolean): Promise<SlideSummary> {
    return this.request<SlideSummary>(`/api/videos/${encodeURIComponent(slideId)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ verified }),
    });
  }

  getJob(id: string): Promise<Job> {
    return this.request<Job>(`/api/jobs/${encodeURIComponent(id)}`);
  }

  getFileTree(): Promise<FileNode> {
    return this.request<{ tree: FileNode }>('/api/files/tree').then(({ tree }) => tree);
  }

  readFile(path: string): Promise<FileContent> {
    return this.request<FileContent>(`/api/files?path=${encodeURIComponent(path)}`);
  }

  writeFile(path: string, content: string, expectedHash?: string): Promise<{ path: string; written: true }> {
    return this.request<{ path: string; written: true }>('/api/files', {
      method: 'PUT',
      body: JSON.stringify({ path, content, ...(expectedHash ? { expectedHash } : {}) }),
    });
  }

  createSlide(type: 'text' | 'video', title: string, afterId?: string): Promise<SlideSummary> {
    return this.request<SlideSummary>('/api/slides', {
      method: 'POST',
      body: JSON.stringify({ type, title, afterId: afterId ?? null }),
    });
  }

  duplicateSlide(id: string): Promise<SlideSummary> {
    return this.request<SlideSummary>(`/api/slides/${encodeURIComponent(id)}/duplicate`, { method: 'POST' });
  }

  patchSlide(id: string, patch: { title?: string; notes?: string; depth?: 'core' | 'deep-dive' | 'appendix'; caption?: string; sceneClass?: string }): Promise<SlideSummary> {
    return this.request<SlideSummary>(`/api/slides/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async deleteSlide(id: string): Promise<void> {
    await this.request<void>(`/api/slides/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async reorderSlides(ids: string[]): Promise<SlideSummary[]> {
    const response = await this.request<{ slides: SlideSummary[] }>('/api/slides/order', {
      method: 'PUT',
      body: JSON.stringify({ ids }),
    });
    return response.slides;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
      });
    } catch {
      throw new Error('The Paper OS backend could not be reached. Check that it is running, then retry.');
    }

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      throw new Error(payload?.error?.message ?? `Backend request failed (${response.status}).`);
    }
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }
}

export class MockApiClient implements ApiClient {
  readonly mode = 'mock' as const;
  private project: Project = structuredClone(demoProject);
  private files = new Map<string, string>([
    ['slides/001-title/slide.tex', '\\begin{frame}\\frametitle{Electromagnetic Induction}\\end{frame}\n'],
    ['slides/002-magnetic-flux/slide.tex', '\\begin{frame}\\frametitle{Magnetic flux}\\end{frame}\n'],
    ['slides/003-faradays-law/slide.tex', "\\begin{frame}\\frametitle{Faraday's law}\\end{frame}\n"],
    ['slides/004-coil-demo/scene.py', 'class CoilDemo(Scene):\n    pass\n'],
    ['slides/005-lenzs-law/slide.tex', "\\begin{frame}\\frametitle{Lenz's law}\\end{frame}\n"],
    ['slides/006-summary/slide.tex', '\\begin{frame}\\frametitle{Key takeaways}\\end{frame}\n'],
  ]);

  async getProject(): Promise<Project> {
    return structuredClone(this.project);
  }

  async openProject(_path: string): Promise<Project> {
    return structuredClone(this.project);
  }

  async createProject(_path: string, title: string): Promise<Project> {
    this.project = {
      manifest: { ...structuredClone(demoProject.manifest), title, author: '', slides: [] },
      slides: [],
    };
    this.files.clear();
    return structuredClone(this.project);
  }

  async getHealth(): Promise<Health> {
    return {
      builderMode: 'mock',
      builderModeReason: 'Mock mode is enabled. Builds are simulated.',
      tools: {
        latex: { found: false, state: 'missing', version: null, path: null, error: 'Toolchain detection is unavailable in mock mode.' },
        python: { found: false, state: 'missing', version: null, path: null, error: 'Toolchain detection is unavailable in mock mode.' },
        manim: { found: false, state: 'missing', version: null, path: null, error: 'Toolchain detection is unavailable in mock mode.' },
        ffmpeg: { found: false, state: 'missing', version: null, path: null, error: 'Toolchain detection is unavailable in mock mode.' },
      },
    };
  }

  async buildAll(): Promise<Job> {
    throw new Error('Building slides requires a live backend.');
  }

  async buildSlide(_slideId: string): Promise<Job> {
    throw new Error('Building slides requires a live backend.');
  }

  async renderVideo(_slideId: string, _quality: 'low' | 'high'): Promise<Job> {
    throw new Error('Rendering video requires a live backend.');
  }

  async verifyVideo(_slideId: string, _verified: boolean): Promise<SlideSummary> {
    throw new Error('Verifying video source requires a live backend.');
  }

  async getJob(_id: string): Promise<Job> {
    throw new Error('Job status requires a live backend.');
  }

  async getFileTree(): Promise<FileNode> {
    return {
      name: '.',
      path: '.',
      type: 'directory',
      children: [{
        name: 'slides',
        path: 'slides',
        type: 'directory',
        children: this.project.slides.map((slide) => ({
          name: slide.id,
          path: `slides/${slide.id}`,
          type: 'directory',
          children: Array.from(this.files.keys())
            .filter((path) => path.startsWith(`slides/${slide.id}/`))
            .map((path) => ({ name: path.split('/').pop()!, path, type: 'file' as const })),
        })),
      }],
    };
  }

  async readFile(path: string): Promise<FileContent> {
    if (!this.files.has(path)) throw new Error(`File not found: ${path}`);
    const content = this.files.get(path)!;
    return { path, content, expectedHash: `mock-${content.length}` };
  }

  async writeFile(path: string, content: string, _expectedHash?: string): Promise<{ path: string; written: true }> {
    this.files.set(path, content);
    return { path, written: true };
  }

  async createSlide(type: 'text' | 'video', title: string, afterId?: string): Promise<SlideSummary> {
    const base = this.project.slides.reduce((max, slide) => {
      const prefix = Number(slide.id.match(/^(\d+)-/)?.[1]);
      return Number.isInteger(prefix) ? Math.max(max, prefix) : max;
    }, 0) + 1;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'slide';
    const id = `${String(base).padStart(3, '0')}-${slug}`;
    const slide: SlideSummary = { id, type, title, depth: 'core', status: 'never-built', pageCount: null, verified: type === 'video' ? false : null };
    const insertIndex = afterId
      ? Math.max(0, this.project.slides.findIndex((item) => item.id === afterId) + 1)
      : this.project.slides.length;
    this.project = {
      ...this.project,
      manifest: { ...this.project.manifest, slides: [...this.project.manifest.slides.slice(0, insertIndex), id, ...this.project.manifest.slides.slice(insertIndex)] },
      slides: [...this.project.slides.slice(0, insertIndex), slide, ...this.project.slides.slice(insertIndex)],
    };
    this.files.set(`slides/${id}/${type === 'video' ? 'scene.py' : 'slide.tex'}`, '');
    return structuredClone(slide);
  }

  async duplicateSlide(id: string): Promise<SlideSummary> {
    const source = this.project.slides.find((slide) => slide.id === id);
    if (!source) throw new Error(`Slide not found: ${id}`);
    const duplicate = await this.createSlide(source.type, `${source.title} (copy)`, source.id);
    for (const [path, content] of this.files) {
      if (path.startsWith(`slides/${source.id}/`)) {
        this.files.set(path.replace(`slides/${source.id}/`, `slides/${duplicate.id}/`), content);
      }
    }
    return duplicate;
  }

  async patchSlide(id: string, patch: { title?: string; notes?: string; depth?: 'core' | 'deep-dive' | 'appendix'; caption?: string; sceneClass?: string }): Promise<SlideSummary> {
    const index = this.project.slides.findIndex((slide) => slide.id === id);
    if (index < 0) throw new Error(`Slide not found: ${id}`);
    const slide = { ...this.project.slides[index], ...(patch.title ? { title: patch.title } : {}), ...(patch.depth ? { depth: patch.depth } : {}) };
    this.project.slides[index] = slide;
    return structuredClone(slide);
  }

  async deleteSlide(id: string): Promise<void> {
    this.project = {
      ...this.project,
      manifest: { ...this.project.manifest, slides: this.project.manifest.slides.filter((slideId) => slideId !== id) },
      slides: this.project.slides.filter((slide) => slide.id !== id),
    };
    for (const path of Array.from(this.files.keys())) {
      if (path.startsWith(`slides/${id}/`)) this.files.delete(path);
    }
  }

  async reorderSlides(ids: string[]): Promise<SlideSummary[]> {
    const byId = new Map(this.project.slides.map((slide) => [slide.id, slide]));
    const slides = ids.map((id) => byId.get(id)).filter((slide): slide is SlideSummary => Boolean(slide));
    this.project = { ...this.project, manifest: { ...this.project.manifest, slides: ids }, slides };
    return structuredClone(slides);
  }
}

export const apiClient: ApiClient =
  import.meta.env.VITE_API_MODE === 'mock' ? new MockApiClient() : new HttpApiClient();
