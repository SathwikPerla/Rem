import { teachableWord } from '@rem/core';
import { z } from 'zod';
import { inviteFrontDesk } from '../accounts';
import { noteIfForeign } from '../access';
import { auditRequest } from '../audit';
import { decrypt, maskPhone, normalizePhone } from '../crypto';
import { doctorView } from '../helpers';
import { can, type Ctx } from '../policy';
import { repo } from '../tenant';
import { updateClinicName, updateUser } from '../users';
import { Router } from 'express';
import { guard } from './guard';

export const clinicRouter = Router();

export const clean = (max: number) => z.string().trim().max(max).transform((s) => s.replace(/[\u0000-\u001f\u007f]/g, ' '));

const meView = (ctx: Ctx) => {
  const v = doctorView(ctx.user, ctx.clinic);
  // The personal dictionary is the doctor's; the front desk neither needs it nor sees it.
  return { doctor: can(ctx, 'me.settings.update').allow ? v : { id: v.id, name: v.name, clinic: v.clinic }, role: ctx.role };
};

clinicRouter.get('/me', guard('me.read'), (req, res) => void res.json(meView(req.ctx!)));

clinicRouter.patch('/me', guard('me.update'), async (req, res) => {
  const ctx = req.ctx!;
  const body = z.object({
    name: clean(80).pipe(z.string().min(1)).optional(),
    clinic: clean(120).optional(),
    languageProfile: z.enum(['en-IN', 'hi-IN', 'te-IN', 'ta-IN', 'kn-IN', 'en-GB', 'en-US']).optional(),
    personalDictionary: z.array(z.object({ heard: clean(60), correct: clean(60) })).max(500).optional(),
  }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const { clinic: clinicName, name, ...settings } = body.data;
  if (settings.personalDictionary?.some((e) => !teachableWord(e.heard) || /\d/.test(e.correct))) return void res.status(400).json({ error: 'invalid_dictionary_entry' });
  // Settings and the clinic's name are the owner's. A front-desk login that sends them is refused, not ignored.
  const wantsSettings = Object.values(settings).some((v) => v !== undefined);
  if ((wantsSettings && !can(ctx, 'me.settings.update').allow) || (clinicName !== undefined && !can(ctx, 'clinic.update').allow)) {
    await auditRequest(req, 'access.denied', { metadata: { action: 'me.settings.update', reason: 'role' } });
    return void res.status(403).json({ error: 'forbidden' });
  }
  const user = await updateUser(ctx, { name, ...settings });
  const clinic = clinicName === undefined ? ctx.clinic : await updateClinicName(ctx, clinicName);
  res.json(meView({ ...ctx, user, clinic }));
});

// ---------- team: the owner's front-desk logins and invites ----------

clinicRouter.get('/clinic/members', guard('clinic.members.read'), async (req, res) => {
  const r = repo(req.ctx!);
  const [members, invites] = await Promise.all([
    r.membership.findMany({ where: { status: 'ACTIVE' }, include: { user: true }, orderBy: { createdAt: 'asc' } }),
    r.invite.findMany({ where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } }),
  ]);
  res.json({
    members: members.map((m) => ({ id: m.id, name: m.user.name, role: m.role, phone: maskPhone(decrypt(m.user.phoneEnc)), since: m.createdAt })),
    invites: invites.map((i) => ({ id: i.id, role: i.role, phone: i.phoneEnc ? maskPhone(decrypt(i.phoneEnc)) : '', expiresAt: i.expiresAt, createdAt: i.createdAt })),
  });
});

/** The token comes back once so the owner can hand it over (a link or a message); only its hash is stored. */
clinicRouter.post('/clinic/invites', guard('clinic.members.manage'), async (req, res) => {
  const ctx = req.ctx!;
  const body = z.object({ phone: z.string().max(20) }).safeParse(req.body);
  const phone = body.success ? normalizePhone(body.data.phone) : null;
  if (!phone) return void res.status(400).json({ error: 'invalid_phone' });
  const { invite, token } = await inviteFrontDesk(ctx.clinic.id, phone, ctx.user.id);
  await auditRequest(req, 'invite.create', { targetType: 'Invite', targetId: invite.id, metadata: { role: invite.role } });
  res.status(201).json({ id: invite.id, role: invite.role, token, expiresAt: invite.expiresAt });
});

clinicRouter.delete('/clinic/invites/:id', guard('clinic.members.manage'), async (req, res) => {
  const id = req.params.id as string;
  const r = repo(req.ctx!);
  const done = await r.invite.updateMany({ where: { id: id, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!done.count) {
    await noteIfForeign(req, 'invite', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  await auditRequest(req, 'invite.revoke', { targetType: 'Invite', targetId: id });
  res.json({ ok: true });
});

/** Removes a front-desk login. Their sessions stop working at once (membership is checked on every request). The owner cannot be removed here. */
clinicRouter.delete('/clinic/members/:id', guard('clinic.members.manage'), async (req, res) => {
  const id = req.params.id as string;
  const r = repo(req.ctx!);
  const done = await r.membership.updateMany({ where: { id: id, role: 'FRONT_DESK', status: 'ACTIVE' }, data: { status: 'REMOVED', removedAt: new Date() } });
  if (!done.count) {
    await noteIfForeign(req, 'membership', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  await auditRequest(req, 'member.revoke', { targetType: 'Membership', targetId: id });
  res.json({ ok: true });
});
