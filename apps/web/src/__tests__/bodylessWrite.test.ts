import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';

// #89: the retry after a token refresh must not announce JSON and send nothing.
describe('a write with no body, retried after a token refresh', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    api.setAccessToken(null);
  });

  it.each(['post', 'delete'] as const)('%s sends an empty JSON object both times', async (method) => {
    const json = (status: number, data: unknown) => new Response(JSON.stringify({ data }), { status });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(401, null))
      .mockResolvedValueOnce(json(200, { accessToken: 'new' }))
      .mockResolvedValueOnce(json(200, {}));
    vi.stubGlobal('fetch', fetch);
    api.setAccessToken('old');

    await (method === 'post' ? api.post('/places/1/archive') : api.delete('/places/1'));

    for (const call of [0, 2]) {
      const init = fetch.mock.calls[call]![1] as RequestInit;
      expect(init.body).toBe('{}');
      expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
    }
  });
});
