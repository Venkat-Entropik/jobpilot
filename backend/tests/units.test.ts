import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { decryptJson, encryptJson, maskSecret } from '../src/lib/crypto.js';
import { cleanText, safeUrl, stripHtml } from '../src/lib/sanitize.js';
import { rejectReason, type FilterPrefs } from '../src/services/filters.js';
import { extractExperience, parseSalary } from '../src/services/sources/normalize.js';
import { extractJson } from '../src/services/ai/client.js';
import { heuristicScore, limitWords, weightedScore, type ScoreContext } from '../src/services/ai/scoring.js';
import { DEFAULT_CRITERIA } from '../src/services/settings.js';
import { isDue, zonedNow } from '../src/services/scheduler.js';
import { aiSettingsSchema, automationSchema, preferencesSchema, profileSchema } from '../src/schemas/index.js';

describe('crypto', () => {
  it('round-trips and never leaks plaintext', () => {
    const blob = encryptJson({ apiKey: 'sk-secret-1234' });
    expect(blob).not.toContain('sk-secret');
    expect(decryptJson(blob)).toEqual({ apiKey: 'sk-secret-1234' });
  });
  it('detects tampering', () => {
    const parts = encryptJson({ a: 'b' }).split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decryptJson(parts.join('.'))).toThrow();
  });
  it('masks secrets', () => {
    expect(maskSecret('sk-abcdef123456')).toBe('••••3456');
    expect(maskSecret('short')).toBe('••••');
  });
});

describe('sanitize', () => {
  it('strips html and scripts', () => {
    expect(stripHtml('<p>Hello <b>World</b></p><script>alert(1)</script>')).toBe('Hello World');
  });
  it('removes control characters', () => {
    expect(cleanText('a\u0000b\u0007c')).toBe('abc');
  });
  it('only allows http(s) urls', () => {
    expect(safeUrl('https://example.com/x')).toBe('https://example.com/x');
    expect(safeUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeUrl('data:text/html,hi')).toBeUndefined();
  });
});

describe('config', () => {
  const base = { ...process.env };
  it('rejects placeholder secrets in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', ADMIN_PASSWORD: 'CHANGE_ME_strong_password' })).toThrow(/CHANGE_ME/);
  });
  it('reports missing variables clearly', () => {
    expect(() => loadConfig({ NODE_ENV: 'test' })).toThrow(/DATABASE_URL/);
  });
});

describe('job filters', () => {
  const prefs: FilterPrefs = { workModes: ['REMOTE'], employmentTypes: ['FULL_TIME'], minSalary: 100000, minExperience: null, maxExperience: 5, includeCompanies: [], excludeCompanies: ['BadCorp'], restrictToIncludedCompanies: false, postedWithinDays: 14 };
  const job = { externalId: '1', title: 'Dev', company: 'GoodCo', description: '', url: 'https://x.y', workMode: 'REMOTE' as const };
  it('passes a matching job and unknown fields', () => expect(rejectReason(job, prefs)).toBeNull());
  it('excludes companies', () => expect(rejectReason({ ...job, company: 'BadCorp Inc' }, prefs)).toBe('excluded company'));
  it('excludes work mode / salary / experience / age', () => {
    expect(rejectReason({ ...job, workMode: 'ONSITE' }, prefs)).toBe('work mode');
    expect(rejectReason({ ...job, salaryMax: 50000 }, prefs)).toBe('salary below minimum');
    expect(rejectReason({ ...job, experienceMin: 9 }, prefs)).toBe('requires more experience');
    expect(rejectReason({ ...job, postedAt: new Date(Date.now() - 40 * 86_400_000) }, prefs)).toBe('too old');
  });
  it('can restrict to included companies', () => {
    const p = { ...prefs, includeCompanies: ['Acme'], restrictToIncludedCompanies: true };
    expect(rejectReason(job, p)).toBe('not in included companies');
    expect(rejectReason({ ...job, company: 'Acme Corp' }, p)).toBeNull();
  });
});

describe('normalizers', () => {
  it('parses salary strings', () => {
    expect(parseSalary('$80k - $120k')).toEqual({ min: 80000, max: 120000, currency: 'USD' });
    expect(parseSalary('€60,000-70,000')).toEqual({ min: 60000, max: 70000, currency: 'EUR' });
    expect(parseSalary('competitive')).toEqual({});
  });
  it('extracts experience', () => {
    expect(extractExperience('We need 3-5 years of experience')).toEqual({ min: 3, max: 5 });
    expect(extractExperience('5+ years Node.js')).toEqual({ min: 5 });
  });
});

describe('scoring', () => {
  it('weights criteria by user configuration', () => {
    const c = [{ key: 'a', label: 'A', weight: 75 }, { key: 'b', label: 'B', weight: 25 }];
    expect(weightedScore({ a: 100, b: 0 }, c)).toBe(75);
    expect(weightedScore({ a: 0, b: 100 }, [{ ...c[0], weight: 0 }, c[1]])).toBe(100);
  });
  it('extracts JSON from fenced model output', () => {
    expect(extractJson('Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => extractJson('no json')).toThrow();
  });
  it('limits words', () => expect(limitWords('a b c d e', 3)).toBe('a b c…'));
  it('heuristic scorer rewards skill + title overlap', () => {
    const ctx = {
      profile: { fullName: '', summary: '', yearsExperience: 6, currentDesignation: '', skills: ['TypeScript', 'React'] },
      resumeText: '',
      prefs: { titles: ['Frontend Engineer'], skills: ['TypeScript', 'React'], keywords: [], locations: [], workModes: ['REMOTE'], minSalary: null, maxSalary: null, minExperience: null, maxExperience: null },
      ai: { provider: 'openai', model: 'x', scoringCriteria: DEFAULT_CRITERIA, scoringSystemPrompt: '', coverLetterWordLimit: 200, coverLetterInstructions: '', coverLetterSystemPrompt: '', recruiterMessageEnabled: false, recruiterMessageInstructions: '', recruiterSystemPrompt: '' },
    } satisfies ScoreContext;
    const good = heuristicScore({ title: 'Frontend Engineer', description: 'Build with React and TypeScript', location: null, workMode: 'REMOTE', salaryMin: null, salaryMax: null, experienceMin: 4, experienceMax: null, tags: [] }, ctx);
    const bad = heuristicScore({ title: 'Accountant', description: 'Excel and SAP', location: null, workMode: 'ONSITE', salaryMin: null, salaryMax: null, experienceMin: 10, experienceMax: null, tags: [] }, ctx);
    expect(good.scoredBy).toBe('heuristic');
    expect(good.score).toBeGreaterThan(bad.score);
    expect(good.score).toBeGreaterThanOrEqual(80);
  });
});

describe('scheduler', () => {
  it('computes local time in a timezone', () => {
    const at = new Date('2026-03-01T23:30:00Z');
    expect(zonedNow('Asia/Kolkata', at)).toEqual({ date: '2026-03-02', time: '05:00' });
    expect(zonedNow('UTC', at)).toEqual({ date: '2026-03-01', time: '23:30' });
  });
  it('is due once per local day after the configured time', () => {
    const at = new Date('2026-03-01T10:00:00Z');
    const a = { enabled: true, dailyTime: '09:00', timezone: 'UTC', lastScheduledDate: null };
    expect(isDue(a, at)).toBe(true);
    expect(isDue({ ...a, lastScheduledDate: '2026-03-01' }, at)).toBe(false);
    expect(isDue({ ...a, dailyTime: '11:00' }, at)).toBe(false);
    expect(isDue({ ...a, enabled: false }, at)).toBe(false);
  });
});

describe('validation schemas', () => {
  const prefs = { titles: ['Dev'], skills: [], keywords: [], locations: [], workModes: ['REMOTE'], employmentTypes: ['FULL_TIME'], minExperience: 2, maxExperience: 5, minSalary: 1, maxSalary: 2, salaryCurrency: 'USD', includeCompanies: [], excludeCompanies: [], restrictToIncludedCompanies: false, postedWithinDays: 14, minMatchScore: 70 };
  it('accepts valid preferences and strips html', () => {
    const r = preferencesSchema.parse({ ...prefs, titles: ['<b>Dev</b>', 'Dev'] });
    expect(r.titles).toEqual(['Dev']);
  });
  it('rejects inverted ranges', () => {
    expect(preferencesSchema.safeParse({ ...prefs, minExperience: 9 }).success).toBe(false);
    expect(preferencesSchema.safeParse({ ...prefs, minSalary: 9 }).success).toBe(false);
    expect(preferencesSchema.safeParse({ ...prefs, minMatchScore: 101 }).success).toBe(false);
  });
  it('validates automation', () => {
    const a = { enabled: true, dailyTime: '09:30', timezone: 'Europe/Berlin', maxJobsPerRun: 50, retryAttempts: 2, retryBackoffSeconds: 30 };
    expect(automationSchema.safeParse(a).success).toBe(true);
    expect(automationSchema.safeParse({ ...a, dailyTime: '9:5' }).success).toBe(false);
    expect(automationSchema.safeParse({ ...a, timezone: 'Mars/Base' }).success).toBe(false);
  });
  it('validates AI criteria', () => {
    const ai = { provider: 'openai', model: 'gpt-4o-mini', matchScoreThreshold: 70, scoringCriteria: DEFAULT_CRITERIA, coverLetterWordLimit: 250, coverLetterInstructions: '', recruiterMessageEnabled: false, recruiterMessageInstructions: '', scoringSystemPrompt: '', coverLetterSystemPrompt: '', recruiterSystemPrompt: '' };
    expect(aiSettingsSchema.safeParse(ai).success).toBe(true);
    expect(aiSettingsSchema.safeParse({ ...ai, scoringCriteria: DEFAULT_CRITERIA.map((c) => ({ ...c, weight: 0 })) }).success).toBe(false);
    expect(aiSettingsSchema.safeParse({ ...ai, coverLetterWordLimit: 10 }).success).toBe(false);
  });
  it('validates profile email', () => {
    expect(profileSchema.safeParse({ fullName: 'A', email: 'nope', phone: '', summary: '', currentDesignation: '', skills: [], education: [], workExperience: [], projects: [] }).success).toBe(false);
  });
});
