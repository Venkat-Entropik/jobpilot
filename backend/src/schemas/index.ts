import { z } from 'zod';
import { email, employmentTypes, jobStatus, line, optInt, tagList, text, workModes } from './common.js';

export const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1).max(200) });

// ---------- Candidate profile ----------
export const profileSchema = z.object({
  fullName: line(120),
  email,
  phone: line(40),
  summary: text(3000),
  yearsExperience: z.number().min(0).max(70).nullable().optional(),
  currentDesignation: line(120),
  skills: tagList(100, 60),
  education: z
    .array(
      z.object({
        institution: line(160),
        degree: line(120),
        field: line(120).optional().default(''),
        startYear: line(8).optional().default(''),
        endYear: line(8).optional().default(''),
      }),
    )
    .max(20),
  workExperience: z
    .array(
      z.object({
        company: line(160),
        title: line(120),
        startDate: line(20).optional().default(''),
        endDate: line(20).optional().default(''),
        current: z.boolean().optional().default(false),
        description: text(4000).optional().default(''),
      }),
    )
    .max(30),
  projects: z
    .array(
      z.object({
        name: line(160),
        url: z.string().max(500).url().or(z.literal('')).optional().default(''),
        description: text(2000).optional().default(''),
        technologies: tagList(30, 40).optional().default([]),
      }),
    )
    .max(30),
});

export const resumeTextSchema = z.object({ name: line(120).pipe(z.string().min(1)), text: text(100_000) });
export const resumePatchSchema = z.object({
  name: line(120).pipe(z.string().min(1)).optional(),
  text: text(100_000).optional(),
  isActive: z.boolean().optional(),
});

// ---------- Preferences ----------
export const preferencesSchema = z
  .object({
    titles: tagList(30, 100),
    skills: tagList(60, 60),
    keywords: tagList(60, 60),
    locations: tagList(30, 100),
    workModes,
    employmentTypes,
    minExperience: optInt(0, 60),
    maxExperience: optInt(0, 60),
    minSalary: optInt(0, 10_000_000),
    maxSalary: optInt(0, 10_000_000),
    salaryCurrency: line(3).pipe(z.string().length(3)),
    includeCompanies: tagList(100, 100),
    excludeCompanies: tagList(100, 100),
    restrictToIncludedCompanies: z.boolean(),
    postedWithinDays: z.number().int().min(1).max(365),
    minMatchScore: z.number().int().min(0).max(100),
  })
  .refine((v) => v.minExperience == null || v.maxExperience == null || v.minExperience <= v.maxExperience, {
    path: ['maxExperience'],
    message: 'Maximum experience must be ≥ minimum',
  })
  .refine((v) => v.minSalary == null || v.maxSalary == null || v.minSalary <= v.maxSalary, {
    path: ['maxSalary'],
    message: 'Maximum salary must be ≥ minimum',
  });

// ---------- Sources ----------
export const sourcePatchSchema = z.object({
  enabled: z.boolean().optional(),
  settings: z.record(z.string().max(60), line(100)).optional(),
});

// ---------- Integrations / credentials ----------
export const credentialValuesSchema = z.object({
  values: z.record(z.string().max(60), z.string().max(20_000)),
});

// ---------- AI settings ----------
export const aiSettingsSchema = z
  .object({
    provider: z.enum(['openai', 'anthropic']),
    model: line(80).pipe(z.string().min(1)),
    matchScoreThreshold: z.number().int().min(0).max(100),
    scoringCriteria: z
      .array(
        z.object({
          key: z.string().regex(/^[a-z][a-z0-9_]{0,30}$/, 'lowercase letters, digits and _'),
          label: line(60).pipe(z.string().min(1)),
          weight: z.number().min(0).max(100),
          description: line(300).optional().default(''),
        }),
      )
      .min(1)
      .max(12),
    coverLetterWordLimit: z.number().int().min(50).max(800),
    coverLetterInstructions: text(2000),
    recruiterMessageEnabled: z.boolean(),
    recruiterMessageInstructions: text(2000),
    scoringSystemPrompt: text(6000),
    coverLetterSystemPrompt: text(6000),
    recruiterSystemPrompt: text(6000),
  })
  .refine((v) => v.scoringCriteria.reduce((s, c) => s + c.weight, 0) > 0, {
    path: ['scoringCriteria'],
    message: 'At least one criterion needs a weight above 0',
  })
  .refine((v) => new Set(v.scoringCriteria.map((c) => c.key)).size === v.scoringCriteria.length, {
    path: ['scoringCriteria'],
    message: 'Criterion keys must be unique',
  });

// ---------- Automation ----------
export const automationSchema = z.object({
  enabled: z.boolean(),
  dailyTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24h)'),
  timezone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown IANA timezone'),
  maxJobsPerRun: z.number().int().min(1).max(500),
  retryAttempts: z.number().int().min(0).max(5),
  retryBackoffSeconds: z.number().int().min(1).max(600),
});

// ---------- Jobs ----------
export const jobStatusSchema = z.object({ status: jobStatus, note: line(500).optional() });
export const jobNotesSchema = z.object({ notes: text(5000) });
export const jobListQuery = z.object({
  search: z.string().max(200).optional(),
  status: jobStatus.optional(),
  source: z.string().max(40).optional(),
  workMode: z.enum(['REMOTE', 'HYBRID', 'ONSITE']).optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  sort: z.enum(['score', 'recent', 'salary']).default('recent'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  includeDemo: z.enum(['true', 'false']).default('false'),
});

// ---------- App settings ----------
export const appSettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']),
  itemsPerPage: z.number().int().min(10).max(100),
  compactMode: z.boolean(),
});

export const deleteAllSchema = z.object({
  confirm: z.literal('DELETE'),
  includeCredentials: z.boolean().optional().default(false),
});
