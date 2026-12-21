/** Thin fetch wrapper for the HealthBridge API: JSON in, JSON out, one error shape. */

export const API = '/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;

  constructor(status: number, message: string, code = 'error', fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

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

export async function parseError(res: Response): Promise<ApiError> {
  let data: { detail?: unknown; code?: string; fields?: Record<string, string> } = {};
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  const fallback =
    res.status >= 500
      ? 'Something went wrong on our side. Try again in a moment.'
      : res.status === 404
        ? 'That could not be found.'
        : 'That did not work. Check and try again.';
  const message = typeof data.detail === 'string' ? data.detail : fallback;
  return new ApiError(res.status, message, data.code ?? 'error', data.fields ?? {});
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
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
      credentials: 'same-origin',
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
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body?: Body) => request<T>(path, { method: 'POST', body: body ?? {} }),
  put: <T>(path: string, body: Body) => request<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body: Body) => request<T>(path, { method: 'PATCH', body }),
  del: <T>(path: string, body?: Body) => request<T>(path, { method: 'DELETE', body }),
  upload: <T>(path: string, form: FormData) => request<T>(path, { method: 'POST', body: form, timeoutMs: 120_000 }),
};

export function fieldError(error: unknown, field: string): string | undefined {
  return error instanceof ApiError ? error.fields[field] : undefined;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.name !== 'AbortError') return 'Something went wrong. Try again.';
  return '';
}

/** Errors that belong to a field are shown there; anything else goes above the form. */
export function generalError(error: unknown): string | undefined {
  return error && !(error instanceof ApiError && Object.keys(error.fields).length) ? errorMessage(error) : undefined;
}
