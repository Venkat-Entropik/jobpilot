import bcrypt from 'bcryptjs';
import { createApp } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { startScheduler } from './services/scheduler.js';
import { getAiSettings, getAppSettings, getAutomation, getPreferences, getProfile } from './services/settings.js';
import { ADAPTERS } from './services/sources/adapters.js';

/** Ensure the admin user and default singleton rows exist. Idempotent. */
async function bootstrap() {
  const c = config();
  const email = c.ADMIN_EMAIL.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    await prisma.user.create({ data: { email, passwordHash: await bcrypt.hash(c.ADMIN_PASSWORD, 12) } });
    console.log(`[bootstrap] created admin user ${email}`);
  }
  await Promise.all([getProfile(), getPreferences(), getAiSettings(), getAutomation(), getAppSettings()]);
  for (const key of Object.keys(ADAPTERS)) {
    // No-credential sources start enabled=false; the user opts in explicitly.
    await prisma.sourceConfig.upsert({ where: { key }, update: {}, create: { key } });
  }
  // Anything left RUNNING from a previous process can never complete.
  await prisma.run.updateMany({ where: { status: { in: ['QUEUED', 'RUNNING'] }, engine: 'local' }, data: { status: 'FAILED', error: 'Backend restarted while the run was in progress', finishedAt: new Date() } });
}

async function main() {
  const c = config();
  await bootstrap();
  createApp().listen(c.PORT, () => console.log(`[jobpilot-api] listening on :${c.PORT} (${c.NODE_ENV}, engine=${c.N8N_MODE})`));
  if (c.SCHEDULER_ENABLED) startScheduler();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
