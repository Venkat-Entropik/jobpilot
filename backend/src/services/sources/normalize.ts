import type { NormalizedJob } from './types.js';

/** Best-effort extraction of "X years" experience from free text. */
export function extractExperience(text: string): { min?: number; max?: number } {
  const range = text.match(/(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\+?\s*(?:years|yrs)/i);
  if (range) return { min: +range[1], max: +range[2] };
  const plus = text.match(/(\d{1,2})\s*\+?\s*(?:years|yrs)/i);
  if (plus) return { min: +plus[1] };
  return {};
}

/** Parse strings like "$80k - $120k", "80,000-100,000 EUR" into numbers (yearly). */
export function parseSalary(s: string | undefined | null): { min?: number; max?: number; currency?: string } {
  if (!s) return {};
  const currency = /€|eur/i.test(s) ? 'EUR' : /£|gbp/i.test(s) ? 'GBP' : /\$|usd/i.test(s) ? 'USD' : undefined;
  const nums = [...s.matchAll(/(\d[\d,.]*)\s*(k)?/gi)]
    .map((m) => {
      let n = parseFloat(m[1].replace(/,/g, ''));
      if (Number.isNaN(n)) return NaN;
      if (m[2]) n *= 1000;
      return n;
    })
    .filter((n) => !Number.isNaN(n) && n >= 1000);
  if (!nums.length) return {};
  return { min: Math.round(Math.min(...nums)), max: Math.round(Math.max(...nums)), currency };
}

export function inferWorkMode(...parts: (string | undefined | null | boolean)[]): NormalizedJob['workMode'] | undefined {
  if (parts.some((p) => p === true)) return 'REMOTE';
  const t = parts.filter((p): p is string => typeof p === 'string').join(' ').toLowerCase();
  if (/hybrid/.test(t)) return 'HYBRID';
  if (/remote|anywhere|work from home|wfh/.test(t)) return 'REMOTE';
  return undefined;
}

export function inferEmploymentType(s: string | undefined | null): NormalizedJob['employmentType'] | undefined {
  const t = (s ?? '').toLowerCase().replace(/[-_]/g, ' ');
  if (/intern/.test(t)) return 'INTERNSHIP';
  if (/part time/.test(t)) return 'PART_TIME';
  if (/contract|temporary/.test(t)) return 'CONTRACT';
  if (/freelance/.test(t)) return 'FREELANCE';
  if (/full time|fulltime|permanent/.test(t)) return 'FULL_TIME';
  return undefined;
}

export function dateOrUndef(v: unknown): Date | undefined {
  if (v == null || v === '') return undefined;
  const d = typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function queryFrom(titles: string[], keywords: string[]): string[] {
  const base = titles.length ? titles : keywords.slice(0, 3);
  return [...new Set(base)].slice(0, 5);
}
