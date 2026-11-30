export const JOB_STATUSES = ['DISCOVERED', 'SHORTLISTED', 'APPLIED', 'INTERVIEW', 'OFFER', 'REJECTED'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export type WorkMode = 'REMOTE' | 'HYBRID' | 'ONSITE';
export type EmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP' | 'FREELANCE';
export type RunStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'PARTIAL' | 'FAILED';

export interface Job {
  id: string; source: string; externalId: string; title: string; company: string; location: string | null;
  workMode: WorkMode | null; employmentType: EmploymentType | null; description?: string; url: string;
  salaryMin: number | null; salaryMax: number | null; salaryCurrency: string | null;
  experienceMin: number | null; experienceMax: number | null; postedAt: string | null; tags: string[];
  status: JobStatus; notes: string | null; matchScore: number | null; scoreBreakdown: Record<string, number> | null;
  matchedSkills: string[]; missingSkills: string[]; matchReason: string | null; scoredBy: string | null;
  coverLetter?: string | null; recruiterMessage?: string | null; coverLetterAt: string | null;
  isDemo: boolean; discoveredAt: string; updatedAt: string;
  history?: { id: string; fromStatus: JobStatus | null; toStatus: JobStatus; note: string | null; actor: string; createdAt: string }[];
}

export interface Run {
  id: string; status: RunStatus; trigger: 'MANUAL' | 'SCHEDULE'; n8nExecutionId: string | null; engine: string;
  stats: { fetched?: number; new?: number; filtered?: number; duplicates?: number; scored?: number; matched?: number; errors?: number };
  error: string | null; startedAt: string; finishedAt: string | null;
  logs?: RunLog[];
}
export interface RunLog { id: number; runId: string; level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR'; message: string; source: string | null; createdAt: string }

export interface FieldDef { name: string; label: string; secret: boolean; required: boolean; placeholder?: string; help?: string; multiline?: boolean }
export interface CredentialInfo {
  key: string; label: string; fields: FieldDef[]; configured: boolean; values: Record<string, string>;
  secretHints: Record<string, string>; lastTestedAt: string | null; lastTestOk: boolean | null; lastTestMessage: string | null;
  updatedAt: string | null; description?: string;
}
export interface SourceInfo {
  key: string; label: string; description: string; homepage: string; requiresCredentials: boolean; credential: CredentialInfo | null;
  settingFields: FieldDef[]; enabled: boolean; settings: Record<string, string>;
  lastAttemptAt: string | null; lastSuccessAt: string | null; lastFetchCount: number | null; lastError: string | null; lastErrorAt: string | null;
}

export interface Resume { id: string; name: string; fileName: string | null; mimeType: string | null; sizeBytes: number | null; isActive: boolean; createdAt: string; updatedAt: string; text: string }

export interface AppSettings { theme: 'light' | 'dark' | 'system'; itemsPerPage: number; compactMode: boolean; demoDataAllowed: boolean; demoJobCount: number; environment: string }

export interface N8nStatus {
  mode: 'n8n' | 'local'; reachable: boolean; apiConfigured: boolean; workflowFound: boolean | null; workflowActive: boolean | null;
  webhookUrl: string; editorUrl: string; message: string;
}
