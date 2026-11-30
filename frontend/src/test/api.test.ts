import { ApiError, applyFieldErrors, qs, request, setUnauthorizedHandler } from '../lib/api';

const mockFetch = (status: number, body: unknown) =>
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: status < 400, status, text: async () => JSON.stringify(body) }));

afterEach(() => vi.unstubAllGlobals());

describe('request', () => {
  it('returns parsed JSON and sends cookies', async () => {
    mockFetch(200, { a: 1 });
    expect(await request('GET', '/x')).toEqual({ a: 1 });
    expect((fetch as any).mock.calls[0][1].credentials).toBe('include');
  });
  it('throws typed ApiError with fields', async () => {
    mockFetch(400, { error: { code: 'VALIDATION_ERROR', message: 'Validation failed', fields: [{ path: 'dailyTime', message: 'bad' }] } });
    const e = await request('PUT', '/automation', {}).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.fields[0].path).toBe('dailyTime');
  });
  it('calls the unauthorized handler on 401', async () => {
    const h = vi.fn();
    setUnauthorizedHandler(h);
    mockFetch(401, { error: { code: 'UNAUTHORIZED', message: 'no' } });
    await request('GET', '/profile').catch(() => undefined);
    expect(h).toHaveBeenCalled();
  });
  it('does not trigger it for failed login', async () => {
    const h = vi.fn();
    setUnauthorizedHandler(h);
    mockFetch(401, { error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } });
    await request('POST', '/auth/login', {}).catch(() => undefined);
    expect(h).not.toHaveBeenCalled();
  });
  it('reports network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('failed')));
    await expect(request('GET', '/x')).rejects.toMatchObject({ code: 'NETWORK' });
  });
});

describe('helpers', () => {
  it('maps server field errors onto the form', () => {
    const setError = vi.fn();
    expect(applyFieldErrors(new ApiError(400, 'VALIDATION_ERROR', 'x', [{ path: 'a.b', message: 'm' }]), setError)).toBe(true);
    expect(setError).toHaveBeenCalledWith('a.b', { type: 'server', message: 'm' });
    expect(applyFieldErrors(new Error('x'), setError)).toBe(false);
  });
  it('qs drops empty values', () => expect(qs({ a: 1, b: '', c: undefined, d: false })).toBe('?a=1&d=false'));
});
