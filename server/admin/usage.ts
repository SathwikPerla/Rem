import { db } from '../db';
import type { UsageMetric } from '../generated/client';
import type { AdminConfig } from './config';
import { adminConfigFromEnv } from './config';

/** PRODUCT_PLAN 15: about 14 to 20 rupees per active patient per month. Above this the console flags the clinic. */
export const COST_PER_ACTIVE_PATIENT_ALERT_PAISE = 2000;

const dayStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

function metricOf(m: { kind: string; class: string; pricingCategory: string | null }): UsageMetric {
  const c = m.pricingCategory?.toLowerCase();
  if (c === 'authentication' || m.class === 'otp') return 'WA_AUTH';
  if (c === 'utility') return 'WA_UTILITY';
  if (c === 'service') return 'WA_SERVICE';
  return m.kind === 'template' ? 'WA_UTILITY' : 'WA_SERVICE'; // no pricing callback yet: a template is utility, a session message is service
}

const rateOf = (metric: UsageMetric, r: AdminConfig['rates']) => (metric === 'WA_UTILITY' ? r.utility : metric === 'WA_SERVICE' ? r.service : metric === 'WA_AUTH' ? r.auth : 0);

/**
 * Rolls one UTC day of outbound messages up into UsageRecord per clinic: messages by cost category, distinct patients messaged
 * (active patients) and visits. Idempotent: it replaces that day's rows. Messages sent in mock mode are not counted. The worker runs it hourly.
 */
export async function rollupUsage(day: Date, rates = adminConfigFromEnv().rates) {
  const from = dayStart(day);
  const to = new Date(from.getTime() + 86_400_000);
  const when = { gte: from, lt: to };
  const [msgs, patients, visits] = await Promise.all([
    db.message.groupBy({ by: ['clinicId', 'kind', 'class', 'pricingCategory'], where: { direction: 'out', mock: false, status: { in: ['sent', 'delivered', 'read'] }, clinicId: { not: null }, createdAt: when }, _count: true }),
    db.message.findMany({ where: { direction: 'out', mock: false, status: { in: ['sent', 'delivered', 'read'] }, clinicId: { not: null }, clinicPatientId: { not: null }, createdAt: when }, distinct: ['clinicId', 'clinicPatientId'], select: { clinicId: true } }),
    db.visit.groupBy({ by: ['clinicId'], where: { date: when }, _count: true }),
  ]);
  const totals = new Map<string, number>(); // `${clinicId}|${metric}`
  const add = (clinicId: string, metric: UsageMetric, n: number) => totals.set(`${clinicId}|${metric}`, (totals.get(`${clinicId}|${metric}`) ?? 0) + n);
  for (const m of msgs) add(m.clinicId!, metricOf(m), m._count);
  for (const p of patients) add(p.clinicId!, 'ACTIVE_PATIENTS', 1);
  for (const v of visits) add(v.clinicId, 'VISITS', v._count);
  await db.$transaction([
    db.usageRecord.deleteMany({ where: { day: from, metric: { in: ['WA_UTILITY', 'WA_SERVICE', 'WA_AUTH', 'ACTIVE_PATIENTS', 'VISITS'] } } }),
    ...[...totals].map(([k, q]) => {
      const [clinicId, metric] = k.split('|') as [string, UsageMetric];
      return db.usageRecord.create({ data: { clinicId, day: from, metric, quantity: q, costEstimatePaise: q * rateOf(metric, rates) } });
    }),
  ]);
  return totals.size;
}

/** Per clinic over the last N days: messages by category, active patients, estimated cost, cost per active patient. */
export async function usageReport(days = 30, now = new Date()) {
  const from = dayStart(new Date(now.getTime() - (days - 1) * 86_400_000));
  const [records, active, clinics] = await Promise.all([
    db.usageRecord.findMany({ where: { day: { gte: from } } }),
    // Active patients over the whole window cannot be summed from daily counts, so they are counted here.
    db.message.findMany({ where: { direction: 'out', mock: false, status: { in: ['sent', 'delivered', 'read'] }, clinicId: { not: null }, clinicPatientId: { not: null }, createdAt: { gte: from } }, distinct: ['clinicId', 'clinicPatientId'], select: { clinicId: true } }),
    db.clinic.findMany({ select: { id: true, name: true, displayName: true } }),
  ]);
  const rows = clinics.map((c) => {
    const mine = records.filter((r) => r.clinicId === c.id);
    const q = (m: UsageMetric) => mine.filter((r) => r.metric === m).reduce((n, r) => n + Number(r.quantity), 0);
    const cost = mine.reduce((n, r) => n + Number(r.costEstimatePaise), 0);
    const activePatients = active.filter((a) => a.clinicId === c.id).length;
    const perPatient = activePatients ? Math.round(cost / activePatients) : null;
    return {
      clinicId: c.id, clinic: c.name || c.displayName, utility: q('WA_UTILITY'), service: q('WA_SERVICE'), auth: q('WA_AUTH'), visits: q('VISITS'),
      activePatients, costPaise: cost, costPerActivePatientPaise: perPatient, overBudget: perPatient !== null && perPatient > COST_PER_ACTIVE_PATIENT_ALERT_PAISE,
    };
  }).filter((r) => r.utility + r.service + r.auth + r.visits + r.activePatients > 0);
  return { days, rates: adminConfigFromEnv().rates, rows, totalCostPaise: rows.reduce((n, r) => n + r.costPaise, 0), note: 'Estimates from the rate card in the settings. Re-check against Meta before budgeting.' };
}
