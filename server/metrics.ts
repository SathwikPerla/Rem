import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { db } from './db';

/**
 * Operational numbers for the on-call person (PRODUCT_PLAN 7, 11.6). Counts, ages and error codes only: no names, phones or text.
 * Read by /metrics (Prometheus text) and /ops/alerts (200 when quiet, 503 when something fires), both behind OPS_METRICS_TOKEN.
 */

export interface Snapshot {
  /** Seconds the oldest due reminder group has been waiting (0 when none is due). */
  schedulerLagSeconds: number;
  remindersDue: number;
  outboxQueued: number;
  outboxOldestSeconds: number;
  /** Messages that left the queue in the last hour, and how many of them failed. */
  sent1h: number;
  failed1h: number;
  failedByCode1h: Record<string, number>;
  webhookBacklog: number;
  webhookOldestSeconds: number;
  /** Webhook events in the last hour that errored. */
  webhookErrors1h: number;
  p0Unacknowledged: number;
  p0OldestSeconds: number;
}

export const THRESHOLDS = {
  schedulerLagSeconds: 120, // PRODUCT_PLAN 7: alert at more than 2 minutes
  deliveryFailureRate: 0.02, // more than 2 percent per hour
  deliveryMinSample: 20, // a rate over a handful of messages is noise
  webhookBacklogSeconds: 300, // an unprocessed inbox event older than 5 minutes
  webhookErrors1h: 5,
  p0Seconds: 600, // an unacknowledged P0 older than 10 minutes (the ladder reaches ops at 30)
} as const;

const secondsSince = (d: Date | null | undefined, now: Date) => (d ? Math.max(0, Math.round((now.getTime() - d.getTime()) / 1000)) : 0);

export async function snapshot(now = new Date()): Promise<Snapshot> {
  const hourAgo = new Date(now.getTime() - 3_600_000);
  const due = { status: 'pending' as const, nextActionAt: { lte: now } };
  const queued = { status: 'queued' as const, notBefore: { lte: now } };
  const openP0 = { priority: 'P0' as const, acknowledgedAt: null, resolvedAt: null };
  const [dueCount, dueOldest, qCount, qOldest, sent, failedRows, hookCount, hookOldest, hookErrors, p0Count, p0Oldest] = await Promise.all([
    db.reminderGroup.count({ where: due }),
    db.reminderGroup.findFirst({ where: due, orderBy: { nextActionAt: 'asc' }, select: { nextActionAt: true } }),
    db.message.count({ where: queued }),
    db.message.findFirst({ where: queued, orderBy: { notBefore: 'asc' }, select: { notBefore: true } }),
    db.message.count({ where: { direction: 'out', createdAt: { gte: hourAgo }, status: { notIn: ['queued', 'sending', 'skipped'] } } }),
    db.message.groupBy({ by: ['errorCode'], where: { direction: 'out', status: 'failed', createdAt: { gte: hourAgo } }, _count: { _all: true } }),
    db.webhookEvent.count({ where: { processedAt: null } }),
    db.webhookEvent.findFirst({ where: { processedAt: null }, orderBy: { receivedAt: 'asc' }, select: { receivedAt: true } }),
    db.webhookEvent.count({ where: { error: { not: null }, receivedAt: { gte: hourAgo } } }),
    db.flag.count({ where: openP0 }),
    db.flag.findFirst({ where: openP0, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
  ]);
  const failedByCode1h: Record<string, number> = {};
  for (const r of failedRows) failedByCode1h[r.errorCode ?? 'none'] = r._count._all;
  return {
    schedulerLagSeconds: secondsSince(dueOldest?.nextActionAt, now), remindersDue: dueCount,
    outboxQueued: qCount, outboxOldestSeconds: secondsSince(qOldest?.notBefore, now),
    sent1h: sent, failed1h: Object.values(failedByCode1h).reduce((a, b) => a + b, 0), failedByCode1h,
    webhookBacklog: hookCount, webhookOldestSeconds: secondsSince(hookOldest?.receivedAt, now), webhookErrors1h: hookErrors,
    p0Unacknowledged: p0Count, p0OldestSeconds: secondsSince(p0Oldest?.createdAt, now),
  };
}

export type AlertName = 'scheduler_lag' | 'delivery_failure' | 'webhook_errors' | 'p0_unacked';
export const ALERT_NAMES: AlertName[] = ['scheduler_lag', 'delivery_failure', 'webhook_errors', 'p0_unacked'];
export interface Alert { name: AlertName; firing: boolean; value: number; threshold: number }

export function alerts(s: Snapshot): Alert[] {
  const rate = s.sent1h >= THRESHOLDS.deliveryMinSample ? s.failed1h / s.sent1h : 0;
  return [
    { name: 'scheduler_lag', firing: s.schedulerLagSeconds > THRESHOLDS.schedulerLagSeconds, value: s.schedulerLagSeconds, threshold: THRESHOLDS.schedulerLagSeconds },
    { name: 'delivery_failure', firing: rate > THRESHOLDS.deliveryFailureRate, value: Number(rate.toFixed(4)), threshold: THRESHOLDS.deliveryFailureRate },
    { name: 'webhook_errors', firing: s.webhookOldestSeconds > THRESHOLDS.webhookBacklogSeconds || s.webhookErrors1h >= THRESHOLDS.webhookErrors1h, value: s.webhookErrors1h, threshold: THRESHOLDS.webhookErrors1h },
    { name: 'p0_unacked', firing: s.p0OldestSeconds > THRESHOLDS.p0Seconds, value: s.p0OldestSeconds, threshold: THRESHOLDS.p0Seconds },
  ];
}

/** Prometheus text format. Error codes (Meta's numeric codes, never free text) are the only labels. */
export function prometheus(s: Snapshot): string {
  const g = (name: string, help: string, value: number) => `# HELP rem_${name} ${help}\n# TYPE rem_${name} gauge\nrem_${name} ${value}\n`;
  const codes = Object.entries(s.failedByCode1h).map(([c, n]) => `rem_failed_messages_1h{code="${c.replace(/[^\w.-]/g, '_')}"} ${n}\n`).join('');
  return [
    g('scheduler_lag_seconds', 'Age of the oldest due reminder group', s.schedulerLagSeconds),
    g('reminders_due', 'Reminder groups due now', s.remindersDue),
    g('outbox_queued', 'Messages waiting to be sent', s.outboxQueued),
    g('outbox_oldest_seconds', 'Age of the oldest waiting message', s.outboxOldestSeconds),
    g('messages_sent_1h', 'Outbound messages that left the queue in the last hour', s.sent1h),
    g('messages_failed_1h', 'Outbound messages that failed in the last hour', s.failed1h),
    '# HELP rem_failed_messages_1h Failed messages in the last hour by error code\n# TYPE rem_failed_messages_1h gauge\n' + codes,
    g('webhook_backlog', 'Inbox events not yet processed', s.webhookBacklog),
    g('webhook_oldest_seconds', 'Age of the oldest unprocessed inbox event', s.webhookOldestSeconds),
    g('webhook_errors_1h', 'Inbox events with an error in the last hour', s.webhookErrors1h),
    g('p0_unacknowledged', 'Urgent flags nobody has acknowledged', s.p0Unacknowledged),
    g('p0_oldest_seconds', 'Age of the oldest unacknowledged urgent flag', s.p0OldestSeconds),
  ].join('\n');
}

const MIGRATIONS_DIR = 'server/prisma/migrations';

/** Ready = the database answers and every migration shipped in this image has been applied (finished, not rolled back). */
export async function readiness(dir = MIGRATIONS_DIR): Promise<{ ready: boolean; reason?: string }> {
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    return { ready: false, reason: 'database_unreachable' };
  }
  const shipped = existsSync(dir) ? readdirSync(dir).filter((m) => existsSync(join(dir, m, 'migration.sql'))) : [];
  try {
    const rows = await db.$queryRaw<{ migration_name: string }[]>`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    const applied = new Set(rows.map((r) => r.migration_name));
    return shipped.every((m) => applied.has(m)) ? { ready: true } : { ready: false, reason: 'migrations_pending' };
  } catch {
    return { ready: false, reason: 'migrations_pending' };
  }
}
