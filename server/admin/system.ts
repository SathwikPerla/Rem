import { db } from '../db';
import { env } from '../config';

export const SCHEDULER_LAG_ALERT_S = 120;
export const WORKER_STALE_S = 60;
const secs = (from: Date | null | undefined, now: Date) => (from ? Math.max(0, Math.round((now.getTime() - from.getTime()) / 1000)) : 0);

/** Is Rem working? Counts and ages only. */
export async function systemHealth(now = new Date()) {
  const day = new Date(now.getTime() - 86_400_000);
  const [oldestDue, queued, sendingStuck, oldestQueued, webhookBacklog, oldestWebhook, webhookErrors, parked, beat] = await Promise.all([
    db.reminderGroup.findFirst({ where: { status: 'pending', nextActionAt: { lte: now } }, orderBy: { nextActionAt: 'asc' }, select: { nextActionAt: true } }),
    db.message.count({ where: { direction: 'out', status: 'queued', notBefore: { lte: now } } }),
    db.message.count({ where: { direction: 'out', status: 'sending', createdAt: { lt: new Date(now.getTime() - 300_000) } } }),
    db.message.findFirst({ where: { direction: 'out', status: 'queued', notBefore: { lte: now } }, orderBy: { notBefore: 'asc' }, select: { notBefore: true } }),
    db.webhookEvent.count({ where: { processedAt: null } }),
    db.webhookEvent.findFirst({ where: { processedAt: null }, orderBy: { receivedAt: 'asc' }, select: { receivedAt: true } }),
    db.webhookEvent.count({ where: { receivedAt: { gt: day }, error: { not: null } } }),
    db.webhookEvent.count({ where: { receivedAt: { gt: day }, error: { not: null }, processedAt: { not: null } } }),
    db.systemHeartbeat.findUnique({ where: { name: 'worker' } }),
  ]);
  const schedulerLagSeconds = secs(oldestDue?.nextActionAt, now);
  const outboxOldestSeconds = secs(oldestQueued?.notBefore, now);
  const workerAgeSeconds = beat ? secs(beat.beatAt, now) : null;
  const alerts = [
    ...(schedulerLagSeconds > SCHEDULER_LAG_ALERT_S / env.REMINDER_SPEED ? [{ kind: 'scheduler_lag', detail: `${schedulerLagSeconds}s` }] : []),
    ...(outboxOldestSeconds > 120 ? [{ kind: 'outbox_backlog', detail: `${queued} queued, oldest ${outboxOldestSeconds}s` }] : []),
    ...(sendingStuck ? [{ kind: 'outbox_stuck', detail: `${sendingStuck} sending for over 5 min` }] : []),
    ...(parked ? [{ kind: 'webhook_parked', detail: `${parked} events gave up after retries` }] : []),
    ...(workerAgeSeconds === null || workerAgeSeconds > WORKER_STALE_S ? [{ kind: 'worker_silent', detail: workerAgeSeconds === null ? 'no heartbeat yet' : `${workerAgeSeconds}s` }] : []),
  ];
  return {
    scheduler: { lagSeconds: schedulerLagSeconds, oldestDueAt: oldestDue?.nextActionAt ?? null },
    outbox: { queued, oldestSeconds: outboxOldestSeconds, stuckSending: sendingStuck },
    webhook: { backlog: webhookBacklog, oldestSeconds: secs(oldestWebhook?.receivedAt, now), errors24h: webhookErrors, parked24h: parked },
    worker: { lastBeatAt: beat?.beatAt ?? null, ageSeconds: workerAgeSeconds, startedAt: beat?.startedAt ?? null },
    alerts,
  };
}
