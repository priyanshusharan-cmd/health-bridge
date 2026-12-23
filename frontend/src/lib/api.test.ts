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

describe('files', () => {
  it('fetches a file with the sign-in cookie', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Haemoglobin 13.2'));
    const file = await api.file('/records/r1/file');
    expect(await file.text()).toBe('Haemoglobin 13.2');
    expect(fetched).toHaveBeenCalledWith(
      '/api/v1/records/r1/file',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('reports a refusal like any other request', async () => {
    respond(404, { detail: 'Record not found.', code: 'not_found' });
    await expect(api.file('/records/r2/file')).rejects.toThrow('Record not found.');
  });
});
