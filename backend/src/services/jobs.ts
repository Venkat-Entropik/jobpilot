import type { JobStatus } from '@prisma/client';
import { prisma } from '../db.js';
import { notFound } from '../lib/errors.js';

export async function changeJobStatus(id: string, status: JobStatus, note?: string, actor = 'user') {
  const job = await prisma.job.findUnique({ where: { id }, select: { status: true } });
  if (!job) throw notFound('Job not found');
  if (job.status === status && !note) return prisma.job.findUniqueOrThrow({ where: { id }, include: { history: { orderBy: { createdAt: 'desc' } } } });
  return prisma.job.update({
    where: { id },
    data: { status, history: { create: { fromStatus: job.status, toStatus: status, note, actor } } },
    include: { history: { orderBy: { createdAt: 'desc' } } },
  });
}

/** Clearly-labelled sample records. Every row has isDemo=true and an example.com link. */
export const DEMO_JOBS = [
  { title: 'Senior Full-Stack Engineer', company: 'Acme Demo Co', location: 'Remote', workMode: 'REMOTE', score: 91, salaryMin: 140000, salaryMax: 170000, missing: ['Kubernetes'] },
  { title: 'Staff Platform Engineer', company: 'Globex Sample Ltd', location: 'Berlin, Germany', workMode: 'HYBRID', score: 84, salaryMin: 120000, salaryMax: 150000, missing: ['Terraform', 'Go'] },
  { title: 'Frontend Engineer (React)', company: 'Initech Example', location: 'Remote', workMode: 'REMOTE', score: 77, salaryMin: 100000, salaryMax: 130000, missing: ['GraphQL'] },
  { title: 'Backend Engineer, Node.js', company: 'Umbrella Placeholder', location: 'Austin, TX', workMode: 'ONSITE', score: 68, salaryMin: 110000, salaryMax: 140000, missing: ['Kafka', 'AWS'] },
  { title: 'Engineering Manager', company: 'Hooli Mock Inc', location: 'London, UK', workMode: 'HYBRID', score: 55, salaryMin: 130000, salaryMax: 160000, missing: ['People management'] },
  { title: 'DevOps Engineer', company: 'Stark Sandbox', location: 'Remote', workMode: 'REMOTE', score: 49, salaryMin: 95000, salaryMax: 125000, missing: ['Ansible', 'Prometheus'] },
] as const;

export async function loadDemoData() {
  const existing = await prisma.job.count({ where: { isDemo: true } });
  if (existing) return { created: 0 };
  let i = 0;
  for (const d of DEMO_JOBS) {
    i++;
    await prisma.job.create({
      data: {
        source: 'demo',
        externalId: `demo-${i}`,
        title: d.title,
        company: d.company,
        location: d.location,
        workMode: d.workMode,
        description: `SAMPLE LISTING — this is demo data, not a real job. It exists only to preview the UI.\n\n${d.title} at ${d.company}.`,
        url: `https://example.com/demo-jobs/${i}`,
        salaryMin: d.salaryMin,
        salaryMax: d.salaryMax,
        salaryCurrency: 'USD',
        matchScore: d.score,
        scoreBreakdown: { skills: d.score, experience: d.score, title: d.score, location: d.score, salary: d.score },
        matchedSkills: ['TypeScript', 'React', 'Node.js'],
        missingSkills: [...d.missing],
        matchReason: 'Demo data — not a real score.',
        scoredBy: 'demo',
        scoredAt: new Date(),
        coverLetter: 'DEMO cover letter placeholder.',
        isDemo: true,
        discoveredAt: new Date(Date.now() - i * 86_400_000),
        history: { create: { toStatus: 'DISCOVERED', actor: 'system' } },
      },
    });
  }
  return { created: DEMO_JOBS.length };
}

export const clearDemoData = () => prisma.job.deleteMany({ where: { isDemo: true } });
