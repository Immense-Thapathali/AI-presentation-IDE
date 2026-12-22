import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { demoProject } from './api/mock-data';
import { useStudioStore } from './state/studio';
import { useWorkspaceStore } from './state/workspace';

describe('workspace shell', () => {
  beforeEach(() => {
    useStudioStore.setState({ project: null, activeSlideId: null, backendError: null, loading: false });
    useWorkspaceStore.getState().reset();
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

  it('clicking a problem opens its file and jumps to the reported line', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/project')) {
        return new Response(JSON.stringify(demoProject), { status: 200 });
      }
      if (url.includes('/api/files/tree')) {
        return new Response(JSON.stringify({ tree: { name: 'root', path: '', type: 'directory', children: [] } }), { status: 200 });
      }
      if (url.includes('/api/files')) {
        return new Response(JSON.stringify({ path: 'slides/002-magnetic-flux/slide.tex', content: 'line one\nline two\nline three\n' }), { status: 200 });
      }
      if (url.includes('/api/jobs')) {
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      }
      if (url.includes('/api/diagnostics')) {
        return new Response(JSON.stringify({ diagnostics: [] }), { status: 200 });
      }
      if (url.includes('/api/health')) {
        return new Response(JSON.stringify({ builderMode: 'mock', builderModeReason: 'test', tools: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }));
    render(<App />);
    expect(await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' })).toBeInTheDocument();

    useWorkspaceStore.getState().setDiagnostics([
      { id: 'diag-1', severity: 'error', source: 'latex', message: 'Undefined control sequence', slideId: '002-magnetic-flux', file: 'slide.tex', line: 2, column: 3 },
    ]);

    await user.click(screen.getByRole('tab', { name: /Problems/ }));
    await user.click(screen.getByText('Undefined control sequence'));

    await waitFor(() => {
      expect(useStudioStore.getState().activeSlideId).toBe('002-magnetic-flux');
      expect(useWorkspaceStore.getState().activeFilePath).toBe('slides/002-magnetic-flux/slide.tex');
    });
    await waitFor(() => {
      expect(screen.getAllByRole('tab').some((tab) => tab.textContent?.includes('slide.tex'))).toBe(true);
    });
  });

  it('opens the pre-flight dialog from the Present button, F5 and the command palette', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(demoProject), { status: 200 })));
    render(<App />);
    expect(await screen.findByText('Electromagnetic Induction', { selector: '.project-title strong' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Present/ }));
    expect(await screen.findByRole('dialog', { name: 'Pre-flight check' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pre-flight check' })).not.toBeInTheDocument());

    await user.keyboard('{F5}');
    expect(await screen.findByRole('dialog', { name: 'Pre-flight check' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));

    await user.keyboard('{Meta>}k{/Meta}');
    await user.click(screen.getByRole('option', { name: /Present/ }));
    expect(await screen.findByRole('dialog', { name: 'Pre-flight check' })).toBeInTheDocument();
  });
});

