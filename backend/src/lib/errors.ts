export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
    public code?: string,
  ) {
    super(message);
  }
}

export const badRequest = (m: string, d?: unknown) => new HttpError(400, m, d, 'BAD_REQUEST');
export const unauthorized = (m = 'Authentication required') => new HttpError(401, m, undefined, 'UNAUTHORIZED');
export const notFound = (m = 'Not found') => new HttpError(404, m, undefined, 'NOT_FOUND');
export const conflict = (m: string) => new HttpError(409, m, undefined, 'CONFLICT');
export const upstream = (m: string, d?: unknown) => new HttpError(502, m, d, 'UPSTREAM_ERROR');

/** Convert any thrown value to a short, user-safe message. */
export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
