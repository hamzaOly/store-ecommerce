import { ApiError, authApi, cartApi } from './api';

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('error responses', () => {
  it('ends the body of a 401 and reads it as signed out', async () => {
    const res = reply(401, { error: 'not_signed_in' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res));
    expect(await authApi.session()).toBeNull();
    expect(res.bodyUsed).toBe(true);
  });

  it('ends the body of a 500 and still throws its status', async () => {
    const res = reply(500, { error: 'internal' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res));
    const error = await cartApi.get().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(500);
    expect(res.bodyUsed).toBe(true);
  });

  it('keeps the body of a good response readable', async () => {
    const cart = { lines: [], subtotalFils: 0, itemCount: 0 };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, cart)));
    expect(await cartApi.get()).toEqual(cart);
  });
});
