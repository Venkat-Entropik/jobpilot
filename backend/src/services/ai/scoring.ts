import { z } from 'zod';
import type { Job } from '@prisma/client';
import { truncate } from '../../lib/sanitize.js';
import { chat, extractJson } from './client.js';
import { DEFAULT_PROMPTS } from '../settings.js';

export interface Criterion { key: string; label: string; weight: number; description?: string }

export interface ScoreContext {
  profile: { fullName: string; summary: string; yearsExperience: number | null; currentDesignation: string; skills: string[] };
  resumeText: string;
  prefs: {
    titles: string[]; skills: string[]; keywords: string[]; locations: string[]; workModes: string[];
    minSalary: number | null; maxSalary: number | null; minExperience: number | null; maxExperience: number | null;
  };
  ai: {
    provider: string; model: string; scoringCriteria: Criterion[]; scoringSystemPrompt: string;
    coverLetterWordLimit: number; coverLetterInstructions: string; coverLetterSystemPrompt: string;
    recruiterMessageEnabled: boolean; recruiterMessageInstructions: string; recruiterSystemPrompt: string;
  };
}

export interface ScoreResult {
  score: number;
  breakdown: Record<string, number>;
  matchedSkills: string[];
  missingSkills: string[];
  reason: string;
  scoredBy: 'ai' | 'heuristic';
}

/** Weighted average of per-criterion 0–100 scores using the user's configured weights. */
export function weightedScore(breakdown: Record<string, number>, criteria: Criterion[]): number {
  const total = criteria.reduce((s, c) => s + c.weight, 0);
  if (total <= 0) return 0;
  const sum = criteria.reduce((s, c) => s + clamp(breakdown[c.key] ?? 0) * c.weight, 0);
  return Math.round(sum / total);
}

const clamp = (n: number) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#.]/g, ' ').replace(/\s+/g, ' ').trim();

function skillPresent(skill: string, haystack: string): boolean {
  const s = norm(skill);
  if (!s) return false;
  return ` ${haystack} `.includes(` ${s} `);
}

/** Deterministic fallback scorer used only when no AI provider is connected. */
export function heuristicScore(job: Pick<Job, 'title' | 'description' | 'location' | 'workMode' | 'salaryMin' | 'salaryMax' | 'experienceMin' | 'experienceMax' | 'tags'>, ctx: ScoreContext): ScoreResult {
  const hay = norm(`${job.title} ${job.description} ${job.tags.join(' ')}`);
  const mySkills = [...new Set([...ctx.profile.skills, ...ctx.prefs.skills])];
  const matched = mySkills.filter((s) => skillPresent(s, hay));
  const wanted = ctx.prefs.skills.length ? ctx.prefs.skills : ctx.profile.skills;
  // Missing skills (what the JOB asks for that the candidate lacks) can't be derived without AI.
  const missing: string[] = [];
  const skills = wanted.length ? (wanted.filter((s) => skillPresent(s, hay)).length / wanted.length) * 100 : 50;

  const t = norm(job.title);
  const titleScore = ctx.prefs.titles.length
    ? Math.max(...ctx.prefs.titles.map((p) => {
        const words = norm(p).split(' ').filter((w) => w.length > 2);
        return words.length ? (words.filter((w) => t.includes(w)).length / words.length) * 100 : 0;
      }))
    : 50;

  let experience = 60;
  const yrs = ctx.profile.yearsExperience;
  if (yrs != null && job.experienceMin != null) experience = yrs >= job.experienceMin ? 100 : clamp(100 - (job.experienceMin - yrs) * 25);

  let location = 60;
  if (ctx.prefs.workModes.length && job.workMode) location = ctx.prefs.workModes.includes(job.workMode) ? 100 : 20;
  else if (ctx.prefs.locations.length && job.location) location = ctx.prefs.locations.some((l) => norm(job.location!).includes(norm(l))) ? 100 : 40;

  let salary = 60;
  const top = job.salaryMax ?? job.salaryMin;
  if (top != null && ctx.prefs.minSalary != null) salary = top >= ctx.prefs.minSalary ? 100 : clamp((top / ctx.prefs.minSalary) * 80);

  const breakdown: Record<string, number> = { skills, experience, title: titleScore, location, salary };
  // Unknown custom criteria get a neutral score in heuristic mode.
  for (const c of ctx.ai.scoringCriteria) breakdown[c.key] ??= 50;
  return {
    score: weightedScore(breakdown, ctx.ai.scoringCriteria),
    breakdown,
    matchedSkills: matched.slice(0, 20),
    missingSkills: missing,
    reason: 'Scored with the built-in keyword heuristic because no AI provider is connected. Connect OpenAI or Anthropic under Integrations for full AI scoring.',
    scoredBy: 'heuristic',
  };
}

const aiReply = z.object({
  criteria: z.record(z.coerce.number()),
  matchedSkills: z.array(z.string()).default([]),
  missingSkills: z.array(z.string()).default([]),
  reason: z.string().default(''),
});

export async function aiScore(job: Job, ctx: ScoreContext): Promise<ScoreResult> {
  const criteria = ctx.ai.scoringCriteria;
  const user = JSON.stringify({
    task: 'Score the match between the candidate and the job. For EACH criterion return an integer 0-100.',
    criteria: criteria.map((c) => ({ key: c.key, label: c.label, description: c.description })),
    outputFormat: {
      criteria: Object.fromEntries(criteria.map((c) => [c.key, '0-100 integer'])),
      matchedSkills: ['skills the candidate has that the job requires'],
      missingSkills: ['skills/requirements the job asks for that the candidate lacks (max 10)'],
      reason: 'two sentences max',
    },
    candidate: {
      designation: ctx.profile.currentDesignation,
      yearsExperience: ctx.profile.yearsExperience,
      skills: ctx.profile.skills,
      summary: truncate(ctx.profile.summary, 1500),
      resume: truncate(ctx.resumeText, 6000),
    },
    preferences: ctx.prefs,
    job: {
      title: job.title, company: job.company, location: job.location, workMode: job.workMode,
      salary: job.salaryMin ? `${job.salaryMin}-${job.salaryMax ?? '?'} ${job.salaryCurrency ?? ''}` : 'unknown',
      description: truncate(job.description, 6000),
    },
  });
  const raw = await chat({
    provider: ctx.ai.provider, model: ctx.ai.model, json: true, maxTokens: 900,
    system: ctx.ai.scoringSystemPrompt.trim() || DEFAULT_PROMPTS.scoring, user,
  });
  const parsed = aiReply.parse(extractJson(raw));
  const breakdown: Record<string, number> = {};
  for (const c of criteria) breakdown[c.key] = clamp(parsed.criteria[c.key] ?? 0);
  return {
    score: weightedScore(breakdown, criteria),
    breakdown,
    matchedSkills: parsed.matchedSkills.slice(0, 30),
    missingSkills: parsed.missingSkills.slice(0, 15),
    reason: truncate(parsed.reason, 600),
    scoredBy: 'ai',
  };
}

export function limitWords(s: string, max: number): string {
  const words = s.trim().split(/\s+/);
  return words.length <= max ? s.trim() : words.slice(0, max).join(' ') + '…';
}

export async function generateCoverLetter(job: Job, ctx: ScoreContext, variation?: string): Promise<string> {
  const limit = ctx.ai.coverLetterWordLimit;
  const user =
    `Write a cover letter of at most ${limit} words for this job.\n` +
    (ctx.ai.coverLetterInstructions ? `Extra instructions from the candidate: ${ctx.ai.coverLetterInstructions}\n` : '') +
    (variation ? `Write a noticeably different version from earlier drafts. ${variation}\n` : '') +
    `\nCANDIDATE: ${ctx.profile.fullName}, ${ctx.profile.currentDesignation}. Skills: ${ctx.profile.skills.join(', ')}.\n` +
    `Summary: ${truncate(ctx.profile.summary, 1200)}\nResume:\n${truncate(ctx.resumeText, 5000)}\n\n` +
    `JOB: ${job.title} at ${job.company} (${job.location ?? 'location n/a'})\n${truncate(job.description, 5000)}\n` +
    (job.missingSkills.length ? `Do not claim these skills (candidate lacks them): ${job.missingSkills.join(', ')}.\n` : '');
  const out = await chat({
    provider: ctx.ai.provider, model: ctx.ai.model, maxTokens: Math.ceil(limit * 2.2) + 200,
    system: ctx.ai.coverLetterSystemPrompt.trim() || DEFAULT_PROMPTS.coverLetter, user,
  });
  return limitWords(out, limit);
}

export async function generateRecruiterMessage(job: Job, ctx: ScoreContext): Promise<string> {
  const user =
    `Write a recruiter outreach message (max 90 words).\n` +
    (ctx.ai.recruiterMessageInstructions ? `Extra instructions: ${ctx.ai.recruiterMessageInstructions}\n` : '') +
    `Candidate: ${ctx.profile.fullName}, ${ctx.profile.currentDesignation}. Skills: ${ctx.profile.skills.slice(0, 12).join(', ')}.\n` +
    `Job: ${job.title} at ${job.company}.\n${truncate(job.description, 1500)}`;
  const out = await chat({
    provider: ctx.ai.provider, model: ctx.ai.model, maxTokens: 300,
    system: ctx.ai.recruiterSystemPrompt.trim() || DEFAULT_PROMPTS.recruiter, user,
  });
  return limitWords(out, 120);
}
