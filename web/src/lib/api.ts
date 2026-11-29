export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
    public retryable = false,
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export async function api<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(method === 'POST' ? { 'x-pw-demo': '1' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : method === 'POST' ? '{}' : undefined,
    });
  } catch {
    throw new ApiError('NETWORK', 0, "Can't reach the demo server.", true);
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    throw new ApiError('BAD_RESPONSE', res.status, 'The demo server sent an unreadable reply.', true);
  }
  if (!res.ok) {
    const e = (json as { error?: { code: string; message: string; retryable: boolean; details?: Record<string, unknown> } })?.error;
    throw new ApiError(e?.code ?? 'UNKNOWN', res.status, e?.message ?? 'Something went wrong.', e?.retryable ?? false, e?.details ?? {});
  }
  return json as T;
}

export const get = <T,>(p: string) => api<T>('GET', p);
export const post = <T,>(p: string, b?: unknown) => api<T>('POST', p, b ?? {});

export function newKey(prefix: string) {
  const r = crypto.getRandomValues(new Uint8Array(12));
  return `${prefix}-${Array.from(r, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
