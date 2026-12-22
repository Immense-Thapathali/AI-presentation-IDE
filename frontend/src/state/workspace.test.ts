import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from './workspace';
import { sha256Hex } from '../api/hash';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

describe('workspace store file editing', () => {
  beforeEach(() => {
    useWorkspaceStore.getState().reset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens a file, tracks dirty state, and saves with the read hash', async () => {
    const path = 'slides/001-title/slide.tex';
    const original = '\\begin{frame}\\end{frame}\n';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ path, content: original }))
      .mockResolvedValueOnce(jsonResponse({ path, written: true }));
    vi.stubGlobal('fetch', fetchMock);

    await useWorkspaceStore.getState().openFile(path);
    expect(useWorkspaceStore.getState().openFiles[0].dirty).toBe(false);

    useWorkspaceStore.getState().updateFileContent(path, original + '% edited\n');
    expect(useWorkspaceStore.getState().openFiles[0].dirty).toBe(true);

    await useWorkspaceStore.getState().saveFile(path);
    expect(useWorkspaceStore.getState().openFiles[0].dirty).toBe(false);
    expect(useWorkspaceStore.getState().conflict).toBeNull();

    const writeCall = fetchMock.mock.calls[1];
    const body = JSON.parse((writeCall[1] as RequestInit).body as string);
    expect(body.expectedHash).toBe(await sha256Hex(original));
  });

  it('surfaces a conflict when the file changed on disk since it was read', async () => {
    const path = 'slides/001-title/slide.tex';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ path, content: 'original\n' }))
      .mockResolvedValueOnce(jsonResponse(
        { error: { code: 'CONFLICT', message: 'The file changed since it was read.', details: { currentHash: 'xyz' } } },
        409,
      ));
    vi.stubGlobal('fetch', fetchMock);

    await useWorkspaceStore.getState().openFile(path);
    useWorkspaceStore.getState().updateFileContent(path, 'edited\n');
    await useWorkspaceStore.getState().saveFile(path);

    expect(useWorkspaceStore.getState().conflict).toEqual({ path, currentHash: 'xyz' });
    expect(useWorkspaceStore.getState().openFiles[0].dirty).toBe(true);
  });
});
