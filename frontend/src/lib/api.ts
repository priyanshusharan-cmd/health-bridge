/** Thin fetch wrapper for the HealthBridge API: JSON in, JSON out, one error shape. */

import { ApiError, parseError } from './errors';

export { ApiError, errorMessage, fieldError, generalError, parseError } from './errors';

/** Where the API is when it does not share the website's address. The build sets it. */
export const API_SITE: string = import.meta.env.VITE_API_URL ?? '';
export const API = `${API_SITE}/api/v1`;

const FILE_TIMEOUT = 120_000;

type Body = object | FormData | undefined;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: Body;
  signal?: AbortSignal;
  timeoutMs?: number;
}

let onUnauthenticated: (() => void) | null = null;
let onTwoStepNeeded: (() => void) | null = null;

export function setUnauthenticatedHandler(fn: () => void) {
  onUnauthenticated = fn;
}

export function setTwoStepHandler(fn: () => void) {
  onTwoStepNeeded = fn;
}

async function send(path: string, opts: RequestOptions): Promise<Response> {
  const { method = 'GET', body, signal, timeoutMs = 30_000 } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), timeoutMs);
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', onAbort);
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(API + path, {
      method,
      credentials: 'include',
      headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    const timedOut =
      controller.signal.reason instanceof DOMException && controller.signal.reason.name === 'TimeoutError';
    throw new ApiError(
      0,
      timedOut
        ? 'The server took too long to answer. Try again.'
        : 'You appear to be offline. Check your connection and try again.',
      timedOut ? 'timeout' : 'network',
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
  if (!res.ok) {
    const error = await parseError(res);
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthenticated?.();
    if (error.code === 'two_step_setup') onTwoStepNeeded?.();
    throw error;
  }
  return res;
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await send(path, opts);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body?: Body) => request<T>(path, { method: 'POST', body: body ?? {} }),
  put: <T>(path: string, body: Body) => request<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body: Body) => request<T>(path, { method: 'PATCH', body }),
  del: <T>(path: string, body?: Body) => request<T>(path, { method: 'DELETE', body }),
  upload: <T>(path: string, form: FormData) =>
    request<T>(path, { method: 'POST', body: form, timeoutMs: FILE_TIMEOUT }),
  file: async (path: string, signal?: AbortSignal) => (await send(path, { signal, timeoutMs: FILE_TIMEOUT })).blob(),
};
