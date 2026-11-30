import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  candidateProfile: { upsert: vi.fn() },
  credential: { findUnique: vi.fn(), upsert: vi.fn() },
  $queryRaw: vi.fn(),
}));
vi.mock('../src/db.js', () => ({ prisma: prismaMock }));

import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { signSession } from '../src/middleware/index.js';

const app = createApp();
const token = signSession({ sub: 'u1', email: 'admin@example.com' });

beforeEach(() => vi.clearAllMocks());

describe('API security', () => {
  it('health is public', async () => {
    prismaMock.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
  });

  it('health reports DB outage', async () => {
    prismaMock.$queryRaw.mockRejectedValue(new Error('down'));
    expect((await request(app).get('/api/health')).status).toBe(503);
  });

  it('requires authentication for data routes', async () => {
    for (const p of ['/api/profile', '/api/preferences', '/api/jobs', '/api/integrations', '/api/dashboard']) {
      const r = await request(app).get(p);
      expect(r.status, p).toBe(401);
      expect(r.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('rejects the internal API without the shared token', async () => {
    expect((await request(app).post('/internal/runs/x/start')).status).toBe(401);
    expect((await request(app).post('/internal/runs/x/start').set('x-internal-token', 'wrong')).status).toBe(401);
    // a user session is NOT enough for internal routes
    expect((await request(app).post('/internal/runs/x/start').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  it('login validates input and rejects bad credentials', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: 'nope' })).status).toBe(400);
    prismaMock.user.findUnique.mockResolvedValue(null);
    const r = await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'x' });
    expect(r.status).toBe(401);
  });

  it('login sets an httpOnly cookie and does not return the token in the body', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'admin@example.com', passwordHash: await bcrypt.hash('pw-123456', 4) });
    const r = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'pw-123456' });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toMatch(/eyJ/);
    const cookie = String(r.headers['set-cookie']);
    expect(cookie).toMatch(/jp_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('blocks cross-origin writes (CSRF)', async () => {
    const r = await request(app).post('/api/auth/logout').set('Origin', 'https://evil.example');
    expect(r.status).toBe(403);
  });

  it('serves authenticated requests', async () => {
    prismaMock.candidateProfile.upsert.mockResolvedValue({ id: 'default', fullName: 'Ada' });
    const r = await request(app).get('/api/profile').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(r.body.fullName).toBe('Ada');
  });

  it('returns field-level validation errors', async () => {
    const r = await request(app).put('/api/profile').set('Authorization', `Bearer ${token}`).send({ email: 'bad' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
    expect(r.body.error.fields.length).toBeGreaterThan(0);
  });

  it('never returns stored secrets from credential endpoints', async () => {
    const { encryptJson } = await import('../src/lib/crypto.js');
    prismaMock.credential.findUnique.mockResolvedValue({
      key: 'openai', payload: encryptJson({ apiKey: 'sk-super-secret-9999' }), hints: { apiKey: '••••9999' },
      lastTestedAt: null, lastTestOk: null, lastTestMessage: null, updatedAt: new Date(),
    });
    const r = await request(app).get('/api/integrations').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('sk-super-secret');
    expect(r.body.find((i: any) => i.key === 'openai').secretHints.apiKey).toBe('••••9999');
  });

  it('unknown routes return a JSON 404', async () => {
    const r = await request(app).get('/api/nope').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('NOT_FOUND');
  });
});
