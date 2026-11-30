import { z } from 'zod';

// Mirrors backend limits (backend/src/schemas/index.ts) for instant client-side feedback.
const optNum = (min: number, max: number, label = 'Value') =>
  z.preprocess(
    (v) => (v === '' || v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) ? null : Number(v)),
    z.number({ invalid_type_error: `${label} must be a number` }).int(`${label} must be a whole number`).min(min, `${label} must be ≥ ${min}`).max(max, `${label} must be ≤ ${max}`).nullable(),
  );

export const profileSchema = z.object({
  fullName: z.string().max(120),
  email: z.string().email('Enter a valid email').max(200).or(z.literal('')),
  phone: z.string().max(40),
  summary: z.string().max(3000),
  yearsExperience: z.preprocess(
    (v) => (v === '' || v == null || (typeof v === 'number' && Number.isNaN(v)) ? null : Number(v)),
    z.number().min(0, 'Must be ≥ 0').max(70, 'Must be ≤ 70').nullable(),
  ),
  currentDesignation: z.string().max(120),
  skills: z.array(z.string()).max(100),
  education: z.array(z.object({ institution: z.string().min(1, 'Required').max(160), degree: z.string().min(1, 'Required').max(120), field: z.string().max(120), startYear: z.string().max(8), endYear: z.string().max(8) })).max(20),
  workExperience: z.array(z.object({ company: z.string().min(1, 'Required').max(160), title: z.string().min(1, 'Required').max(120), startDate: z.string().max(20), endDate: z.string().max(20), current: z.boolean(), description: z.string().max(4000) })).max(30),
  projects: z.array(z.object({ name: z.string().min(1, 'Required').max(160), url: z.string().url('Enter a valid URL').max(500).or(z.literal('')), description: z.string().max(2000), technologies: z.array(z.string()).max(30) })).max(30),
});
export type ProfileForm = z.infer<typeof profileSchema>;

export const preferencesSchema = z
  .object({
    titles: z.array(z.string()).max(30),
    skills: z.array(z.string()).max(60),
    keywords: z.array(z.string()).max(60),
    locations: z.array(z.string()).max(30),
    workModes: z.array(z.enum(['REMOTE', 'HYBRID', 'ONSITE'])),
    employmentTypes: z.array(z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP', 'FREELANCE'])),
    minExperience: optNum(0, 60, 'Minimum experience'),
    maxExperience: optNum(0, 60, 'Maximum experience'),
    minSalary: optNum(0, 10_000_000, 'Minimum salary'),
    maxSalary: optNum(0, 10_000_000, 'Maximum salary'),
    salaryCurrency: z.string().length(3, 'Use a 3-letter currency code'),
    includeCompanies: z.array(z.string()).max(100),
    excludeCompanies: z.array(z.string()).max(100),
    restrictToIncludedCompanies: z.boolean(),
    postedWithinDays: z.number({ invalid_type_error: 'Enter a number' }).int().min(1, 'At least 1 day').max(365, 'At most 365 days'),
    minMatchScore: z.number().int().min(0).max(100),
  })
  .refine((v) => v.minExperience == null || v.maxExperience == null || v.minExperience <= v.maxExperience, { path: ['maxExperience'], message: 'Maximum experience must be ≥ minimum' })
  .refine((v) => v.minSalary == null || v.maxSalary == null || v.minSalary <= v.maxSalary, { path: ['maxSalary'], message: 'Maximum salary must be ≥ minimum' });
export type PreferencesForm = z.infer<typeof preferencesSchema>;

export const automationSchema = z.object({
  enabled: z.boolean(),
  dailyTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24h)'),
  timezone: z.string().min(1, 'Select a timezone'),
  maxJobsPerRun: z.number({ invalid_type_error: 'Enter a number' }).int().min(1, 'At least 1').max(500, 'At most 500'),
  retryAttempts: z.number({ invalid_type_error: 'Enter a number' }).int().min(0).max(5, 'At most 5'),
  retryBackoffSeconds: z.number({ invalid_type_error: 'Enter a number' }).int().min(1, 'At least 1 second').max(600, 'At most 600 seconds'),
});
export type AutomationForm = z.infer<typeof automationSchema>;

export const aiSchema = z
  .object({
    provider: z.enum(['openai', 'anthropic']),
    model: z.string().min(1, 'Model is required').max(80),
    matchScoreThreshold: z.number().int().min(0).max(100),
    scoringCriteria: z
      .array(z.object({
        key: z.string().regex(/^[a-z][a-z0-9_]{0,30}$/, 'lowercase letters, digits and _'),
        label: z.string().min(1, 'Required').max(60),
        weight: z.number({ invalid_type_error: 'Number' }).min(0).max(100),
        description: z.string().max(300),
      }))
      .min(1, 'Add at least one criterion')
      .max(12),
    coverLetterWordLimit: z.number({ invalid_type_error: 'Enter a number' }).int().min(50, 'At least 50 words').max(800, 'At most 800 words'),
    coverLetterInstructions: z.string().max(2000),
    recruiterMessageEnabled: z.boolean(),
    recruiterMessageInstructions: z.string().max(2000),
    scoringSystemPrompt: z.string().max(6000),
    coverLetterSystemPrompt: z.string().max(6000),
    recruiterSystemPrompt: z.string().max(6000),
  })
  .refine((v) => v.scoringCriteria.reduce((s, c) => s + c.weight, 0) > 0, { path: ['scoringCriteria'], message: 'At least one criterion needs a weight above 0' })
  .refine((v) => new Set(v.scoringCriteria.map((c) => c.key)).size === v.scoringCriteria.length, { path: ['scoringCriteria'], message: 'Criterion keys must be unique' });
export type AiForm = z.infer<typeof aiSchema>;

export const settingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']),
  itemsPerPage: z.number({ invalid_type_error: 'Enter a number' }).int().min(10, 'At least 10').max(100, 'At most 100'),
  compactMode: z.boolean(),
});
export type SettingsForm = z.infer<typeof settingsSchema>;

export const loginSchema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Password is required') });
