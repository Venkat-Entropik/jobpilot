import { fetchJson } from '../../lib/http.js';
import { plainLine, safeUrl, stripHtml } from '../../lib/sanitize.js';
import { dateOrUndef, inferEmploymentType, inferWorkMode, parseSalary, queryFrom } from './normalize.js';
import type { NormalizedJob, SourceAdapter } from './types.js';

function keep(j: Partial<NormalizedJob> & { url?: string }): NormalizedJob | null {
  const url = safeUrl(j.url);
  if (!j.externalId || !j.title || !j.company || !url) return null;
  return {
    ...(j as NormalizedJob),
    url,
    title: plainLine(j.title).slice(0, 200),
    company: plainLine(j.company).slice(0, 200),
    location: j.location ? plainLine(j.location).slice(0, 200) : undefined,
    description: (j.description ?? '').slice(0, 20_000),
  };
}

// ---------------------------------------------------------------- Remotive (no key)
export const remotive: SourceAdapter = {
  key: 'remotive',
  label: 'Remotive',
  description: 'Remote-only jobs. Free public API, no credentials needed.',
  homepage: 'https://remotive.com/api/remote-jobs',
  settingFields: [],
  async search(ctx) {
    const out: NormalizedJob[] = [];
    for (const q of queryFrom(ctx.titles, ctx.keywords)) {
      const data = await fetchJson<any>(`https://remotive.com/api/remote-jobs?search=${encodeURIComponent(q)}&limit=${ctx.limit}`, { label: 'Remotive' });
      for (const j of data.jobs ?? []) {
        const s = parseSalary(j.salary);
        const n = keep({
          externalId: String(j.id),
          title: j.title,
          company: j.company_name,
          location: j.candidate_required_location || 'Remote',
          workMode: 'REMOTE',
          employmentType: inferEmploymentType(j.job_type),
          description: stripHtml(j.description ?? ''),
          url: j.url,
          salaryMin: s.min,
          salaryMax: s.max,
          salaryCurrency: s.currency,
          postedAt: dateOrUndef(j.publication_date),
          tags: Array.isArray(j.tags) ? j.tags.slice(0, 20) : [],
        });
        if (n) out.push(n);
      }
    }
    return out;
  },
};

// ---------------------------------------------------------------- Arbeitnow (no key)
export const arbeitnow: SourceAdapter = {
  key: 'arbeitnow',
  label: 'Arbeitnow',
  description: 'Mostly Europe-based jobs incl. visa sponsorship and remote. Free public API.',
  homepage: 'https://www.arbeitnow.com/api/job-board-api',
  settingFields: [],
  async search(ctx) {
    const data = await fetchJson<any>('https://www.arbeitnow.com/api/job-board-api', { label: 'Arbeitnow' });
    const terms = [...ctx.titles, ...ctx.keywords].map((t) => t.toLowerCase());
    const out: NormalizedJob[] = [];
    for (const j of data.data ?? []) {
      const hay = `${j.title} ${(j.tags ?? []).join(' ')}`.toLowerCase();
      if (terms.length && !terms.some((t) => t.split(/\s+/).some((w) => w.length > 2 && hay.includes(w)))) continue;
      const n = keep({
        externalId: String(j.slug),
        title: j.title,
        company: j.company_name,
        location: j.location,
        workMode: inferWorkMode(j.remote),
        employmentType: inferEmploymentType((j.job_types ?? []).join(' ')),
        description: stripHtml(j.description ?? ''),
        url: j.url,
        postedAt: dateOrUndef(j.created_at),
        tags: (j.tags ?? []).slice(0, 20),
      });
      if (n) out.push(n);
    }
    return out.slice(0, ctx.limit * 3);
  },
};

// ---------------------------------------------------------------- RemoteOK (no key)
export const remoteok: SourceAdapter = {
  key: 'remoteok',
  label: 'RemoteOK',
  description: 'Remote jobs feed. Free public API (attribution link required by RemoteOK terms).',
  homepage: 'https://remoteok.com/api',
  settingFields: [],
  async search(ctx) {
    const data = await fetchJson<any[]>('https://remoteok.com/api', { label: 'RemoteOK' });
    const terms = [...ctx.titles, ...ctx.keywords].map((t) => t.toLowerCase());
    const out: NormalizedJob[] = [];
    for (const j of data.slice(1)) {
      const hay = `${j.position} ${(j.tags ?? []).join(' ')}`.toLowerCase();
      if (terms.length && !terms.some((t) => t.split(/\s+/).some((w) => w.length > 2 && hay.includes(w)))) continue;
      const n = keep({
        externalId: String(j.id ?? j.slug),
        title: j.position,
        company: j.company,
        location: j.location || 'Remote',
        workMode: 'REMOTE',
        description: stripHtml(j.description ?? ''),
        url: j.url ?? j.apply_url,
        salaryMin: j.salary_min > 0 ? j.salary_min : undefined,
        salaryMax: j.salary_max > 0 ? j.salary_max : undefined,
        salaryCurrency: j.salary_min > 0 ? 'USD' : undefined,
        postedAt: dateOrUndef(j.date),
        tags: (j.tags ?? []).slice(0, 20),
      });
      if (n) out.push(n);
    }
    return out.slice(0, ctx.limit * 3);
  },
};

// ---------------------------------------------------------------- Adzuna (app id + key)
export const adzuna: SourceAdapter = {
  key: 'adzuna',
  label: 'Adzuna',
  description: 'Large multi-country job index. Requires a free API app id and key.',
  homepage: 'https://developer.adzuna.com/',
  credentialKey: 'source_adzuna',
  settingFields: [{ name: 'country', label: 'Country code', secret: false, required: true, placeholder: 'us, gb, in, de, ca, au…', help: 'Two-letter Adzuna country code.' }],
  async search(ctx) {
    const country = (ctx.settings.country || 'us').toLowerCase().replace(/[^a-z]/g, '').slice(0, 2) || 'us';
    const out: NormalizedJob[] = [];
    for (const q of queryFrom(ctx.titles, ctx.keywords)) {
      const params = new URLSearchParams({
        app_id: ctx.creds.appId,
        app_key: ctx.creds.appKey,
        results_per_page: String(Math.min(50, ctx.limit)),
        what: q,
        'content-type': 'application/json',
      });
      if (ctx.locations[0] && !/remote/i.test(ctx.locations[0])) params.set('where', ctx.locations[0]);
      const data = await fetchJson<any>(`https://api.adzuna.com/v1/api/jobs/${country}/search/1?${params}`, { label: 'Adzuna' });
      for (const j of data.results ?? []) {
        const n = keep({
          externalId: String(j.id),
          title: j.title,
          company: j.company?.display_name ?? 'Unknown',
          location: j.location?.display_name,
          workMode: inferWorkMode(j.title, j.description),
          employmentType: inferEmploymentType(`${j.contract_time ?? ''} ${j.contract_type ?? ''}`),
          description: stripHtml(j.description ?? ''),
          url: j.redirect_url,
          salaryMin: j.salary_min ? Math.round(j.salary_min) : undefined,
          salaryMax: j.salary_max ? Math.round(j.salary_max) : undefined,
          postedAt: dateOrUndef(j.created),
          tags: j.category?.label ? [j.category.label] : [],
        });
        if (n) out.push(n);
      }
    }
    return out;
  },
};

// ---------------------------------------------------------------- JSearch via RapidAPI
export const jsearch: SourceAdapter = {
  key: 'jsearch',
  label: 'JSearch (RapidAPI)',
  description: 'Aggregates LinkedIn, Indeed, Glassdoor and more via RapidAPI. Requires a RapidAPI key.',
  homepage: 'https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch',
  credentialKey: 'source_jsearch',
  settingFields: [],
  async search(ctx) {
    const out: NormalizedJob[] = [];
    for (const q of queryFrom(ctx.titles, ctx.keywords)) {
      const query = ctx.locations[0] ? `${q} in ${ctx.locations[0]}` : q;
      const params = new URLSearchParams({ query, page: '1', num_pages: '1', date_posted: 'month' });
      const data = await fetchJson<any>(`https://jsearch.p.rapidapi.com/search?${params}`, {
        label: 'JSearch',
        headers: { 'X-RapidAPI-Key': ctx.creds.apiKey, 'X-RapidAPI-Host': 'jsearch.p.rapidapi.com' },
      });
      for (const j of data.data ?? []) {
        const n = keep({
          externalId: String(j.job_id),
          title: j.job_title,
          company: j.employer_name,
          location: [j.job_city, j.job_state, j.job_country].filter(Boolean).join(', '),
          workMode: inferWorkMode(j.job_is_remote),
          employmentType: inferEmploymentType((j.job_employment_type ?? '').toString()),
          description: stripHtml(j.job_description ?? ''),
          url: j.job_apply_link ?? j.job_google_link,
          salaryMin: j.job_min_salary ? Math.round(j.job_min_salary) : undefined,
          salaryMax: j.job_max_salary ? Math.round(j.job_max_salary) : undefined,
          salaryCurrency: j.job_salary_currency ?? undefined,
          postedAt: dateOrUndef(j.job_posted_at_datetime_utc),
          tags: j.job_required_skills ?? [],
        });
        if (n) out.push(n);
      }
    }
    return out;
  },
};

export const ADAPTERS: Record<string, SourceAdapter> = Object.fromEntries(
  [remotive, arbeitnow, remoteok, adzuna, jsearch].map((a) => [a.key, a]),
);
