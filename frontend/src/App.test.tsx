import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { demoProject } from './api/mock-data';
import { useStudioStore } from './state/studio';

vi.mock('./ui/PdfSlide', async () => {
  const { createElement } = await import('react');
  return {
    PdfSlide: ({
      className,
      src,
      pageNumber,
      title,
    }: {
      className: string;
      src: string;
      pageNumber: number;
      title: string;
    }) => createElement('div', {
      className,
      role: 'img',
      'aria-label': title,
      'data-src': src,
      'data-page': pageNumber,
    }),
  };
});

describe('workspace shell', () => {
  beforeEach(() => {
    useStudioStore.setState({ project: null, activeSlideId: null, backendError: null, loading: false, theme: 'system' });
    window.history.pushState({}, '', '/');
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

  it('resizes the console with the keyboard and hides and restores it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(demoProject), { status: 200 })));
    render(<App />);
    await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' });

    const separator = screen.getByRole('separator', { name: 'Resize console panel' });
    const workArea = separator.closest('.work-area');
    if (!workArea) throw new Error('Workspace output area was not rendered.');
    vi.spyOn(workArea, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      right: 600,
      top: 0,
      bottom: 768,
      width: 600,
      height: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    Object.defineProperty(separator, 'setPointerCapture', { value: vi.fn() });
    fireEvent.pointerDown(separator, { pointerId: 1, clientY: 600 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientY: 560 });
    expect(separator).toHaveAttribute('aria-valuenow', '208');

    separator.focus();
    await userEvent.keyboard('{ArrowUp}');
    expect(separator).toHaveAttribute('aria-valuenow', '224');

    await userEvent.click(screen.getByRole('button', { name: 'Hide console' }));
    expect(screen.queryByRole('separator', { name: 'Resize console panel' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show console' }));
    expect(screen.getByRole('separator', { name: 'Resize console panel' })).toHaveAttribute(
      'aria-valuenow',
      '224',
    );
  });

  it('keeps browser chrome colors in sync with the selected workspace theme', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(demoProject), { status: 200 })));
    const themeColorMeta = document.createElement('meta');
    themeColorMeta.name = 'theme-color';
    document.head.append(themeColorMeta);
    useStudioStore.setState({ theme: 'light' });
    render(<App />);
    await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' });

    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(themeColorMeta).toHaveAttribute('content', '#F5F5F1');

    useStudioStore.setState({ theme: 'dark' });
    await waitFor(() => {
      expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
      expect(themeColorMeta).toHaveAttribute('content', '#141614');
    });
    themeColorMeta.remove();
  });

  it('shows a useful recovery state when the backend is offline', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    render(<App />);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Backend unavailable'));
    expect(screen.getByRole('button', { name: /Open demo project/ })).toBeInTheDocument();
  });

  it('opens a newly created project in the workspace from the welcome screen', async () => {
    const createdProject = {
      ...demoProject,
      manifest: { ...demoProject.manifest, title: 'Created lecture', slides: [] },
      slides: [],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/project/create') {
        expect(JSON.parse(String(init?.body))).toEqual({
          path: './test-paper-os-project',
          title: 'Created lecture',
        });
        return new Response(JSON.stringify(createdProject), { status: 201 });
      }
      if (url === '/api/files/tree') {
        return new Response(JSON.stringify({ tree: { name: '.', path: '.', type: 'directory', children: [] } }), { status: 200 });
      }
      return new Response(JSON.stringify(demoProject), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' });

    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Welcome screen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create a project' }));
    await userEvent.clear(screen.getByLabelText('Project name'));
    await userEvent.type(screen.getByLabelText('Project name'), 'Created lecture');
    await userEvent.clear(screen.getByLabelText('Folder path'));
    await userEvent.type(screen.getByLabelText('Folder path'), './test-paper-os-project');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));

    expect(await screen.findByText('Created lecture', { selector: '.project-title strong' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Build it/ })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/project/create', expect.objectContaining({ method: 'POST' }));
  });

  it('opens slide creation without opening the source editor', async () => {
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
    expect(screen.queryByRole('textbox', { name: 'Slide source' })).not.toBeInTheDocument();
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

    await userEvent.click(screen.getByRole('button', { name: 'Go to source code' }));
    await screen.findByRole('dialog', { name: 'slides/001-title/slide.tex' });
    const source = await screen.findByRole('textbox', { name: 'Slide source' });
    await userEvent.clear(source);
    await userEvent.paste('\\begin{frame}Updated\\end{frame}');
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    await userEvent.click(screen.getByRole('button', { name: /Build slide/ }));

    expect(await screen.findByText('Built Electromagnetic Induction successfully.')).toBeInTheDocument();
    expect(savedSource).toBe('\\begin{frame}Updated\\end{frame}');
    const writeIndex = calls.findIndex((call) => call.startsWith('PUT /api/files'));
    const buildIndex = calls.findIndex((call) => call.startsWith('POST /api/builds'));
    expect(writeIndex).toBeGreaterThanOrEqual(0);
    expect(buildIndex).toBeGreaterThan(writeIndex);
    expect(fetchMock).toHaveBeenCalledWith('/api/builds', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ scope: 'slide', slideId: '001-title', force: false }),
    }));
    expect(await screen.findByRole('img', { name: 'Built slide output' })).toHaveAttribute(
      'data-src',
      '/artifacts/001-title/build/slide.pdf',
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
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Coil demonstration/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Go to source code' }));
    await screen.findByRole('dialog', { name: 'slides/004-coil-demo/scene.py' });
    await screen.findByText('UTF-8 · Python');
    const sceneSource = await screen.findByRole('textbox', { name: 'Slide source' });
    await waitFor(() => expect(sceneSource).toHaveValue('class CoilDemo(Scene):\n    pass\n'));
    await userEvent.click(screen.getByRole('tab', { name: /slide\.json/ }));
    await screen.findByDisplayValue('{"id":"004-coil-demo"}');

    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    await userEvent.click(screen.getByRole('button', { name: 'Go to source code' }));

    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('scene.py'))).toBe(true);
    const source = screen.getByRole('textbox', { name: 'Slide source' });
    await screen.findByRole('dialog', { name: 'slides/004-coil-demo/scene.py' });
    await waitFor(() => expect(source).toHaveValue('class CoilDemo(Scene):\n    pass\n'));
    await waitFor(() => expect(source).toHaveFocus());
    expect(screen.getByText('UTF-8 · Python')).toBeInTheDocument();
  });

  it('presents built slides with keyboard navigation and exits on Escape', async () => {
    const presenterProject = {
      ...demoProject,
      slides: demoProject.slides.map((slide) => slide.id === '001-title'
        ? { ...slide, pageCount: 2 }
        : slide),
    };
    const tree = {
      name: '.',
      path: '.',
      type: 'directory' as const,
      children: [{
        name: 'slides',
        path: 'slides',
        type: 'directory' as const,
        children: ['001-title', '002-magnetic-flux'].map((id) => ({
          name: id,
          path: `slides/${id}`,
          type: 'directory' as const,
          children: [{
            name: 'build',
            path: `slides/${id}/build`,
            type: 'directory' as const,
            children: [{
              name: 'slide.pdf',
              path: `slides/${id}/build/slide.pdf`,
              type: 'file' as const,
            }],
          }],
        })),
      }],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/files/tree') return new Response(JSON.stringify({ tree }), { status: 200 });
      return new Response(JSON.stringify(presenterProject), { status: 200 });
    }));
    render(<App />);
    await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' });
    expect(screen.queryByLabelText('Presenter mode')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Present' }));
    expect(await screen.findByRole('img', { name: 'Presentation slide: Electromagnetic Induction' })).toHaveAttribute(
      'data-src',
      '/artifacts/001-title/build/slide.pdf',
    );
    expect(screen.getByText('1 / 7')).toBeInTheDocument();
    await waitFor(() => {
      expect(document.head.querySelector('link[rel="prefetch"][href="/artifacts/002-magnetic-flux/build/slide.pdf"]')).not.toBeNull();
    });

    await userEvent.keyboard('{ArrowRight}');
    expect(await screen.findByRole('img', { name: 'Presentation slide: Electromagnetic Induction' })).toHaveAttribute(
      'data-page',
      '2',
    );
    expect(screen.getByText('2 / 7')).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    expect(await screen.findByRole('img', { name: 'Presentation slide: Magnetic flux' })).toBeInTheDocument();
    expect(screen.getByText('3 / 7')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('button', { name: 'Go to source code' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Presenter mode')).not.toBeInTheDocument();
  });

  it('keeps the workspace video preview small and renders verified video in Presenter at high quality', async () => {
    const videoProject = {
      ...demoProject,
      slides: demoProject.slides.map((slide) => slide.id === '004-coil-demo'
        ? { ...slide, status: 'ready' as const, verified: false }
        : slide),
    };
    const makeTree = (files: string[]) => ({
      name: '.',
      path: '.',
      type: 'directory',
      children: [{
        name: 'slides',
        path: 'slides',
        type: 'directory',
        children: [{
          name: '004-coil-demo',
          path: 'slides/004-coil-demo',
          type: 'directory',
          children: [{
            name: 'build',
            path: 'slides/004-coil-demo/build',
            type: 'directory',
            children: files.map((name) => ({
              name,
              path: `slides/004-coil-demo/build/${name}`,
              type: 'file',
            })),
          }],
        }],
      }],
    });
    const highQualityJob = {
      id: 'render-high-1',
      kind: 'render-video',
      slideId: '004-coil-demo',
      quality: 'high',
      status: 'succeeded',
      progress: 1,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    };
    let verified = false;
    let rendered = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/project') {
        const slides = videoProject.slides.map((slide) => slide.id === '004-coil-demo'
          ? { ...slide, verified }
          : slide);
        return new Response(JSON.stringify({ ...videoProject, slides }), { status: 200 });
      }
      if (url === '/api/files/tree') {
        const files = rendered
          ? ['scene.low.mp4', 'scene.high.mp4', 'poster.png']
          : ['scene.low.mp4', 'poster.png'];
        return new Response(JSON.stringify({ tree: makeTree(files) }), { status: 200 });
      }
      if (url === '/api/videos/004-coil-demo/verify') {
        expect(JSON.parse(String(init?.body))).toEqual({ verified: true });
        verified = true;
        return new Response(JSON.stringify({ ...videoProject.slides[3], verified: true }), { status: 200 });
      }
      if (url === '/api/videos/004-coil-demo/render') {
        expect(JSON.parse(String(init?.body))).toEqual({ quality: 'high' });
        rendered = true;
        return new Response(JSON.stringify(highQualityJob), { status: 202 });
      }
      return new Response(JSON.stringify({ error: { message: `Unexpected request: ${url}` } }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' });

    await userEvent.click(screen.getByRole('button', { name: /Coil demonstration/ }));
    await waitFor(() => expect(document.querySelector('.preview-video')).toHaveAttribute(
      'src',
      '/artifacts/004-coil-demo/build/scene.low.mp4',
    ));
    await userEvent.click(screen.getByRole('button', { name: 'Verify for 4K Presenter' }));
    await userEvent.click(screen.getByRole('button', { name: 'I reviewed this source' }));
    await userEvent.click(screen.getByRole('button', { name: 'Present' }));

    await waitFor(() => {
      expect(document.querySelector('.presenter-video')).toHaveAttribute(
        'src',
        '/artifacts/004-coil-demo/build/scene.high.mp4',
      );
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/videos/004-coil-demo/render',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ quality: 'high' }) }),
    );
  });
});
