import type { Lang } from '@rem/core';
import { pilotLanguages, whatsappLive, env } from '../config';
import { db } from '../db';
import type { SenderStatus, TemplateStatus } from '../generated/client';
import { TEMPLATES } from '../templates';
import { AdminError } from './errors';

/** Failure rate above which the console alerts (PRODUCT_PLAN 7: more than 2% in an hour). */
export const FAILURE_ALERT_RATE = 0.02;

export async function senders() {
  const rows = await db.whatsAppSender.findMany({ orderBy: { createdAt: 'asc' } });
  return {
    mode: whatsappLive ? 'live' : 'mock',
    senders: rows.map((s) => ({ id: s.id, displayName: s.displayName, phoneNumberId: s.phoneNumberId, qualityRating: s.qualityRating, messagingTier: s.messagingTier, status: s.status, isShared: s.isShared })),
  };
}

/** Records what WhatsApp Manager shows for a number (quality rating, tier). The token itself never goes through the console. */
export async function saveSender(i: { phoneNumberId: string; wabaId: string; displayName: string; qualityRating?: string | null; messagingTier?: string | null; status: SenderStatus }) {
  const data = { wabaId: i.wabaId, displayName: i.displayName, qualityRating: i.qualityRating ?? null, messagingTier: i.messagingTier ?? null, status: i.status };
  const s = await db.whatsAppSender.upsert({ where: { phoneNumberId: i.phoneNumberId }, create: { phoneNumberId: i.phoneNumberId, tokenSecretRef: 'env:WHATSAPP_TOKEN', ...data }, update: data });
  return s.id;
}

export type CellStatus = TemplateStatus | 'NOT_SUBMITTED';
const PAUSED: ReadonlySet<CellStatus> = new Set(['PAUSED', 'DISABLED', 'REJECTED']);

/** Template x language, from the mirror table; a template never recorded is NOT_SUBMITTED. Languages outside PILOT_LANGUAGES are not listed. */
export async function templateMatrix() {
  const rows = await db.messageTemplate.findMany();
  const prefix = env.WHATSAPP_TEMPLATE_PREFIX;
  const pilot = pilotLanguages();
  const cells = TEMPLATES.flatMap((def) =>
    def.languages.filter((l) => pilot.includes(l) || def.languages.length === 1).map((language) => {
      const r = rows.find((x) => x.language === language && (x.name === def.name || x.name === `${prefix}${def.name}`));
      return { template: def.name, category: def.category, language, status: (r?.status ?? 'NOT_SUBMITTED') as CellStatus, version: r?.version ?? null, rejectionReason: r?.rejectionReason ?? null, updatedAt: r?.updatedAt ?? null };
    }),
  );
  const languages = [...new Set(cells.map((c) => c.language))].map((language) => ({ language, offered: cells.filter((c) => c.language === language).every((c) => c.status === 'APPROVED') }));
  const alerts = cells.filter((c) => PAUSED.has(c.status)).map((c) => ({ kind: c.status === 'REJECTED' ? 'template_rejected' : 'template_paused', template: c.template, language: c.language, status: c.status }));
  return { cells, languages, alerts };
}

export async function setTemplateStatus(i: { template: string; language: Lang; status: TemplateStatus; rejectionReason?: string | null }) {
  const def = TEMPLATES.find((t) => t.name === i.template);
  if (!def || !def.languages.includes(i.language)) throw new AdminError(404, 'unknown_template');
  const sender = await db.whatsAppSender.findFirst({ orderBy: { createdAt: 'asc' } });
  const wabaId = sender?.wabaId ?? 'unset';
  const name = `${env.WHATSAPP_TEMPLATE_PREFIX}${def.name}`;
  const data = { status: i.status, rejectionReason: i.status === 'REJECTED' ? (i.rejectionReason ?? null) : null };
  const before = await db.messageTemplate.findUnique({ where: { wabaId_name_language: { wabaId, name, language: i.language } }, select: { status: true } });
  await db.messageTemplate.upsert({
    where: { wabaId_name_language: { wabaId, name, language: i.language } }, update: data,
    create: { wabaId, name, language: i.language, category: def.category, body: def.body[i.language] ?? '', ...data },
  });
  return { before: before?.status ?? 'NOT_SUBMITTED' };
}

const SENT: string[] = ['sent', 'delivered', 'read', 'failed'];

/** Outbound delivery over the last N hours: counts and error codes only (never message text or recipients). */
export async function deliveryStats(hours = 24, now = new Date()) {
  const since = new Date(now.getTime() - hours * 3_600_000);
  const base = { direction: 'out' as const, createdAt: { gt: since } };
  const [byStatus, codes, perClinic] = await Promise.all([
    db.message.groupBy({ by: ['status'], where: base, _count: true }),
    db.message.groupBy({ by: ['errorCode'], where: { ...base, status: 'failed' }, _count: true, orderBy: { _count: { errorCode: 'desc' } }, take: 10 }),
    db.message.groupBy({ by: ['clinicId'], where: { ...base, status: 'failed', clinicId: { not: null } }, _count: true, orderBy: { _count: { clinicId: 'desc' } }, take: 10 }),
  ]);
  const count = (s: string) => byStatus.find((b) => b.status === s)?._count ?? 0;
  const attempted = byStatus.filter((b) => SENT.includes(b.status)).reduce((n, b) => n + b._count, 0);
  const failed = count('failed');
  const clinics = await db.clinic.findMany({ where: { id: { in: perClinic.map((p) => p.clinicId!) } }, select: { id: true, name: true, displayName: true } });
  const rate = attempted ? failed / attempted : 0;
  return {
    hours, attempted, delivered: count('delivered') + count('read'), failed, failureRate: rate, alert: attempted >= 20 && rate > FAILURE_ALERT_RATE,
    byErrorCode: codes.map((c) => ({ code: c.errorCode ?? 'unknown', count: c._count })),
    byClinic: perClinic.map((p) => ({ clinicId: p.clinicId!, name: clinics.find((c) => c.id === p.clinicId)?.name || clinics.find((c) => c.id === p.clinicId)?.displayName || '', failed: p._count })),
  };
}

export async function whatsappHealth() {
  const [s, templates, delivery] = await Promise.all([senders(), templateMatrix(), deliveryStats()]);
  return { ...s, templates, delivery };
}
