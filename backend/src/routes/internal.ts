import { Router } from 'express';
import { z } from 'zod';
import { requireInternal, validateBody } from '../middleware/index.js';
import { beginRun, failRun, fetchSourceForRun, finishRun, log, scoreJobsForRun } from '../services/pipeline.js';

/** Endpoints called by the n8n workflow. Authenticated with X-Internal-Token. */
export const internalRouter = Router();
internalRouter.use(requireInternal);

internalRouter.post('/runs/:id/start', async (req, res) => res.json(await beginRun(String(req.params.id))));

internalRouter.post('/runs/:id/sources/:key/fetch', async (req, res) => res.json(await fetchSourceForRun(String(req.params.id), String(req.params.key))));

internalRouter.post('/runs/:id/score', validateBody(z.object({ jobIds: z.array(z.string().max(40)).max(100) })), async (req, res) =>
  res.json(await scoreJobsForRun(String(req.params.id), req.body.jobIds)),
);

internalRouter.post('/runs/:id/finish', validateBody(z.object({ errors: z.array(z.string().max(1000)).max(50).optional() }).default({})), async (req, res) => {
  const run = await finishRun(String(req.params.id), req.body.errors);
  res.json({ id: run.id, status: run.status });
});

internalRouter.post('/runs/:id/fail', validateBody(z.object({ error: z.string().max(2000) })), async (req, res) => {
  await failRun(String(req.params.id), req.body.error);
  res.json({ ok: true });
});

internalRouter.post('/runs/:id/log', validateBody(z.object({ level: z.enum(['DEBUG', 'INFO', 'WARN', 'ERROR']), message: z.string().max(2000) })), async (req, res) => {
  await log(String(req.params.id), req.body.level, req.body.message, 'n8n');
  res.json({ ok: true });
});
