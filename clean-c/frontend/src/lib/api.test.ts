import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch } from './api';

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('never sends an Authorization header, even if a stale token is in storage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('localStorage', {
      getItem: vi.fn().mockReturnValue('stale-token'),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    });

    await apiFetch('/api/v1/auth/me');

    const [, init] = fetchMock.mock.calls[0];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('always sends credentials so cookie sessions work', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/api/v1/customer/orders');

    expect(fetchMock.mock.calls[0][1].credentials).toBe('include');
  });

  it('throws an ApiError carrying status, code, and message on failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: 'UNSUPPORTED_SERVICE_AREA', message: 'Not served' } },
          400,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const error: unknown = await apiFetch('/api/v1/customer/addresses').catch(
      (err) => err,
    );

    expect(error).toBeInstanceOf(ApiError);
    if (!(error instanceof ApiError)) {
      throw new Error('Expected an ApiError');
    }
    expect(error.status).toBe(400);
    expect(error.code).toBe('UNSUPPORTED_SERVICE_AREA');
    expect(error.message).toBe('Not served');
  });
});
