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
});
