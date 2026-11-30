import { Router } from 'express';
import multer from 'multer';
import { prisma } from '../db.js';
import { badRequest, errMsg, notFound } from '../lib/errors.js';
import { line } from '../schemas/common.js';
import { requireAuth, validateBody } from '../middleware/index.js';
import {
  automationSchema, credentialValuesSchema, jobListQuery, jobNotesSchema, jobStatusSchema, resumePatchSchema, resumeTextSchema, sourcePatchSchema,
} from '../schemas/index.js';
import { CREDENTIAL_DEFS, deleteCredentials, describeCredential, getCredentials, recordTest, saveCredentials } from '../services/credentials.js';
import { appendJobsToSheet, testAnthropic, testOpenAI, testSheets, testTelegram } from '../services/integrations/index.js';
import { changeJobStatus } from '../services/jobs.js';
import { n8nStatus, syncWorkflow } from '../services/n8n.js';
import { regenerateCoverLetter, rescoreJob, sheetRow, startRun } from '../services/pipeline.js';
import { extractResumeText } from '../services/resumeParser.js';
import { getAutomation, getPreferences } from '../services/settings.js';
import { ADAPTERS } from '../services/sources/adapters.js';
import { cleanText } from '../lib/sanitize.js';
import type { Prisma } from '@prisma/client';

export const resourcesRouter = Router();
resourcesRouter.use(requireAuth);

// ------------------------------------------------------------------ resumes
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const resumeListSelect = { id: true, name: true, fileName: true, mimeType: true, sizeBytes: true, isActive: true, createdAt: true, updatedAt: true } as const;

resourcesRouter.get('/resumes', async (_req, res) => res.json(await prisma.resume.findMany({ select: { ...resumeListSelect, text: true }, orderBy: { updatedAt: 'desc' } })));

async function activateIfFirst(id: string) {
  if ((await prisma.resume.count({ where: { isActive: true } })) === 0) await prisma.resume.update({ where: { id }, data: { isActive: true } });
}

resourcesRouter.post('/resumes', upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Attach a PDF or DOCX file in the "file" field.');
  const { text } = await extractResumeText(req.file.buffer, req.file.mimetype);
  const name = line(120).parse(req.body?.name || req.file.originalname.replace(/\.[^.]+$/, '')) || 'Resume';
  const created = await prisma.resume.create({
    data: { name, fileName: line(200).parse(req.file.originalname), mimeType: req.file.mimetype, sizeBytes: req.file.size, fileData: new Uint8Array(req.file.buffer), text },
    select: { ...resumeListSelect, text: true },
  });
  await activateIfFirst(created.id);
  res.status(201).json({ ...created, extractedChars: text.length });
});

resourcesRouter.post('/resumes/text', validateBody(resumeTextSchema), async (req, res) => {
  const created = await prisma.resume.create({ data: req.body, select: { ...resumeListSelect, text: true } });
  await activateIfFirst(created.id);
  res.status(201).json(created);
});

resourcesRouter.patch('/resumes/:id', validateBody(resumePatchSchema), async (req, res) => {
  const id = String(req.params.id);
  if (req.body.isActive) await prisma.resume.updateMany({ where: { id: { not: id } }, data: { isActive: false } });
  res.json(await prisma.resume.update({ where: { id }, data: req.body, select: { ...resumeListSelect, text: true } }));
});

resourcesRouter.delete('/resumes/:id', async (req, res) => {
  const id = String(req.params.id);
  const r = await prisma.resume.delete({ where: { id } });
  if (r.isActive) {
    const next = await prisma.resume.findFirst({ orderBy: { updatedAt: 'desc' } });
    if (next) await prisma.resume.update({ where: { id: next.id }, data: { isActive: true } });
  }
  res.json({ ok: true });
});

resourcesRouter.get('/resumes/:id/download', async (req, res) => {
  const r = await prisma.resume.findUnique({ where: { id: String(req.params.id) } });
  if (!r?.fileData) throw notFound('No original file stored for this resume');
  res.setHeader('Content-Type', r.mimeType ?? 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(r.fileName ?? 'resume')}"`);
  res.send(Buffer.from(r.fileData));
});

// ------------------------------------------------------------------ sources
async function describeSource(key: string) {
  const a = ADAPTERS[key];
  const cfg = await prisma.sourceConfig.findUnique({ where: { key } });
  const cred = a.credentialKey ? await describeCredential(a.credentialKey) : null;
  return {
    key, label: a.label, description: a.description, homepage: a.homepage,
    requiresCredentials: !!a.credentialKey,
    credential: cred,
    settingFields: a.settingFields,
    enabled: cfg?.enabled ?? false,
    settings: (cfg?.settings as Record<string, string>) ?? {},
    lastAttemptAt: cfg?.lastAttemptAt ?? null,
    lastSuccessAt: cfg?.lastSuccessAt ?? null,
    lastFetchCount: cfg?.lastFetchCount ?? null,
    lastError: cfg?.lastError ?? null,
    lastErrorAt: cfg?.lastErrorAt ?? null,
  };
}

resourcesRouter.get('/sources', async (_req, res) => res.json(await Promise.all(Object.keys(ADAPTERS).map(describeSource))));

resourcesRouter.patch('/sources/:key', validateBody(sourcePatchSchema), async (req, res) => {
  const key = String(req.params.key);
  const a = ADAPTERS[key];
  if (!a) throw notFound('Unknown source');
  if (req.body.enabled && a.credentialKey && !(await getCredentials(a.credentialKey))) throw badRequest(`Add ${a.label} credentials before enabling this source.`);
  await prisma.sourceConfig.upsert({
    where: { key },
    create: { key, enabled: !!req.body.enabled, settings: req.body.settings ?? {} },
    update: { ...(req.body.enabled !== undefined ? { enabled: req.body.enabled } : {}), ...(req.body.settings ? { settings: req.body.settings } : {}) },
  });
  res.json(await describeSource(key));
});

async function testSource(key: string): Promise<string> {
  const a = ADAPTERS[key];
  if (!a) throw notFound('Unknown source');
  const cfg = await prisma.sourceConfig.findUnique({ where: { key } });
  let creds: Record<string, string> = {};
  if (a.credentialKey) {
    const c = await getCredentials(a.credentialKey);
    if (!c) throw badRequest(`${a.label} credentials are not configured`);
    creds = c;
  }
  const prefs = await getPreferences();
  try {
    const jobs = await a.search({ titles: prefs.titles.slice(0, 1).length ? prefs.titles.slice(0, 1) : ['developer'], keywords: [], locations: [], limit: 3, creds, settings: (cfg?.settings as Record<string, string>) ?? {} });
    await prisma.sourceConfig.upsert({ where: { key }, create: { key, lastSuccessAt: new Date(), lastAttemptAt: new Date(), lastFetchCount: jobs.length }, update: { lastSuccessAt: new Date(), lastAttemptAt: new Date(), lastFetchCount: jobs.length, lastError: null, lastErrorAt: null } });
    return `Connection OK — API returned ${jobs.length} listing(s)`;
  } catch (e) {
    await prisma.sourceConfig.upsert({ where: { key }, create: { key, lastError: errMsg(e).slice(0, 500), lastErrorAt: new Date(), lastAttemptAt: new Date() }, update: { lastError: errMsg(e).slice(0, 500), lastErrorAt: new Date(), lastAttemptAt: new Date() } });
    throw e;
  }
}

resourcesRouter.post('/sources/:key/test', async (req, res) => {
  const message = await testSource(String(req.params.key));
  res.json({ ok: true, message });
});

// ------------------------------------------------------------------ credentials / integrations
const INTEGRATIONS: Record<string, { description: string; test: () => Promise<string> }> = {
  openai: { description: 'GPT models for job scoring, cover letters and recruiter messages.', test: testOpenAI },
  anthropic: { description: 'Claude models — alternative AI provider for scoring and writing.', test: testAnthropic },
  google_sheets: { description: 'Append matching jobs to a Google Sheet automatically.', test: testSheets },
  telegram: { description: 'Get a Telegram message after each run with your top matches.', test: testTelegram },
};

resourcesRouter.get('/integrations', async (_req, res) =>
  res.json(await Promise.all(Object.entries(INTEGRATIONS).map(async ([key, i]) => ({ ...(await describeCredential(key)), description: i.description })))),
);

function assertKey(key: string) {
  if (!CREDENTIAL_DEFS[key]) throw notFound('Unknown credential');
  return key;
}

resourcesRouter.put('/credentials/:key', validateBody(credentialValuesSchema), async (req, res) => {
  const key = assertKey(String(req.params.key));
  const values: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.body.values as Record<string, string>)) values[k] = k === 'serviceAccountJson' ? v : cleanText(v);
  await saveCredentials(key, values);
  res.json(await describeCredential(key)); // masked only
});

resourcesRouter.delete('/credentials/:key', async (req, res) => {
  const key = assertKey(String(req.params.key));
  await deleteCredentials(key);
  if (key.startsWith('source_')) await prisma.sourceConfig.updateMany({ where: { key: key.replace('source_', '') }, data: { enabled: false } });
  res.json({ ok: true });
});

resourcesRouter.post('/credentials/:key/test', async (req, res) => {
  const key = assertKey(String(req.params.key));
  try {
    const message = key.startsWith('source_') ? await testSource(key.replace('source_', '')) : await INTEGRATIONS[key].test();
    await recordTest(key, true, message);
    res.json({ ok: true, message });
  } catch (e) {
    await recordTest(key, false, errMsg(e));
    throw e;
  }
});

resourcesRouter.post('/integrations/google_sheets/sync', async (_req, res) => {
  const prefs = await getPreferences();
  const jobs = await prisma.job.findMany({ where: { isDemo: false, sheetsSyncedAt: null, matchScore: { gte: prefs.minMatchScore } }, orderBy: { matchScore: 'desc' }, take: 500 });
  await appendJobsToSheet(jobs.map(sheetRow));
  await prisma.job.updateMany({ where: { id: { in: jobs.map((j) => j.id) } }, data: { sheetsSyncedAt: new Date() } });
  res.json({ synced: jobs.length });
});

// ------------------------------------------------------------------ jobs
resourcesRouter.get('/jobs', async (req, res) => {
  const q = jobListQuery.parse(req.query);
  const where: Prisma.JobWhereInput = {
    ...(q.includeDemo === 'true' ? {} : { isDemo: false }),
    ...(q.status ? { status: q.status } : {}),
    ...(q.source ? { source: q.source } : {}),
    ...(q.workMode ? { workMode: q.workMode } : {}),
    ...(q.minScore != null ? { matchScore: { gte: q.minScore } } : {}),
    ...(q.search ? { OR: [{ title: { contains: q.search, mode: 'insensitive' } }, { company: { contains: q.search, mode: 'insensitive' } }, { location: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }] } : {}),
  };
  const orderBy: Prisma.JobOrderByWithRelationInput[] =
    q.sort === 'score' ? [{ matchScore: { sort: 'desc', nulls: 'last' } }, { discoveredAt: 'desc' }]
    : q.sort === 'salary' ? [{ salaryMax: { sort: 'desc', nulls: 'last' } }]
    : [{ discoveredAt: 'desc' }];
  const [total, items, sources] = await Promise.all([
    prisma.job.count({ where }),
    prisma.job.findMany({ where, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize, omit: { description: true, coverLetter: true, recruiterMessage: true } }),
    prisma.job.findMany({ distinct: ['source'], select: { source: true } }),
  ]);
  res.json({ items, total, page: q.page, pageSize: q.pageSize, sources: sources.map((s) => s.source) });
});

resourcesRouter.get('/jobs/:id', async (req, res) => {
  const job = await prisma.job.findUnique({ where: { id: String(req.params.id) }, include: { history: { orderBy: { createdAt: 'desc' } } } });
  if (!job) throw notFound('Job not found');
  res.json(job);
});
resourcesRouter.patch('/jobs/:id/status', validateBody(jobStatusSchema), async (req, res) =>
  res.json(await changeJobStatus(String(req.params.id), req.body.status, req.body.note)),
);
resourcesRouter.patch('/jobs/:id/notes', validateBody(jobNotesSchema), async (req, res) =>
  res.json(await prisma.job.update({ where: { id: String(req.params.id) }, data: { notes: req.body.notes } })),
);
const withHistory = (id: string) => prisma.job.findUniqueOrThrow({ where: { id }, include: { history: { orderBy: { createdAt: 'desc' } } } });
resourcesRouter.post('/jobs/:id/cover-letter', async (req, res) => {
  await regenerateCoverLetter(String(req.params.id));
  res.json(await withHistory(String(req.params.id)));
});
resourcesRouter.post('/jobs/:id/rescore', async (req, res) => {
  await rescoreJob(String(req.params.id));
  res.json(await withHistory(String(req.params.id)));
});

// Kanban data: every job that has left DISCOVERED, plus the 100 best-scoring discovered jobs.
const kanbanSelect = { id: true, title: true, company: true, location: true, matchScore: true, status: true, isDemo: true, url: true, updatedAt: true, discoveredAt: true } as const;
resourcesRouter.get('/applications', async (req, res) => {
  const demo = req.query.includeDemo === 'true' ? {} : { isDemo: false };
  const [active, discovered] = await Promise.all([
    prisma.job.findMany({ where: { ...demo, status: { not: 'DISCOVERED' } }, orderBy: { updatedAt: 'desc' }, take: 500, select: kanbanSelect }),
    prisma.job.findMany({ where: { ...demo, status: 'DISCOVERED' }, orderBy: [{ matchScore: { sort: 'desc', nulls: 'last' } }, { discoveredAt: 'desc' }], take: 100, select: kanbanSelect }),
  ]);
  const columns: Record<string, typeof active> = { DISCOVERED: discovered, SHORTLISTED: [], APPLIED: [], INTERVIEW: [], OFFER: [], REJECTED: [] };
  for (const j of active) columns[j.status].push(j);
  res.json(columns);
});

// ------------------------------------------------------------------ automation
resourcesRouter.get('/automation', async (_req, res) => {
  const { id: _id, ...a } = await getAutomation();
  res.json(a);
});
resourcesRouter.put('/automation', validateBody(automationSchema), async (req, res) => {
  const cur = await getAutomation();
  // Changing the schedule re-arms today's run.
  const rearm = cur.dailyTime !== req.body.dailyTime || cur.timezone !== req.body.timezone || (!cur.enabled && req.body.enabled);
  const { id: _id, ...saved } = await prisma.automationSettings.update({ where: { id: 'default' }, data: { ...req.body, ...(rearm ? { lastScheduledDate: null } : {}) } });
  res.json(saved);
});
resourcesRouter.get('/automation/n8n', async (_req, res) => res.json(await n8nStatus()));
resourcesRouter.post('/automation/n8n/sync', async (_req, res) => res.json(await syncWorkflow()));
resourcesRouter.post('/automation/run', async (_req, res) => res.status(202).json(await startRun('MANUAL')));

resourcesRouter.get('/runs', async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const [total, items] = await Promise.all([
    prisma.run.count(),
    prisma.run.findMany({ orderBy: { startedAt: 'desc' }, skip: (page - 1) * 20, take: 20 }),
  ]);
  res.json({ items, total, page, pageSize: 20 });
});
resourcesRouter.get('/runs/:id', async (req, res) => {
  const run = await prisma.run.findUnique({ where: { id: String(req.params.id) }, include: { logs: { orderBy: { id: 'desc' }, take: 1000 } } });
  if (!run) throw notFound('Run not found');
  res.json({ ...run, logs: run.logs.reverse() }); // newest 1000, oldest first
});
resourcesRouter.get('/logs', async (req, res) => {
  const level = ['DEBUG', 'INFO', 'WARN', 'ERROR'].includes(String(req.query.level)) ? (String(req.query.level) as any) : undefined;
  res.json(await prisma.runLog.findMany({ where: level ? { level: level === 'WARN' ? { in: ['WARN', 'ERROR'] } : level } : {}, orderBy: { id: 'desc' }, take: 200 }));
});
