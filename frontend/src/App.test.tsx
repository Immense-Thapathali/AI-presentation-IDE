import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { demoProject } from './api/mock-data';
import { useStudioStore } from './state/studio';

describe('workspace shell', () => {
  beforeEach(() => {
    useStudioStore.setState({ project: null, activeSlideId: null, backendError: null, loading: false });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('loads project metadata and shows the ordered slide list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(demoProject), { status: 200 })));
    render(<App />);
    expect(await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Magnetic flux/ })).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: 'Resize project sidebar' })).toBeInTheDocument();
  });

  it('shows a useful recovery state when the backend is offline', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    render(<App />);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Backend unavailable'));
    expect(screen.getByRole('button', { name: /Open demo project/ })).toBeInTheDocument();
  });

  it('opens slide creation and tracks source edits as unsaved', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/files/tree')) return new Response(JSON.stringify({ tree: { name: '.', path: '.', type: 'directory', children: [] } }), { status: 200 });
      if (url.includes('/api/files?path=')) return new Response(JSON.stringify({ path: 'slides/001-title/slide.tex', content: '\\begin{frame}\\end{frame}\n' }), { status: 200 });
      if (url.includes('/api/files') && init?.method === 'PUT') return new Response(JSON.stringify({ path: 'slides/001-title/slide.tex', written: true }), { status: 200 });
      return new Response(JSON.stringify(demoProject), { status: 200 });
    }));
    render(<App />);
    await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' });

    await userEvent.click(await screen.findByRole('button', { name: 'Add slide' }));
    expect(screen.getByRole('dialog', { name: 'Create slide' })).toBeInTheDocument();

    const source = await screen.findByRole('textbox', { name: 'Slide source' });
    await screen.findByDisplayValue(/begin\{frame\}/);
    await userEvent.clear(source);
    await userEvent.type(source, '\\begin{frame}Edited\\end{frame}');
    expect(screen.getByRole('button', { name: /Save/ })).toBeEnabled();
  });

  it('runs build all through the live API and reports the completed job', async () => {
    const queuedJob = {
      id: 'build-all-1',
      kind: 'build-all',
      slideId: null,
      quality: null,
      status: 'queued',
      progress: 0,
      startedAt: null,
      finishedAt: null,
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/builds') return new Response(JSON.stringify(queuedJob), { status: 202 });
      if (url === '/api/jobs/build-all-1') {
        return new Response(JSON.stringify({
          ...queuedJob,
          status: 'succeeded',
          progress: 1,
          finishedAt: new Date().toISOString(),
        }), { status: 200 });
      }
      if (url === '/api/files/tree') {
        return new Response(JSON.stringify({ tree: { name: '.', path: '.', type: 'directory', children: [] } }), { status: 200 });
      }
      if (url.startsWith('/api/files?path=')) {
        return new Response(JSON.stringify({
          path: 'slides/001-title/slide.tex',
          content: '\\begin{frame}\\end{frame}\n',
          expectedHash: 'hash',
        }), { status: 200 });
      }
      if (init?.method === 'POST') return new Response(JSON.stringify({ job: queuedJob }), { status: 202 });
      return new Response(JSON.stringify(demoProject), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' });

    await userEvent.click(screen.getByRole('button', { name: 'Build all' }));

    expect(await screen.findByText('Built all slides successfully.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/builds', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ scope: 'all', force: false }),
    }));
  });

  it('saves and builds the active slide, then refreshes its PDF preview', async () => {
    const queuedJob = {
      id: 'build-slide-1',
      kind: 'build-slide',
      slideId: '001-title',
      quality: null,
      status: 'queued',
      progress: 0,
      startedAt: null,
      finishedAt: null,
    };
    const builtProject = {
      ...demoProject,
      slides: demoProject.slides.map((slide) => slide.id === '001-title'
        ? { ...slide, status: 'ready' as const, pageCount: 1 }
        : slide),
    };
    const emptyTree = { name: '.', path: '.', type: 'directory', children: [] };
    const builtTree = {
      name: '.',
      path: '.',
      type: 'directory',
      children: [{
        name: 'slides',
        path: 'slides',
        type: 'directory',
        children: [{
          name: '001-title',
          path: 'slides/001-title',
          type: 'directory',
          children: [{
            name: 'build',
            path: 'slides/001-title/build',
            type: 'directory',
            children: [{
              name: 'slide.pdf',
              path: 'slides/001-title/build/slide.pdf',
              type: 'file',
            }],
          }],
        }],
      }],
    };
    const calls: string[] = [];
    let buildCompleted = false;
    let savedSource = '\\begin{frame}\\end{frame}\n';
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);
      if (url === '/api/builds') return new Response(JSON.stringify(queuedJob), { status: 202 });
      if (url === '/api/jobs/build-slide-1') {
        buildCompleted = true;
        return new Response(JSON.stringify({
          ...queuedJob,
          status: 'succeeded',
          progress: 1,
          finishedAt: new Date().toISOString(),
        }), { status: 200 });
      }
      if (url === '/api/files' && method === 'PUT') {
        savedSource = JSON.parse(String(init?.body)).content;
        return new Response(JSON.stringify({ path: 'slides/001-title/slide.tex', written: true }), { status: 200 });
      }
      if (url.startsWith('/api/files?path=')) {
        return new Response(JSON.stringify({
          path: 'slides/001-title/slide.tex',
          content: savedSource,
          expectedHash: 'source-hash',
        }), { status: 200 });
      }
      if (url === '/api/files/tree') {
        return new Response(JSON.stringify({ tree: buildCompleted ? builtTree : emptyTree }), { status: 200 });
      }
      if (url === '/api/project') {
        return new Response(JSON.stringify(buildCompleted ? builtProject : demoProject), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { message: `Unexpected request: ${url}` } }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' });

    const source = await screen.findByRole('textbox', { name: 'Slide source' });
    await userEvent.clear(source);
    await userEvent.type(source, '\\begin{frame}Updated\\end{frame}');
    await userEvent.click(screen.getByRole('button', { name: /Build slide/ }));

    expect(await screen.findByText('Built Electromagnetic Induction successfully.')).toBeInTheDocument();
    const writeIndex = calls.findIndex((call) => call.startsWith('PUT /api/files'));
    const buildIndex = calls.findIndex((call) => call.startsWith('POST /api/builds'));
    expect(writeIndex).toBeGreaterThanOrEqual(0);
    expect(buildIndex).toBeGreaterThan(writeIndex);
    expect(fetchMock).toHaveBeenCalledWith('/api/builds', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ scope: 'slide', slideId: '001-title', force: false }),
    }));
    expect(await screen.findByTitle('Built slide PDF')).toHaveAttribute(
      'src',
      expect.stringMatching(/^\/artifacts\/001-title\/build\/slide\.pdf\?v=\d+$/),
    );
  });

  it('opens the active video slide source from the output pane', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/files?path=')) {
        const path = new URL(url, 'http://localhost').searchParams.get('path') ?? '';
        const content = path.endsWith('.py')
          ? 'class CoilDemo(Scene):\n    pass\n'
          : path.endsWith('.json')
            ? '{"id":"004-coil-demo"}'
            : '\\begin{frame}\\end{frame}\n';
        return new Response(JSON.stringify({ path, content, expectedHash: 'source-hash' }), { status: 200 });
      }
      if (url === '/api/files/tree') {
        return new Response(JSON.stringify({ tree: { name: '.', path: '.', type: 'directory', children: [] } }), { status: 200 });
      }
      return new Response(JSON.stringify(demoProject), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' });
    await userEvent.click(screen.getByRole('button', { name: /Coil demonstration/ }));
    await screen.findByText('UTF-8 · Python');
    await userEvent.click(screen.getByRole('button', { name: /slide\.json/ }));
    await screen.findByDisplayValue('{"id":"004-coil-demo"}');

    await userEvent.click(screen.getByRole('button', { name: 'Go to source code' }));

    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('scene.py'))).toBe(true);
    const source = screen.getByRole('textbox', { name: 'Slide source' });
    await waitFor(() => expect(source).toHaveValue('class CoilDemo(Scene):\n    pass\n'));
    await waitFor(() => expect(source).toHaveFocus());
    expect(screen.getByText('UTF-8 · Python')).toBeInTheDocument();
  });
});
