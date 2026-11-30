import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? def : v === 'true' || v === '1'));

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    /** 32 bytes, hex (64 chars) or base64. Generate: openssl rand -hex 32 */
    ENCRYPTION_KEY: z.string().min(32, 'ENCRYPTION_KEY is required (openssl rand -hex 32)'),
    ADMIN_EMAIL: z.string().email(),
    ADMIN_PASSWORD: z.string().min(8, 'ADMIN_PASSWORD must be at least 8 characters'),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    COOKIE_SECURE: bool(false),
    INTERNAL_API_TOKEN: z.string().min(24, 'INTERNAL_API_TOKEN must be at least 24 characters'),
    N8N_MODE: z.enum(['n8n', 'local']).default('n8n'),
    N8N_BASE_URL: z.string().default('http://localhost:5678'),
    /** Browser-facing n8n editor URL (shown as a link in the UI). */
    N8N_PUBLIC_URL: z.string().default('http://localhost:5678'),
    N8N_WEBHOOK_PATH: z.string().default('jobpilot-run'),
    N8N_WEBHOOK_SECRET: z.string().min(24, 'N8N_WEBHOOK_SECRET must be at least 24 characters'),
    N8N_API_KEY: z.string().optional().default(''),
    N8N_WORKFLOW_FILE: z.string().default('../n8n/jobpilot-workflow.json'),
    ALLOW_DEMO_DATA: bool(false),
    SCHEDULER_ENABLED: bool(true),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.ADMIN_PASSWORD.length < 12) {
        ctx.addIssue({ code: 'custom', path: ['ADMIN_PASSWORD'], message: 'must be at least 12 characters in production' });
      }
      for (const k of ['JWT_SECRET', 'ENCRYPTION_KEY', 'ADMIN_PASSWORD', 'INTERNAL_API_TOKEN', 'N8N_WEBHOOK_SECRET'] as const) {
        if (env[k].includes('CHANGE_ME')) ctx.addIssue({ code: 'custom', path: [k], message: 'still contains the CHANGE_ME placeholder' });
      }
    }
  });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${msg}`);
  }
  return parsed.data;
}

let cached: Config | undefined;
export function config(): Config {
  return (cached ??= loadConfig());
}

/** Test helper. */
export function resetConfigForTests(env?: NodeJS.ProcessEnv) {
  cached = env ? loadConfig(env) : undefined;
}
