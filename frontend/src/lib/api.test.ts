import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, fieldError } from './api';

afterEach(() => vi.restoreAllMocks());

function respond(status: number, body: unknown) {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

describe('api client', () => {
  it('returns parsed JSON on success', async () => {
    respond(200, { ok: true });
    await expect(api.get('/health')).resolves.toEqual({ ok: true });
  });

  it('turns the API error shape into ApiError with field messages', async () => {
    respond(422, {
      detail: 'Check the highlighted fields.',
      code: 'invalid',
      fields: { email: 'Enter a valid email address.' },
    });
    const error = (await api.post('/auth/register', {}).catch((e) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(422);
    expect(fieldError(error, 'email')).toBe('Enter a valid email address.');
  });

  it('explains network failures in plain words', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const error = (await api.get('/me').catch((e) => e)) as ApiError;
    expect(error.code).toBe('network');
    expect(error.message).toMatch(/offline/);
  });
});
