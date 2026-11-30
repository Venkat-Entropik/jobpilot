import { prisma } from '../db.js';
import { errMsg } from '../lib/errors.js';
import { getExecutionStatus } from './n8n.js';
import { failRun, log, startRun } from './pipeline.js';
import { getAutomation } from './settings.js';

/** Current local date (YYYY-MM-DD) and time (HH:MM) in an IANA timezone. */
export function zonedNow(tz: string, at = new Date()): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at);
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` };
}

/** True if a scheduled run is due now (>= configured time, not yet run today). */
export function isDue(a: { enabled: boolean; dailyTime: string; timezone: string; lastScheduledDate: string | null }, at = new Date()): boolean {
  if (!a.enabled) return false;
  const n = zonedNow(a.timezone, at);
  return n.time >= a.dailyTime && a.lastScheduledDate !== n.date;
}

/**
 * Runs every 30s. Reads automation settings from the DATABASE each tick, so UI changes
 * apply immediately — no restart or n8n edit required.
 */
export async function tick() {
  try {
    const a = await getAutomation();
    if (isDue(a)) {
      const today = zonedNow(a.timezone).date;
      // Claim the day first so a failing run doesn't retry every 30 seconds.
      await prisma.automationSettings.update({ where: { id: 'default' }, data: { lastScheduledDate: today } });
      try {
        await startRun('SCHEDULE');
      } catch (e) {
        console.error('[scheduler] scheduled run could not start:', errMsg(e));
      }
    }
    await reconcileRuns();
  } catch (e) {
    console.error('[scheduler] tick failed:', errMsg(e));
  }
}

/** Mark runs failed when n8n reports its execution crashed/errored (needs N8N_API_KEY). */
export async function reconcileRuns() {
  const running = await prisma.run.findMany({ where: { status: { in: ['QUEUED', 'RUNNING'] }, n8nExecutionId: { not: null } } });
  for (const r of running) {
    if (Date.now() - r.startedAt.getTime() < 30_000) continue;
    const st = await getExecutionStatus(r.n8nExecutionId!);
    if (st && ['error', 'crashed', 'canceled'].includes(st.status)) {
      await log(r.id, 'ERROR', `n8n execution ${r.n8nExecutionId} ended with status "${st.status}"`);
      await failRun(r.id, `n8n execution ${st.status}. Open the execution in n8n for the node-level error.`);
    }
  }
}

let timer: NodeJS.Timeout | undefined;
export function startScheduler() {
  if (timer) return;
  timer = setInterval(() => void tick(), 30_000);
  timer.unref();
}
export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
