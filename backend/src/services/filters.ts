import type { NormalizedJob } from './sources/types.js';

export interface FilterPrefs {
  workModes: string[];
  employmentTypes: string[];
  minSalary: number | null;
  minExperience: number | null;
  maxExperience: number | null;
  includeCompanies: string[];
  excludeCompanies: string[];
  restrictToIncludedCompanies: boolean;
  postedWithinDays: number;
}

const n = (s: string) => s.toLowerCase().trim();
const matchesCompany = (company: string, list: string[]) => list.some((c) => n(company).includes(n(c)) || n(c).includes(n(company)));

/**
 * Hard filters applied BEFORE storing/scoring a job (saves AI cost).
 * Unknown values never exclude a job — only known, conflicting values do.
 * Returns null if the job passes, otherwise a short reason.
 */
export function rejectReason(job: NormalizedJob & { experienceMin?: number }, p: FilterPrefs, now = new Date()): string | null {
  if (p.excludeCompanies.length && matchesCompany(job.company, p.excludeCompanies)) return 'excluded company';
  if (p.restrictToIncludedCompanies && p.includeCompanies.length && !matchesCompany(job.company, p.includeCompanies)) return 'not in included companies';
  if (p.workModes.length && job.workMode && !p.workModes.includes(job.workMode)) return 'work mode';
  if (p.employmentTypes.length && job.employmentType && !p.employmentTypes.includes(job.employmentType)) return 'employment type';
  const topSalary = job.salaryMax ?? job.salaryMin;
  if (p.minSalary != null && topSalary != null && topSalary < p.minSalary) return 'salary below minimum';
  if (p.maxExperience != null && job.experienceMin != null && job.experienceMin > p.maxExperience) return 'requires more experience';
  if (job.postedAt && p.postedWithinDays) {
    const ageDays = (now.getTime() - job.postedAt.getTime()) / 86_400_000;
    if (ageDays > p.postedWithinDays) return 'too old';
  }
  return null;
}
