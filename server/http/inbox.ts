import { Router } from 'express';
import { z } from 'zod';
import { noteIfForeign } from '../access';
import { auditRequest } from '../audit';
import { acknowledgeFlag, flagDetail, inboxList, OUTCOMES, resolveFlagWithOutcome, sendQuickReply } from '../flags';
import { QUICK_REPLY_KEYS } from '../quickReplies';
import { guard } from './guard';

/** The doctor's inbox: flags by priority, acknowledge ("I'm on it"), resolve with an outcome, fixed quick replies. */
export const inboxRouter = Router();

inboxRouter.get('/inbox', guard('flag.read'), async (req, res) => {
  res.json(await inboxList(req.ctx!, req.query.state === 'done' ? 'done' : 'open'));
});

inboxRouter.get('/inbox/:id', guard('flag.read'), async (req, res) => {
  const id = req.params.id as string;
  const d = await flagDetail(req.ctx!, id);
  if (!d) {
    await noteIfForeign(req, 'flag', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  // The detail carries the patient's full number for "Call", so opening it is a phone reveal.
  await auditRequest(req, 'flag.read', { targetType: 'Flag', targetId: id, metadata: { phoneRevealed: !!d.patient } });
  res.json({ flag: d });
});

inboxRouter.post('/inbox/:id/acknowledge', guard('flag.acknowledge'), async (req, res) => {
  const id = req.params.id as string;
  const r = await acknowledgeFlag(req.ctx!, id);
  if (r === 'not_found') {
    await noteIfForeign(req, 'flag', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  if (r === 'resolved') return void res.status(409).json({ error: 'already_resolved' });
  await auditRequest(req, 'flag.acknowledge', { targetType: 'Flag', targetId: id });
  res.json({ ok: true });
});

const ResolveIn = z.object({ outcome: z.enum(OUTCOMES), note: z.string().trim().max(500).optional() });

inboxRouter.post('/inbox/:id/resolve', guard('flag.resolve'), async (req, res) => {
  const id = req.params.id as string;
  const body = ResolveIn.safeParse(req.body);
  // "Other" has to say what happened; every other outcome stands on its own.
  if (!body.success || (body.data.outcome === 'other' && !body.data.note)) return void res.status(400).json({ error: 'outcome_required' });
  const r = await resolveFlagWithOutcome(req.ctx!, id, body.data.outcome, body.data.note || undefined);
  if (r === 'not_found') {
    await noteIfForeign(req, 'flag', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  if (r === 'already_resolved') return void res.status(409).json({ error: 'already_resolved' });
  await auditRequest(req, 'flag.resolve', { targetType: 'Flag', targetId: id, metadata: { outcome: body.data.outcome } });
  res.json({ ok: true });
});

const QUICK_STATUS = { not_found: 404, no_patient: 409, window_closed: 409, clinic_phone_missing: 422 } as const;

inboxRouter.post('/inbox/:id/quick-reply', guard('flag.reply'), async (req, res) => {
  const id = req.params.id as string;
  const body = z.object({ key: z.enum(QUICK_REPLY_KEYS) }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const r = await sendQuickReply(req.ctx!, id, body.data.key);
  if (!r.ok) {
    if (r.error === 'not_found') await noteIfForeign(req, 'flag', id);
    return void res.status(QUICK_STATUS[r.error]).json({ error: r.error });
  }
  await auditRequest(req, 'flag.quick_reply', { targetType: 'Flag', targetId: id, metadata: { key: body.data.key } });
  res.json({ ok: true, text: r.text });
});
