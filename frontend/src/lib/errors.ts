/** The one shape every failed request takes. No browser APIs here: the phone app uses this file too. */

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
