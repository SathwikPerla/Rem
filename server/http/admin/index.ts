import { Router } from 'express';
import { z } from 'zod';
import { isProd } from '../../config';
import { auditAdmin } from '../../admin/audit';
import { guard } from '../../admin/auth';
import * as admins from '../../admin/admins';
import * as clinics from '../../admin/clinics';
import * as dpdp from '../../admin/dpdp';
import * as flags from '../../admin/flags';
import { listAudit } from '../../admin/auditView';
import { p0Board, logAction } from '../../admin/safety';
import { systemHealth } from '../../admin/system';
import { usageReport } from '../../admin/usage';
import * as wa from '../../admin/whatsapp';

/** Every console route. Each names its action (guard) and writes its own audit row for anything that changes state. No patient data is read anywhere below. */
export const adminRoutes = Router();
const r = adminRoutes;

const parse = <T extends z.ZodType>(schema: T, v: unknown): z.infer<T> => schema.parse(v);
const id = z.string().min(1).max(40);
const text = (n: number) => z.string().trim().max(n);
const CLINIC_STATUS = z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'OFFBOARDING', 'CLOSED']);

r.get('/me', guard('me.read'), (req, res) => void res.json({ admin: req.admin, environment: isProd ? 'production' : 'development' }));

r.get('/overview', guard('overview.read'), async (_req, res) => {
  const [system, whatsapp, safety, all] = await Promise.all([systemHealth(), wa.whatsappHealth(), p0Board(), clinics.listClinics({})]);
  const byStatus = (s: string) => all.filter((c) => c.status === s).length;
  res.json({
    system, whatsapp: { mode: whatsapp.mode, senders: whatsapp.senders, delivery: whatsapp.delivery, templateAlerts: whatsapp.templates.alerts },
    safety: { open: safety.open.length, oldestMinutes: safety.open.reduce((m, f) => Math.max(m, f.ageMinutes), 0) },
    clinics: { pending: byStatus('PENDING'), active: byStatus('ACTIVE'), suspended: byStatus('SUSPENDED') },
  });
});

// ── clinics ──
r.get('/clinics', guard('clinics.read'), async (req, res) => {
  const q = parse(z.object({ status: CLINIC_STATUS.optional(), q: text(60).optional() }), req.query);
  res.json({ clinics: await clinics.listClinics(q) });
});
r.post('/clinics', guard('clinics.manage'), async (req, res) => {
  const b = parse(z.object({ name: text(80).min(2), city: text(60).optional(), phone: text(20).optional() }), req.body);
  const clinicId = await clinics.createClinic(b);
  await auditAdmin(req, 'clinic.create', { clinicId, targetType: 'Clinic', targetId: clinicId });
  res.status(201).json({ id: clinicId });
});
r.get('/clinics/:id', guard('clinics.read'), async (req, res) => void res.json(await clinics.getClinic(parse(id, req.params.id))));
r.post('/clinics/:id/verification', guard('clinics.manage'), async (req, res) => {
  const clinicId = parse(id, req.params.id);
  const b = parse(z.object({ doctorName: text(80).min(2), registrationNumber: text(40).min(2), council: text(80).min(2), outcome: z.enum(['VERIFIED', 'REJECTED']), notes: text(500).default('') }), req.body);
  const out = await clinics.recordVerification(req.admin!.id, clinicId, b);
  // The registration number is professional register data (public), but the audit row still holds ids and the outcome only.
  await auditAdmin(req, 'clinic.verification', { clinicId, targetType: 'Clinic', targetId: clinicId, metadata: { outcome: b.outcome, council: b.council, activated: out.activated } });
  res.status(201).json(out);
});
r.post('/clinics/:id/owner-invite', guard('clinics.manage'), async (req, res) => {
  const clinicId = parse(id, req.params.id);
  const b = parse(z.object({ phone: text(20).min(10) }), req.body);
  const out = await clinics.inviteClinicOwner(req.admin!.id, clinicId, b.phone);
  await auditAdmin(req, 'clinic.owner_invite', { clinicId, targetType: 'Invite', targetId: out.inviteId });
  res.status(201).json(out);
});
for (const [path, to] of [['suspend', 'SUSPENDED'], ['reactivate', 'ACTIVE']] as const) {
  r.post(`/clinics/:id/${path}`, guard(to === 'SUSPENDED' ? 'clinics.suspend' : 'clinics.manage'), async (req, res) => {
    const clinicId = parse(id, req.params.id);
    const b = parse(z.object({ reason: text(300).min(5) }), req.body);
    const out = await clinics.setClinicStatus(clinicId, to);
    await auditAdmin(req, `clinic.${path}`, { clinicId, targetType: 'Clinic', targetId: clinicId, metadata: { from: out.from, to: out.to, reason: b.reason } });
    res.json(out);
  });
}

// ── WhatsApp ──
r.get('/whatsapp', guard('whatsapp.read'), async (_req, res) => void res.json(await wa.whatsappHealth()));
r.put('/whatsapp/senders', guard('whatsapp.manage'), async (req, res) => {
  const b = parse(z.object({ phoneNumberId: text(40).min(3), wabaId: text(40).min(3), displayName: text(60).min(2), qualityRating: text(20).nullish(), messagingTier: text(30).nullish(), status: z.enum(['active', 'standby', 'disabled']) }), req.body);
  const senderId = await wa.saveSender(b);
  await auditAdmin(req, 'whatsapp.sender_save', { targetType: 'WhatsAppSender', targetId: senderId, metadata: { quality: b.qualityRating ?? null, tier: b.messagingTier ?? null, status: b.status } });
  res.json({ id: senderId });
});
r.put('/whatsapp/templates', guard('whatsapp.manage'), async (req, res) => {
  const b = parse(z.object({ template: text(40), language: z.enum(['en', 'hi', 'te', 'ta', 'kn']), status: z.enum(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PAUSED', 'DISABLED']), rejectionReason: text(200).nullish() }), req.body);
  const out = await wa.setTemplateStatus(b);
  await auditAdmin(req, 'whatsapp.template_status', { targetType: 'MessageTemplate', targetId: `${b.template}:${b.language}`, metadata: { from: out.before, to: b.status } });
  res.json({ ok: true });
});

// ── health and safety ──
r.get('/system', guard('system.read'), async (_req, res) => void res.json(await systemHealth()));
r.get('/safety', guard('safety.read'), async (_req, res) => void res.json(await p0Board()));
r.post('/safety/:flagId/actions', guard('safety.act'), async (req, res) => {
  const flagId = parse(id, req.params.flagId);
  const b = parse(z.object({ kind: z.enum(['called_reached', 'called_no_answer', 'left_message', 'other']), note: text(200).default('') }), req.body);
  const out = await logAction(req.admin!.id, flagId, b.kind, b.note);
  await auditAdmin(req, 'safety.action', { clinicId: out.clinicId, targetType: 'Flag', targetId: flagId, metadata: { kind: b.kind } });
  res.status(201).json({ id: out.id });
});

// ── usage, flags, audit, DPDP, staff ──
r.get('/usage', guard('usage.read'), async (req, res) => {
  const q = parse(z.object({ days: z.coerce.number().int().min(1).max(90).default(30) }), req.query);
  res.json(await usageReport(q.days));
});
r.get('/feature-flags', guard('flags.read'), async (_req, res) => void res.json({ flags: await flags.listFlags() }));
r.put('/feature-flags', guard('flags.manage'), async (req, res) => {
  const b = parse(z.object({ key: z.enum(flags.FLAG_KEYS), clinicId: id.nullable().default(null), enabled: z.boolean().nullable() }), req.body);
  const before = await flags.setFlag(b.key, b.clinicId, b.enabled);
  await auditAdmin(req, 'flag.set', { clinicId: b.clinicId ?? undefined, targetType: 'FeatureFlag', targetId: b.key, metadata: { from: before, to: b.enabled, scope: b.clinicId ? 'clinic' : 'global' } });
  res.json({ ok: true });
});
r.get('/audit', guard('audit.read'), async (req, res) => {
  const q = parse(z.object({ actorType: z.enum(['USER', 'ADMIN', 'SYSTEM', 'CONTACT']).optional(), action: text(60).optional(), clinicId: id.optional(), before: z.coerce.bigint().optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }), req.query);
  res.json(await listAudit(q));
});
r.get('/data-requests', guard('dpdp.read'), async (req, res) => {
  const q = parse(z.object({ open: z.enum(['true', 'false']).optional() }), req.query);
  res.json({ requests: await dpdp.listRequests({ open: q.open === 'true' }) });
});
r.patch('/data-requests/:id', guard('dpdp.manage'), async (req, res) => {
  const reqId = parse(id, req.params.id);
  const b = parse(z.object({ status: z.enum(['VERIFIED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'LEGAL_HOLD']), note: text(300).optional() }), req.body);
  const out = await dpdp.setRequestStatus(req.admin!.id, reqId, b.status, b.note);
  await auditAdmin(req, 'dpdp.status', { targetType: 'DataRequest', targetId: reqId, metadata: { kind: out.kind, from: out.from, to: b.status } });
  res.json({ ok: true });
});
r.get('/admins', guard('admins.manage'), async (_req, res) => void res.json({ admins: await admins.listAdmins() }));
r.post('/admins', guard('admins.manage'), async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().email().max(120), name: text(80).min(2), role: z.enum(['SUPER_ADMIN', 'OPS', 'SUPPORT']) }), req.body);
  const adminId = await admins.createAdmin(b);
  await auditAdmin(req, 'admin.create', { targetType: 'AdminUser', targetId: adminId, metadata: { role: b.role } });
  res.status(201).json({ id: adminId });
});
r.patch('/admins/:id', guard('admins.manage'), async (req, res) => {
  const adminId = parse(id, req.params.id);
  const b = parse(z.object({ role: z.enum(['SUPER_ADMIN', 'OPS', 'SUPPORT']).optional(), active: z.boolean().optional() }).refine((v) => v.role !== undefined || v.active !== undefined), req.body);
  const before = await admins.updateAdmin(req.admin!.id, adminId, b);
  await auditAdmin(req, 'admin.update', { targetType: 'AdminUser', targetId: adminId, metadata: { roleFrom: before.role, roleTo: b.role ?? before.role, activeFrom: before.active, activeTo: b.active ?? before.active } });
  res.json({ ok: true });
});
