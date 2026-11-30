import type { FieldDef } from '../credentials.js';

export interface NormalizedJob {
  externalId: string;
  title: string;
  company: string;
  location?: string;
  workMode?: 'REMOTE' | 'HYBRID' | 'ONSITE';
  employmentType?: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP' | 'FREELANCE';
  description: string;
  url: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  postedAt?: Date;
  tags?: string[];
}

export interface SearchContext {
  titles: string[];
  keywords: string[];
  locations: string[];
  limit: number;
  creds: Record<string, string>;
  settings: Record<string, string>;
}

export interface SourceAdapter {
  key: string;
  label: string;
  description: string;
  homepage: string;
  /** Credential key in the Credential table, if this source needs credentials. */
  credentialKey?: string;
  /** Non-secret per-source settings shown in the UI. */
  settingFields: FieldDef[];
  search(ctx: SearchContext): Promise<NormalizedJob[]>;
}
