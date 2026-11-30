import { aiSchema, automationSchema, preferencesSchema } from '../lib/schemas';

const prefs = {
  titles: [], skills: [], keywords: [], locations: [], workModes: [], employmentTypes: [], minExperience: null, maxExperience: null,
  minSalary: null, maxSalary: null, salaryCurrency: 'USD', includeCompanies: [], excludeCompanies: [], restrictToIncludedCompanies: false, postedWithinDays: 14, minMatchScore: 70,
};

describe('preferencesSchema', () => {
  it('accepts defaults', () => expect(preferencesSchema.safeParse(prefs).success).toBe(true));
  it('turns blank numeric strings into null', () => {
    const r = preferencesSchema.parse({ ...prefs, minExperience: '', maxSalary: '' });
    expect(r.minExperience).toBeNull();
    expect(r.maxSalary).toBeNull();
  });
  it('rejects min experience > max', () => {
    const r = preferencesSchema.safeParse({ ...prefs, minExperience: '8', maxExperience: '3' });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].path).toEqual(['maxExperience']);
  });
  it('rejects min salary > max', () => expect(preferencesSchema.safeParse({ ...prefs, minSalary: 200, maxSalary: 100 }).success).toBe(false));
  it('requires a 3-letter currency', () => expect(preferencesSchema.safeParse({ ...prefs, salaryCurrency: 'US' }).success).toBe(false));
});

describe('automationSchema', () => {
  const ok = { enabled: true, dailyTime: '09:30', timezone: 'Asia/Kolkata', maxJobsPerRun: 50, retryAttempts: 2, retryBackoffSeconds: 30 };
  it('accepts valid', () => expect(automationSchema.safeParse(ok).success).toBe(true));
  it.each(['9:30', '24:00', '09:60', 'abc'])('rejects time %s', (t) => expect(automationSchema.safeParse({ ...ok, dailyTime: t }).success).toBe(false));
  it('limits retries and max jobs', () => {
    expect(automationSchema.safeParse({ ...ok, retryAttempts: 6 }).success).toBe(false);
    expect(automationSchema.safeParse({ ...ok, maxJobsPerRun: 0 }).success).toBe(false);
  });
});

describe('aiSchema', () => {
  const ok = {
    provider: 'openai', model: 'gpt-4o-mini', matchScoreThreshold: 70,
    scoringCriteria: [{ key: 'skills', label: 'Skills', weight: 50, description: '' }, { key: 'title', label: 'Title', weight: 50, description: '' }],
    coverLetterWordLimit: 250, coverLetterInstructions: '', recruiterMessageEnabled: false, recruiterMessageInstructions: '',
    scoringSystemPrompt: '', coverLetterSystemPrompt: '', recruiterSystemPrompt: '',
  };
  it('accepts valid', () => expect(aiSchema.safeParse(ok).success).toBe(true));
  it('rejects all-zero weights', () => expect(aiSchema.safeParse({ ...ok, scoringCriteria: ok.scoringCriteria.map((c) => ({ ...c, weight: 0 })) }).success).toBe(false));
  it('rejects duplicate keys', () => expect(aiSchema.safeParse({ ...ok, scoringCriteria: [ok.scoringCriteria[0], ok.scoringCriteria[0]] }).success).toBe(false));
  it('enforces word limit range', () => {
    expect(aiSchema.safeParse({ ...ok, coverLetterWordLimit: 49 }).success).toBe(false);
    expect(aiSchema.safeParse({ ...ok, coverLetterWordLimit: 801 }).success).toBe(false);
  });
});
