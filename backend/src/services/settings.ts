import { prisma } from '../db.js';

export const DEFAULT_CRITERIA = [
  { key: 'skills', label: 'Skills match', weight: 35, description: 'Overlap between required skills and the candidate skills' },
  { key: 'experience', label: 'Experience level', weight: 20, description: 'Seniority and years of experience vs. the role' },
  { key: 'title', label: 'Role / title fit', weight: 20, description: 'How close the role is to the target job titles' },
  { key: 'location', label: 'Location & work mode', weight: 15, description: 'Location, remote/hybrid/on-site fit' },
  { key: 'salary', label: 'Salary fit', weight: 10, description: 'Compensation vs. expectations (neutral if unknown)' },
];

export const DEFAULT_PROMPTS = {
  scoring:
    'You are an expert technical recruiter. Score how well a job matches a candidate. Be strict, evidence-based and consistent. ' +
    'Respond ONLY with valid JSON.',
  coverLetter:
    'You are an expert career coach who writes concise, specific, honest cover letters. Never invent experience the candidate does not have. ' +
    'Output only the letter body, no subject line, no placeholders.',
  recruiter:
    'You write short, polite, personalised LinkedIn-style outreach messages from a candidate to a recruiter. Output only the message text.',
};

export const getProfile = () => prisma.candidateProfile.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default' } });
export const getPreferences = () => prisma.jobPreferences.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default' } });
export const getAutomation = () => prisma.automationSettings.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default' } });
export const getAppSettings = () => prisma.appSettings.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default' } });

export async function getAiSettings() {
  const s = await prisma.aiSettings.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default', scoringCriteria: DEFAULT_CRITERIA } });
  const criteria = Array.isArray(s.scoringCriteria) && s.scoringCriteria.length ? s.scoringCriteria : DEFAULT_CRITERIA;
  return { ...s, scoringCriteria: criteria as typeof DEFAULT_CRITERIA };
}

export async function getActiveResumeText(): Promise<string> {
  const r =
    (await prisma.resume.findFirst({ where: { isActive: true }, select: { text: true } })) ??
    (await prisma.resume.findFirst({ orderBy: { updatedAt: 'desc' }, select: { text: true } }));
  return r?.text ?? '';
}
