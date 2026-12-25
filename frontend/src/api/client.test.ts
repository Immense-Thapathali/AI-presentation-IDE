import { describe, expect, it, vi } from 'vitest';
import { HttpApiClient, MockApiClient } from './client';
import { demoProject } from './mock-data';

describe('API clients', () => {
  it('returns an isolated demo snapshot from the mock client', async () => {
    const client = new MockApiClient();
    const first = await client.getProject();
    first.slides.pop();
    expect((await client.getProject()).slides).toHaveLength(demoProject.slides.length);
  });

  it('opens the requested project through the HTTP contract', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(demoProject), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new HttpApiClient('http://localhost:4317');

    await client.openProject('./fixtures/demo-lecture');

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:4317/api/project/open', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ path: './fixtures/demo-lecture' }),
    }));
  });

  it('starts a build-all job and fetches its latest state', async () => {
    const job = {
      id: 'build-1',
      kind: 'build-all',
      slideId: null,
      quality: null,
      status: 'queued',
      progress: 0,
      startedAt: null,
      finishedAt: null,
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(job), { status: 202 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...job, status: 'succeeded', progress: 1 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new HttpApiClient('http://localhost:4317');

    expect(await client.buildAll()).toEqual(job);
    expect(await client.getJob('build-1')).toMatchObject({ status: 'succeeded', progress: 1 });
    expect(fetchMock).toHaveBeenNthCalledWith(1, 'http://localhost:4317/api/builds', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ scope: 'all', force: false }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'http://localhost:4317/api/jobs/build-1', expect.any(Object));
  });

  it('starts a single-slide build through the build API', async () => {
    const job = {
      id: 'build-slide-1',
      kind: 'build-slide',
      slideId: '003-faradays-law',
      quality: null,
      status: 'queued',
      progress: 0,
      startedAt: null,
      finishedAt: null,
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(job), { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new HttpApiClient('http://localhost:4317');

    expect(await client.buildSlide('003-faradays-law')).toEqual(job);
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:4317/api/builds', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ scope: 'slide', slideId: '003-faradays-law', force: false }),
    }));
  });

  it('provides a retryable message when the backend cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(new HttpApiClient().getProject()).rejects.toThrow(/backend could not be reached/i);
  });
});
