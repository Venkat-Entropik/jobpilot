import type { UseFormSetError, FieldValues, Path } from 'react-hook-form';

export interface FieldIssue { path: string; message: string }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: FieldIssue[] = []) {
    super(message);
    this.name = 'ApiError';
  }
}

let onUnauthorized: (() => void) | undefined;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

export async function request<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers: body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check that the backend is running.');
  }
  const text = await res.text();
  let data: any = undefined;
  try { data = text ? JSON.parse(text) : undefined; } catch { /* non-JSON */ }
  if (!res.ok) {
    const e = data?.error;
    if (res.status === 401 && !path.startsWith('/auth/login')) onUnauthorized?.();
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? `Request failed (${res.status})`, e?.fields ?? []);
  }
  return data as T;
}

export const get = <T = any>(p: string) => request<T>('GET', p);
export const post = <T = any>(p: string, b?: unknown) => request<T>('POST', p, b ?? {});
export const put = <T = any>(p: string, b?: unknown) => request<T>('PUT', p, b);
export const patch = <T = any>(p: string, b?: unknown) => request<T>('PATCH', p, b);
export const del = <T = any>(p: string) => request<T>('DELETE', p);

/** Map backend validation issues onto react-hook-form fields. Returns true if any field was mapped. */
export function applyFieldErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>): boolean {
  if (!(err instanceof ApiError) || !err.fields.length) return false;
  for (const f of err.fields) setError((f.path || 'root') as Path<T>, { type: 'server', message: f.message });
  return true;
}

export const qs = (o: Record<string, string | number | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
