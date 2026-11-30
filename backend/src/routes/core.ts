import bcrypt from 'bcryptjs';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { badRequest, notFound, unauthorized } from '../lib/errors.js';
import { COOKIE_NAME, requireAuth, signSession, validateBody } from '../middleware/index.js';
import { appSettingsSchema, deleteAllSchema, loginSchema, preferencesSchema, profileSchema, aiSettingsSchema } from '../schemas/index.js';
import { clearDemoData, loadDemoData } from '../services/jobs.js';
import { DEFAULT_CRITERIA, DEFAULT_PROMPTS, getAiSettings, getAppSettings, getPreferences, getProfile } from '../services/settings.js';

// ------------------------------------------------------------------ public
export const publicRouter = Router();

publicRouter.get('/health', async (_req, res) => {
  let db = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = true;
  } catch { /* reported below */ }
  res.status(db ? 200 : 503).json({ ok: db, db, engine: config().N8N_MODE, time: new Date().toISOString() });
});

const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many login attempts. Try again in a few minutes.' } } });

publicRouter.post('/auth/login', loginLimiter, validateBody(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  // Compare even when the user is missing to keep timing uniform.
  const ok = await bcrypt.compare(password, user?.passwordHash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidi');
  if (!user || !ok) throw unauthorized('Invalid email or password');
  res.cookie(COOKIE_NAME, signSession({ sub: user.id, email: user.email }), {
    httpOnly: true, sameSite: 'lax', secure: config().COOKIE_SECURE, maxAge: 7 * 86_400_000, path: '/',
  });
  res.json({ user: { id: user.id, email: user.email } });
});

publicRouter.post('/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ authenticated
export const coreRouter = Router();
coreRouter.use(requireAuth);

coreRouter.get('/auth/me', (req, res) => res.json({ user: { id: (req as any).user.sub, email: (req as any).user.email } }));

// Profile
coreRouter.get('/profile', async (_req, res) => res.json(await getProfile()));
coreRouter.put('/profile', validateBody(profileSchema), async (req, res) => {
  const { yearsExperience, ...rest } = req.body;
  const data = { ...rest, yearsExperience: yearsExperience ?? null };
  res.json(await prisma.candidateProfile.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data }));
});

// Preferences
coreRouter.get('/preferences', async (_req, res) => res.json(await getPreferences()));
coreRouter.put('/preferences', validateBody(preferencesSchema), async (req, res) => {
  const d = { ...req.body, minExperience: req.body.minExperience ?? null, maxExperience: req.body.maxExperience ?? null, minSalary: req.body.minSalary ?? null, maxSalary: req.body.maxSalary ?? null };
  res.json(await prisma.jobPreferences.upsert({ where: { id: 'default' }, create: { id: 'default', ...d }, update: d }));
});

// AI settings (matchScoreThreshold is stored once, in preferences.minMatchScore)
coreRouter.get('/ai-settings', async (_req, res) => {
  const [s, prefs] = await Promise.all([getAiSettings(), getPreferences()]);
  const { id: _i, updatedAt, ...rest } = s;
  res.json({ ...rest, matchScoreThreshold: prefs.minMatchScore, updatedAt, defaults: { prompts: DEFAULT_PROMPTS, criteria: DEFAULT_CRITERIA } });
});
coreRouter.put('/ai-settings', validateBody(aiSettingsSchema), async (req, res) => {
  const { matchScoreThreshold, ...data } = req.body;
  await prisma.$transaction([
    prisma.aiSettings.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data }),
    prisma.jobPreferences.upsert({ where: { id: 'default' }, create: { id: 'default', minMatchScore: matchScoreThreshold }, update: { minMatchScore: matchScoreThreshold } }),
  ]);
  res.json({ ok: true });
});

// App settings / data management
coreRouter.get('/settings', async (_req, res) => {
  const s = await getAppSettings();
  res.json({ ...s, demoDataAllowed: config().NODE_ENV !== 'production' || config().ALLOW_DEMO_DATA, demoJobCount: await prisma.job.count({ where: { isDemo: true } }), environment: config().NODE_ENV });
});
coreRouter.put('/settings', validateBody(appSettingsSchema), async (req, res) => {
  res.json(await prisma.appSettings.upsert({ where: { id: 'default' }, create: { id: 'default', ...req.body }, update: req.body }));
});

coreRouter.post('/settings/demo-data', async (_req, res) => {
  if (config().NODE_ENV === 'production' && !config().ALLOW_DEMO_DATA) throw badRequest('Demo data is disabled in production (set ALLOW_DEMO_DATA=true to override).');
  res.json(await loadDemoData());
});
coreRouter.delete('/settings/demo-data', async (_req, res) => res.json({ deleted: (await clearDemoData()).count }));

coreRouter.get('/settings/export', async (_req, res) => {
  const [profile, preferences, ai, automation, app, jobs, resumes, runs, sources] = await Promise.all([
    getProfile(), getPreferences(), getAiSettings(), prisma.automationSettings.findUnique({ where: { id: 'default' } }), getAppSettings(),
    prisma.job.findMany({ where: { isDemo: false }, include: { history: true } }),
    prisma.resume.findMany({ select: { id: true, name: true, fileName: true, text: true, isActive: true, createdAt: true } }),
    prisma.run.findMany({ include: { logs: true }, orderBy: { startedAt: 'desc' }, take: 200 }),
    prisma.sourceConfig.findMany(),
  ]);
  res.setHeader('Content-Disposition', `attachment; filename="jobpilot-export-${new Date().toISOString().slice(0, 10)}.json"`);
  // Credentials are intentionally never exported.
  res.json({ exportedAt: new Date().toISOString(), profile, preferences, aiSettings: ai, automation, appSettings: app, sources, resumes, jobs, runs });
});

coreRouter.post('/settings/delete-all', validateBody(deleteAllSchema), async (req, res) => {
  const tx = [
    prisma.jobStatusHistory.deleteMany(), prisma.job.deleteMany(), prisma.runLog.deleteMany(), prisma.run.deleteMany(), prisma.resume.deleteMany(),
    prisma.candidateProfile.deleteMany(), prisma.jobPreferences.deleteMany(), prisma.aiSettings.deleteMany(), prisma.automationSettings.deleteMany(),
    prisma.sourceConfig.deleteMany(), prisma.appSettings.deleteMany(),
  ];
  if (req.body.includeCredentials) tx.push(prisma.credential.deleteMany());
  await prisma.$transaction(tx as any);
  res.json({ ok: true, credentialsDeleted: !!req.body.includeCredentials });
});

coreRouter.get('/dashboard', async (req, res) => {
  const includeDemo = req.query.includeDemo === 'true';
  const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));
  const base = includeDemo ? {} : { isDemo: false };
  const prefs = await getPreferences();
  const since = new Date(Date.now() - days * 86_400_000);
  const [total, matching, shortlisted, applied, interviews, avg, recent, inRange, lastRun, demoCount] = await Promise.all([
    prisma.job.count({ where: base }),
    prisma.job.count({ where: { ...base, matchScore: { gte: prefs.minMatchScore } } }),
    prisma.job.count({ where: { ...base, status: 'SHORTLISTED' } }),
    prisma.job.count({ where: { ...base, OR: [{ status: { in: ['APPLIED', 'INTERVIEW', 'OFFER'] } }, { history: { some: { toStatus: 'APPLIED' } } }] } }),
    prisma.job.count({ where: { ...base, OR: [{ status: { in: ['INTERVIEW', 'OFFER'] } }, { history: { some: { toStatus: 'INTERVIEW' } } }] } }),
    prisma.job.aggregate({ where: { ...base, matchScore: { not: null } }, _avg: { matchScore: true } }),
    prisma.job.findMany({ where: base, orderBy: { discoveredAt: 'desc' }, take: 8, select: { id: true, title: true, company: true, location: true, matchScore: true, status: true, source: true, isDemo: true, discoveredAt: true, url: true } }),
    prisma.job.findMany({ where: { ...base, discoveredAt: { gte: since } }, select: { discoveredAt: true, matchScore: true } }),
    prisma.run.findFirst({ orderBy: { startedAt: 'desc' } }),
    prisma.job.count({ where: { isDemo: true } }),
  ]);
  const buckets = new Map<string, { date: string; discovered: number; matching: number }>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    buckets.set(d, { date: d, discovered: 0, matching: 0 });
  }
  for (const j of inRange) {
    const b = buckets.get(j.discoveredAt.toISOString().slice(0, 10));
    if (!b) continue;
    b.discovered++;
    if (j.matchScore != null && j.matchScore >= prefs.minMatchScore) b.matching++;
  }
  res.json({
    totals: { discovered: total, matching, shortlisted, applied, interviews, averageScore: avg._avg.matchScore == null ? null : Math.round(avg._avg.matchScore) },
    threshold: prefs.minMatchScore,
    recentJobs: recent,
    activity: [...buckets.values()],
    lastRun,
    demoCount,
  });
});

export { notFound };
