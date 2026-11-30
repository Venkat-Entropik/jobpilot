import { upstream } from './errors.js';

export interface FetchOpts {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  /** Human label used in error messages, e.g. "Remotive". */
  label?: string;
}

/** fetch wrapper with timeout, JSON handling and readable errors. Never logs headers (they may hold secrets). */
export async function fetchJson<T = any>(url: string, opts: FetchOpts = {}): Promise<T> {
  const label = opts.label ?? new URL(url).host;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
  try {
    const res = await fetch(url, {
      method: opts.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...opts.headers,
      },
      body: opts.body !== undefined ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      let detail = text.slice(0, 300);
      try {
        const j = JSON.parse(text);
        detail = j?.error?.message ?? j?.message ?? j?.error ?? detail;
        if (typeof detail !== 'string') detail = JSON.stringify(detail);
      } catch {
        /* keep raw text */
      }
      const hint =
        res.status === 401 || res.status === 403
          ? ' (check the API key / credentials)'
          : res.status === 429
            ? ' (rate limited — try again later)'
            : '';
      throw upstream(`${label} responded ${res.status}${hint}: ${detail}`);
    }
    return (text ? JSON.parse(text) : {}) as T;
  } catch (e: any) {
    if (e?.name === 'AbortError') throw upstream(`${label} timed out`);
    if (e?.status) throw e;
    if (e instanceof SyntaxError) throw upstream(`${label} returned invalid JSON`);
    throw upstream(`Could not reach ${label}: ${e?.cause?.code ?? e?.message ?? e}`);
  } finally {
    clearTimeout(timer);
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry helper driven by the user's automation settings. */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: { attempts: number; backoffMs: number; onRetry?: (err: unknown, attempt: number) => void },
): Promise<T> {
  let last: unknown;
  const total = Math.max(1, opts.attempts + 1);
  for (let i = 0; i < total; i++) {
    try {
      return await fn(i);
    } catch (e: any) {
      last = e;
      // Don't retry auth/validation-type failures.
      if (/responded (400|401|403|404)\b/.test(String(e?.message))) break;
      if (i < total - 1) {
        opts.onRetry?.(e, i + 1);
        await sleep(opts.backoffMs * 2 ** i);
      }
    }
  }
  throw last;
}
