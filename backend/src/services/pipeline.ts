import type { Prisma, Run, RunTrigger } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { badRequest, conflict, errMsg, notFound } from '../lib/errors.js';
import { withRetry } from '../lib/http.js';
import { rejectReason } from './filters.js';
import { getCredentials } from './credentials.js';
import { appendJobsToSheet, sendTelegram } from './integrations/index.js';
import { aiScore, generateCoverLetter, generateRecruiterMessage, heuristicScore, type ScoreContext } from './ai/scoring.js';
import { triggerWorkflow } from './n8n.js';
import { getActiveResumeText, getAiSettings, getAutomation, getPreferences, getProfile } from './settings.js';
import { ADAPTERS } from './sources/adapters.js';
import { extractExperience } from './sources/normalize.js';

export interface RunStats {
  fetched: number;
  new: number;
  filtered: number;
  duplicates: number;
  scored: number;
  matched: number;
  errors: number;
  sources: Record<string, { fetched: number; new: number; error?: string }>;
}
const emptyStats = (): RunStats => ({ fetched: 0, new: 0, filtered: 0, duplicates: 0, scored: 0, matched: 0, errors: 0, sources: {} });

export async function log(runId: string, level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR', message: string, source?: string) {
  await prisma.runLog.create({ data: { runId, level, message: message.slice(0, 2000), source } }).catch(() => undefined);
}

async function updateStats(runId: string, fn: (s: RunStats) => void): Promise<RunStats> {
  return prisma.$transaction(async (tx) => {
    const run = await tx.run.findUnique({ where: { id: runId } });
    if (!run) throw notFound('Run not found');
    const s = { ...emptyStats(), ...(run.stats as object) } as RunStats;
    fn(s);
    await tx.run.update({ where: { id: runId }, data: { stats: s as unknown as Prisma.InputJsonValue } });
    return s;
  });
}

// ---------------------------------------------------------------- preflight & start
export async function preflight(): Promise<string[]> {
  const problems: string[] = [];
  const enabled = await prisma.sourceConfig.findMany({ where: { enabled: true } });
  if (!enabled.length) problems.push('No job source is enabled. Enable at least one under Job Sources.');
  const prefs = await getPreferences();
  if (!prefs.titles.length && !prefs.keywords.length) problems.push('Add at least one job title or keyword under Job Preferences.');
  return problems;
}

async function expireStaleRuns() {
  const cutoff = new Date(Date.now() - 60 * 60_000);
  const stale = await prisma.run.findMany({ where: { status: { in: ['QUEUED', 'RUNNING'] }, startedAt: { lt: cutoff } } });
  for (const r of stale) await failRun(r.id, 'Run timed out after 60 minutes without finishing.');
}

export async function startRun(trigger: RunTrigger): Promise<Run> {
  await expireStaleRuns();
  const active = await prisma.run.findFirst({ where: { status: { in: ['QUEUED', 'RUNNING'] } } });
  if (active) throw conflict('A run is already in progress. Wait for it to finish.');
  const problems = await preflight();
  if (problems.length) throw badRequest(problems.join(' '), problems);

  const engine = config().N8N_MODE;
  const run = await prisma.run.create({ data: { trigger, engine, stats: emptyStats() as unknown as Prisma.InputJsonValue } });
  await log(run.id, 'INFO', `Run created (${trigger.toLowerCase()}, engine=${engine})`);

  if (engine === 'local') {
    setImmediate(() => void runLocal(run.id).catch((e) => failRun(run.id, errMsg(e))));
    return run;
  }
  try {
    const { executionId } = await triggerWorkflow(run.id, trigger);
    await log(run.id, 'INFO', `n8n workflow triggered${executionId ? ` (execution ${executionId})` : ''}`);
    return prisma.run.update({ where: { id: run.id }, data: { n8nExecutionId: executionId } });
  } catch (e) {
    await failRun(run.id, errMsg(e));
    throw e;
  }
}

/** n8n step 1 — returns everything the workflow needs. Nothing configurable lives in n8n. */
export async function beginRun(runId: string) {
  const run = await prisma.run.findUnique({ where: { id: runId } });
  if (!run) throw notFound('Run not found');
  if (run.status === 'QUEUED') await prisma.run.update({ where: { id: runId }, data: { status: 'RUNNING' } });
  const [sources, automation] = await Promise.all([prisma.sourceConfig.findMany({ where: { enabled: true } }), getAutomation()]);
  const keys = sources.map((s) => s.key).filter((k) => ADAPTERS[k]);
  await log(runId, 'INFO', `Run started: ${keys.length} source(s) [${keys.join(', ')}], max ${automation.maxJobsPerRun} new jobs`);
  return {
    runId,
    sources: keys,
    batchSize: 5,
    maxJobsPerRun: automation.maxJobsPerRun,
    retryAttempts: automation.retryAttempts,
  };
}

// ---------------------------------------------------------------- fetch
export async function fetchSourceForRun(runId: string, key: string) {
  const adapter = ADAPTERS[key];
  if (!adapter) throw badRequest(`Unknown source "${key}"`);
  const [prefs, automation] = await Promise.all([getPreferences(), getAutomation()]);
  const cfg = await prisma.sourceConfig.findUnique({ where: { key } });
  const now = new Date();
  await prisma.sourceConfig.upsert({ where: { key }, create: { key, lastAttemptAt: now }, update: { lastAttemptAt: now } });

  const fail = async (message: string) => {
    await prisma.sourceConfig.update({ where: { key }, data: { lastError: message.slice(0, 500), lastErrorAt: new Date() } });
    await log(runId, 'ERROR', message, key);
    await updateStats(runId, (s) => {
      s.errors++;
      s.sources[key] = { fetched: 0, new: 0, error: message.slice(0, 300) };
    });
    return { key, ok: false as const, error: message, jobIds: [] as string[] };
  };

  let creds: Record<string, string> = {};
  if (adapter.credentialKey) {
    const c = await getCredentials(adapter.credentialKey);
    if (!c) return fail(`${adapter.label}: credentials are not configured`);
    creds = c;
  }

  const run = await prisma.run.findUniqueOrThrow({ where: { id: runId } });
  const stats = { ...emptyStats(), ...(run.stats as object) } as RunStats;
  const remaining = automation.maxJobsPerRun - stats.new;
  if (remaining <= 0) {
    await log(runId, 'INFO', `Skipped ${adapter.label}: max jobs per run (${automation.maxJobsPerRun}) reached`, key);
    return { key, ok: true as const, fetched: 0, inserted: 0, jobIds: [] as string[], skipped: true };
  }

  let raw;
  try {
    raw = await withRetry(
      () =>
        adapter.search({
          titles: prefs.titles,
          keywords: [...prefs.keywords, ...prefs.skills.slice(0, 3)],
          locations: prefs.locations,
          limit: Math.min(50, Math.max(10, automation.maxJobsPerRun)),
          creds,
          settings: (cfg?.settings as Record<string, string>) ?? {},
        }),
      {
        attempts: automation.retryAttempts,
        backoffMs: automation.retryBackoffSeconds * 1000,
        onRetry: (e, n) => void log(runId, 'WARN', `${adapter.label} failed (${errMsg(e)}); retry ${n}/${automation.retryAttempts}`, key),
      },
    );
  } catch (e) {
    return fail(`${adapter.label}: ${errMsg(e)}`);
  }

  // hard filters
  const passed = [];
  let filtered = 0;
  for (const j of raw) {
    const exp = extractExperience(j.description);
    const reason = rejectReason({ ...j, experienceMin: exp.min }, prefs);
    if (reason) filtered++;
    else passed.push({ ...j, experienceMin: exp.min, experienceMax: exp.max });
  }

  // de-duplicate (same source+id, or same company+title from any source)
  const ids = passed.map((j) => j.externalId);
  const known = await prisma.job.findMany({
    where: { OR: [{ source: key, externalId: { in: ids } }, { discoveredAt: { gt: new Date(Date.now() - 120 * 86_400_000) } }] },
    select: { source: true, externalId: true, title: true, company: true },
    take: 20_000,
  });
  const seen = new Set(known.map((k) => `${k.source}:${k.externalId}`));
  const seenTitle = new Set(known.map((k) => `${k.company}|${k.title}`.toLowerCase()));
  const fresh = [];
  let duplicates = 0;
  for (const j of passed) {
    const tk = `${j.company}|${j.title}`.toLowerCase();
    if (seen.has(`${key}:${j.externalId}`) || seenTitle.has(tk)) {
      duplicates++;
      continue;
    }
    seenTitle.add(tk);
    seen.add(`${key}:${j.externalId}`);
    fresh.push(j);
  }

  const toInsert = fresh.slice(0, remaining);
  const jobIds: string[] = [];
  for (const j of toInsert) {
    const created = await prisma.job.create({
      data: {
        source: key,
        externalId: j.externalId,
        title: j.title,
        company: j.company,
        location: j.location,
        workMode: j.workMode,
        employmentType: j.employmentType,
        description: j.description,
        url: j.url,
        salaryMin: j.salaryMin,
        salaryMax: j.salaryMax,
        salaryCurrency: j.salaryCurrency,
        experienceMin: j.experienceMin,
        experienceMax: j.experienceMax,
        postedAt: j.postedAt,
        tags: j.tags ?? [],
        runId,
        history: { create: { toStatus: 'DISCOVERED', actor: 'system' } },
      },
      select: { id: true },
    });
    jobIds.push(created.id);
  }

  await prisma.sourceConfig.update({ where: { key }, data: { lastSuccessAt: new Date(), lastFetchCount: raw.length, lastError: null, lastErrorAt: null } });
  await updateStats(runId, (s) => {
    s.fetched += raw.length;
    s.new += jobIds.length;
    s.filtered += filtered;
    s.duplicates += duplicates;
    s.sources[key] = { fetched: raw.length, new: jobIds.length };
  });
  await log(runId, 'INFO', `${adapter.label}: fetched ${raw.length}, filtered out ${filtered}, duplicates ${duplicates}, new ${jobIds.length}`, key);
  return { key, ok: true as const, fetched: raw.length, inserted: jobIds.length, jobIds };
}

// ---------------------------------------------------------------- scoring
export async function loadScoreContext(): Promise<ScoreContext> {
  const [profile, prefs, ai, resumeText] = await Promise.all([getProfile(), getPreferences(), getAiSettings(), getActiveResumeText()]);
  return { profile, prefs, ai, resumeText };
}

export async function scoreJobsForRun(runId: string, jobIds: string[]) {
  const ctx = await loadScoreContext();
  const threshold = (await getPreferences()).minMatchScore;
  const automation = await getAutomation();
  const aiConfigured = !!(await prisma.credential.findUnique({ where: { key: ctx.ai.provider }, select: { key: true } }));
  if (!aiConfigured && jobIds.length) {
    await log(runId, 'WARN', `${ctx.ai.provider} is not connected — using keyword heuristic scoring and skipping cover letters.`);
  }
  let scored = 0, matched = 0, failed = 0;
  for (const id of jobIds) {
    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) continue;
    try {
      const r = aiConfigured
        ? await withRetry(() => aiScore(job, ctx), {
            attempts: automation.retryAttempts,
            backoffMs: automation.retryBackoffSeconds * 1000,
            onRetry: (e, n) => void log(runId, 'WARN', `Scoring "${job.title}" failed (${errMsg(e)}); retry ${n}`),
          })
        : heuristicScore(job, ctx);
      let updated = await prisma.job.update({
        where: { id },
        data: {
          matchScore: r.score,
          scoreBreakdown: r.breakdown,
          matchedSkills: r.matchedSkills,
          missingSkills: r.missingSkills,
          matchReason: r.reason,
          scoredBy: r.scoredBy,
          scoredAt: new Date(),
        },
      });
      scored++;
      if (r.score >= threshold) {
        matched++;
        if (aiConfigured) {
          try {
            const cover = await generateCoverLetter(updated, ctx);
            const msg = ctx.ai.recruiterMessageEnabled ? await generateRecruiterMessage(updated, ctx) : undefined;
            updated = await prisma.job.update({ where: { id }, data: { coverLetter: cover, recruiterMessage: msg, coverLetterAt: new Date() } });
          } catch (e) {
            await log(runId, 'WARN', `Cover letter for "${job.title}" failed: ${errMsg(e)}`);
          }
        }
      }
    } catch (e) {
      failed++;
      await log(runId, 'ERROR', `Scoring failed for "${job.title}" at ${job.company}: ${errMsg(e)}`);
    }
  }
  await updateStats(runId, (s) => {
    s.scored += scored;
    s.matched += matched;
    s.errors += failed;
  });
  await log(runId, 'INFO', `Scored ${scored} job(s), ${matched} at or above ${threshold}%${failed ? `, ${failed} failed` : ''}`);
  return { scored, matched, failed };
}

// ---------------------------------------------------------------- finish / fail
export async function finishRun(runId: string, stepErrors: string[] = []) {
  let run = await prisma.run.findUnique({ where: { id: runId } });
  if (!run) throw notFound('Run not found');
  if (run.finishedAt) return run;
  // Transport-level failures reported by the n8n workflow itself.
  for (const e of stepErrors) await log(runId, 'ERROR', `n8n step failed: ${e}`, 'n8n');
  if (stepErrors.length) {
    await updateStats(runId, (s) => {
      s.errors += stepErrors.length;
    });
    run = await prisma.run.findUniqueOrThrow({ where: { id: runId } });
  }
  const stats = { ...emptyStats(), ...(run.stats as object) } as RunStats;
  const srcs = Object.values(stats.sources);
  const failedSources = srcs.filter((s) => s.error).length;
  let status: 'SUCCEEDED' | 'PARTIAL' | 'FAILED' = 'SUCCEEDED';
  let error: string | undefined;
  if (srcs.length > 0 && failedSources === srcs.length) {
    status = 'FAILED';
    error = 'All job sources failed. See the logs for details.';
  } else if (failedSources > 0 || stats.errors > 0) status = 'PARTIAL';

  await notify(runId, stats, status);
  const done = await prisma.run.update({ where: { id: runId }, data: { status, error, finishedAt: new Date() } });
  await log(runId, status === 'FAILED' ? 'ERROR' : 'INFO', `Run ${status.toLowerCase()}: ${stats.new} new, ${stats.matched} matching, ${stats.errors} error(s)`);
  return done;
}

async function notify(runId: string, stats: RunStats, status: string) {
  const prefs = await getPreferences();
  const matches = await prisma.job.findMany({
    where: { runId, isDemo: false, matchScore: { gte: prefs.minMatchScore } },
    orderBy: { matchScore: 'desc' },
    take: 50,
  });
  if (await prisma.credential.findUnique({ where: { key: 'telegram' }, select: { key: true } })) {
    try {
      const top = matches.slice(0, 5).map((j) => `• ${j.matchScore}% ${j.title} @ ${j.company}\n  ${j.url}`).join('\n');
      await sendTelegram(`JobPilot run ${status.toLowerCase()}\nNew: ${stats.new} · Matching: ${matches.length} · Errors: ${stats.errors}${top ? `\n\nTop matches:\n${top}` : ''}`);
      await log(runId, 'INFO', 'Telegram notification sent');
    } catch (e) {
      await log(runId, 'WARN', `Telegram notification failed: ${errMsg(e)}`);
    }
  }
  if (matches.length && (await prisma.credential.findUnique({ where: { key: 'google_sheets' }, select: { key: true } }))) {
    try {
      const unsynced = matches.filter((j) => !j.sheetsSyncedAt);
      await appendJobsToSheet(unsynced.map(sheetRow));
      await prisma.job.updateMany({ where: { id: { in: unsynced.map((j) => j.id) } }, data: { sheetsSyncedAt: new Date() } });
      await log(runId, 'INFO', `Google Sheets: appended ${unsynced.length} row(s)`);
    } catch (e) {
      await log(runId, 'WARN', `Google Sheets sync failed: ${errMsg(e)}`);
    }
  }
}

export const sheetRow = (j: { discoveredAt: Date; title: string; company: string; location: string | null; matchScore: number | null; status: string; salaryMin: number | null; salaryMax: number | null; url: string }) => [
  j.discoveredAt.toISOString().slice(0, 10), j.title, j.company, j.location ?? '', j.matchScore ?? '', j.status,
  j.salaryMin ? `${j.salaryMin}${j.salaryMax ? `-${j.salaryMax}` : ''}` : '', j.url,
];

export async function failRun(runId: string, error: string) {
  const run = await prisma.run.findUnique({ where: { id: runId } });
  if (!run || run.finishedAt) return run;
  await log(runId, 'ERROR', error);
  return prisma.run.update({ where: { id: runId }, data: { status: 'FAILED', error: error.slice(0, 1000), finishedAt: new Date() } });
}

/** Same pipeline, executed in-process (N8N_MODE=local). */
export async function runLocal(runId: string) {
  const plan = await beginRun(runId);
  for (const key of plan.sources) {
    const r = await fetchSourceForRun(runId, key);
    if (r.jobIds.length) await scoreJobsForRun(runId, r.jobIds);
  }
  await finishRun(runId);
}

// ---------------------------------------------------------------- per-job actions
export async function rescoreJob(jobId: string) {
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  if (!job) throw notFound('Job not found');
  const ctx = await loadScoreContext();
  const aiConfigured = !!(await getCredentials(ctx.ai.provider));
  const r = aiConfigured ? await aiScore(job, ctx) : heuristicScore(job, ctx);
  return prisma.job.update({
    where: { id: jobId },
    data: { matchScore: r.score, scoreBreakdown: r.breakdown, matchedSkills: r.matchedSkills, missingSkills: r.missingSkills, matchReason: r.reason, scoredBy: r.scoredBy, scoredAt: new Date() },
  });
}

export async function regenerateCoverLetter(jobId: string) {
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  if (!job) throw notFound('Job not found');
  const ctx = await loadScoreContext();
  if (!(await getCredentials(ctx.ai.provider))) throw badRequest(`Connect ${ctx.ai.provider} under Integrations to generate cover letters.`);
  const cover = await generateCoverLetter(job, ctx, `Seed: ${Date.now()}`);
  const msg = ctx.ai.recruiterMessageEnabled ? await generateRecruiterMessage(job, ctx) : job.recruiterMessage;
  return prisma.job.update({ where: { id: jobId }, data: { coverLetter: cover, recruiterMessage: msg, coverLetterAt: new Date() } });
}
