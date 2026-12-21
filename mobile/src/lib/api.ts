/**
 * The same API as the web app. Signing in sets an HttpOnly cookie, which iOS and Android keep in their own
 * store and send back by themselves: the session never passes through this code.
 */
import { ApiError, parseError } from '@web/lib/errors';
import { SERVER, USER_AGENT } from './server';

export { ApiError, errorMessage, fieldError, generalError } from '@web/lib/errors';

const API = `${SERVER}/api/v1`;
const TIMEOUT = 30_000;
const UPLOAD_TIMEOUT = 120_000;

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

let onSignedOut: (() => void) | null = null;

export function setSignedOutHandler(fn: () => void) {
  onSignedOut = fn;
}

async function send(method: Method, path: string, body?: object, signal?: AbortSignal): Promise<Response> {
  const form = body instanceof FormData;
  const controller = new AbortController();
  let late = false;
  const timer = setTimeout(
    () => {
      late = true;
      controller.abort();
    },
    form ? UPLOAD_TIMEOUT : TIMEOUT,
  );
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel);

  let res: Response;
  try {
    res = await fetch(API + path, {
      method,
      credentials: 'include',
      headers: { ...USER_AGENT, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? (form ? body : JSON.stringify(body)) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw late
      ? new ApiError(0, 'The server took too long to answer. Try again.', 'timeout')
      : new ApiError(0, 'You appear to be offline. Check your connection and try again.', 'network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) onSignedOut?.();
    throw await parseError(res);
  }
  return res;
}

async function request<T>(method: Method, path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const res = await send(method, path, body, signal);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal),
  post: <T>(path: string, body: object = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: object) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: object) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
  bytes: async (path: string) => new Uint8Array(await (await send('GET', path)).arrayBuffer()),
};
