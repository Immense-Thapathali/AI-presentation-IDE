import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { PdfSlide } from './PdfSlide';

const pdfjsMocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  getPage: vi.fn(),
  render: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: pdfjsMocks.getDocument,
}));

const originalGetContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext');

describe('PDF slide renderer', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    pdfjsMocks.render.mockReturnValue({ promise: Promise.resolve(), cancel: vi.fn() });
    pdfjsMocks.getPage.mockResolvedValue({
      getViewport: ({ scale }: { scale: number }) => ({ width: 800 * scale, height: 450 * scale }),
      render: pdfjsMocks.render,
    });
    pdfjsMocks.destroy.mockResolvedValue(undefined);
    pdfjsMocks.getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 2, getPage: pdfjsMocks.getPage }),
      destroy: pdfjsMocks.destroy,
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 800, 450));
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: vi.fn(() => ({})),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    if (originalGetContext) {
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', originalGetContext);
    } else {
      Reflect.deleteProperty(HTMLCanvasElement.prototype, 'getContext');
    }
  });

  it('renders the requested page into a canvas sized to the available space', async () => {
    render(<PdfSlide src="/artifacts/test/build/slide.pdf" pageNumber={2} title="Test slide" className="presenter-artifact" />);

    const canvas = screen.getByRole('img', { name: 'Test slide' });
    await waitFor(() => expect(canvas).toHaveAttribute('width', '800'));
    expect(canvas).toHaveAttribute('height', '450');
    expect(pdfjsMocks.getDocument).toHaveBeenCalledWith({ url: '/artifacts/test/build/slide.pdf' });
    expect(pdfjsMocks.getPage).toHaveBeenCalledWith(2);
    expect(pdfjsMocks.render).toHaveBeenCalledWith(expect.objectContaining({
      canvas,
      viewport: expect.objectContaining({ width: 800, height: 450 }),
    }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a readable error when the requested page is missing', async () => {
    pdfjsMocks.getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 1, getPage: pdfjsMocks.getPage }),
      destroy: pdfjsMocks.destroy,
    });
    render(<PdfSlide src="/artifacts/test/build/slide.pdf" pageNumber={2} title="Test slide" className="presenter-artifact" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('The built slide has only 1 page(s).');
  });
});
