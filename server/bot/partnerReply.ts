import { T, classifyPartner, fill as fillCore, type Lang } from '@rem/core';
import { db } from '../db';
import { addFlag, partnerLanguage, partnerName, patientName } from '../helpers';
import type { Inbound } from '../whatsapp';
import { partnerDecides, partnerStops } from '../partner';
import type { PatientRec } from '../people';
import { S } from '../strings';
import { fitTitle } from './consentFlow';
import { takeGroup } from './doses';
import type { MenuCtx } from './menu';
import { B } from './strings';
import { doctorNameFor, type Sender } from './sender';

/** Every reply that is not an answer to a check carries the 108 line, so a missed phrasing is never met with silence. */
const with108 = (lang: Lang, text: string) => `${text}\n${T[lang].emergency}`;

/**
 * A message from somebody's accountability partner (PRODUCT_PLAN 6). They can answer `partner_invite` (I agree / No), answer a check
 * (Yes, taken / Not yet), STOP, and ask something medical (which goes to the doctor, never answered). Nothing else is processed, and a
 * partner who has not agreed is never asked anything. A partner of several patients gets name buttons when the answer would be ambiguous.
 */

/** Slots this partner has been asked about and that are still open (or still countable as late), newest first. */
async function askedGroups(rec: PatientRec): Promise<{ id: string; scheduledAt: Date }[]> {
  const asked = await db.message.findMany({ where: { clinicPatientId: rec.id, class: 'partner_check', direction: 'out', reminderGroupId: { not: null } }, orderBy: { seq: 'desc' }, take: 5, select: { reminderGroupId: true } });
  const groups = await db.reminderGroup.findMany({ where: { id: { in: asked.map((m) => m.reminderGroupId!) }, status: { in: ['pending', 'missed'] } }, orderBy: { scheduledAt: 'desc' } });
  return groups.map((g) => ({ id: g.id, scheduledAt: g.scheduledAt }));
}

export async function handlePartner(c: MenuCtx, m: Inbound, text: string, rec: PatientRec, sender: Sender, now = new Date()) {
  const lang = partnerLanguage(rec);
  const s = T[lang];
  const say = (t: string, o: { buttons?: { id: string; title: string }[]; attachment?: 'list' } = {}) => c.say(t, { cp: rec, side: 'partner', lang, ...o });
  const payload = m.payload;

  // The invitation: nobody is asked anything until they agree.
  if (payload?.startsWith('partner:')) {
    const mine = sender.partnerOf.find((r) => r.id === payload.split(':')[1]) ?? rec;
    const r = await partnerDecides(mine, payload.endsWith(':yes'), m.id, c.contactId);
    if (r === 'stale') return void (await say(B[lang].alreadyNoted));
    return void (await say(fillCore(r === 'agreed' ? B[lang].partnerThanks : B[lang].partnerDeclined, { patient: patientName(mine) })));
  }

  const dose = payload?.match(/^dose:([^:]+):(yes|no)$/);
  const intent = dose ? dose[2] : classifyPartner(text);

  if (intent === 'stop') {
    for (const link of sender.partnerOf) await partnerStops(link, m.id, c.contactId);
    return void (await say(S[lang].consentDeclined));
  }
  if (intent === 'start') return;
  if (intent === 'medical') {
    await addFlag({ kind: 'question', clinicId: rec.clinicId, clinicPatientId: rec.id, text: `${partnerName(rec) ?? 'Partner'} (partner of ${patientName(rec)}): "${text}"` });
    return void (await say(with108(lang, fillCore(s.medical, { doctor: await doctorNameFor(rec) }))));
  }
  if (intent === 'self_harm' || intent === 'emergency') return; // the safety path has already answered

  // From here on only an agreed partner is answered (a partner who has not agreed is never part of a check).
  const active = sender.partnerOf.filter((r) => r.partnerStatus === 'active');
  if (!active.length) return;

  if (intent === 'yes' || intent === 'no') {
    // The button names the slot. Free text means "the slot I was asked about": if that is several patients, ask who.
    let groupId: string | undefined = dose?.[1];
    if (!groupId) {
      const open = (await Promise.all(active.map(async (r) => ({ r, g: (await askedGroups(r))[0] })))).filter((x) => x.g);
      if (open.length > 1) {
        const buttons = open.slice(0, 5).map(({ r, g }) => ({ id: `dose:${g!.id}:${intent}`, title: fitTitle(patientName(r).split(/\s+/)[0], 20) }));
        return void (await say(B[lang].whose, { buttons: buttons.slice(0, 3), ...(buttons.length > 3 ? { attachment: 'list' as const } : {}) }));
      }
      groupId = open[0]?.g?.id;
    }
    const group = groupId ? await db.reminderGroup.findUnique({ where: { id: groupId } }) : null;
    const target = group && active.find((r) => r.id === group.clinicPatientId);
    if (!group || !target) return void (await say(s.nothingDue));
    if (intent === 'no') return void (await say(group.status === 'pending' ? fillCore(s.partnerNo, { patient: patientName(target) }) : s.nothingDue));
    const r = await takeGroup(group.id, 'partner', now);
    return void (await say(r === 'taken' || r === 'late' ? s.ackTaken : r === 'already' ? B[lang].alreadyNoted : s.nothingDue));
  }

  await say(with108(lang, fillCore(s.partnerUnclear, { yes: s.yes, no: s.no })));
  if (m.kind !== 'button') await addFlag({ kind: 'question', clinicId: rec.clinicId, clinicPatientId: rec.id, text: `${partnerName(rec) ?? 'Partner'} (partner of ${patientName(rec)}): "${text}"` });
}
