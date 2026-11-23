import { T } from '../src/lib/i18n';
import type { Lang } from '../src/types';
import { encrypt, waNumber } from './crypto';
import { db } from './db';
import type { Patient } from './generated/client';
import { addFlag, partnerLanguage, partnerPhone, patientPhone } from './helpers';
import * as wa from './whatsapp';

export type Side = 'patient' | 'partner';

export interface Outgoing {
  /** Template name (without prefix) used when the 24-hour window is closed. */
  template: 'consent' | 'plan' | 'dose_reminder' | 'partner_check' | 'partner_intro' | 'followup' | 'notice';
  text: string;
  /** Reply buttons: free-form inside the window, quick-reply payloads in templates. Title is the patient-language label. */
  buttons?: { id: string; title: string }[];
  doseEventId?: string;
  audio?: boolean;
}

const WINDOW_MS = 24 * 60 * 60 * 1000;

function windowOpen(p: Patient, side: Side, now = Date.now()): boolean {
  const last = side === 'patient' ? p.lastInboundAt : p.partnerInboundAt;
  return !!last && now - last.getTime() < WINDOW_MS;
}

/**
 * Sends one message to the patient or the partner, in their language. Inside the 24-hour window it is a
 * normal message with reply buttons; outside it must be an approved template (WhatsApp rule).
 * Always stored in Message with the delivery result; a failure becomes a doctor flag.
 */
export async function deliver(p: Patient, side: Side, out: Outgoing, lang?: Lang): Promise<{ ok: boolean }> {
  const phone = side === 'patient' ? patientPhone(p) : partnerPhone(p);
  const language = lang ?? (side === 'patient' ? (p.language as Lang) : partnerLanguage(p));
  if (!phone) return { ok: false };
  const to = waNumber(phone);
  const inWindow = windowOpen(p, side);
  let result: wa.SendResult;
  if (inWindow && out.buttons?.length) result = await wa.sendButtons(to, out.text, out.buttons);
  else if (inWindow) result = await wa.sendText(to, out.text);
  else {
    result = await wa.sendTemplate(to, out.template, language, [out.text], (out.buttons ?? []).map((b) => b.id));
  }
  await db.message.create({
    data: {
      patientId: p.id, to: side, direction: 'out', language, text: out.text, audio: !!out.audio,
      buttons: out.buttons ? out.buttons.map((b) => b.title) : undefined,
      buttonActions: out.buttons ? out.buttons.map((b) => b.id) : undefined,
      doseEventId: out.doseEventId,
      status: result.ok ? (result.mock ? 'mock' : 'sent') : 'failed',
      waMessageId: result.ok && !result.mock ? result.id : undefined,
      error: result.ok ? undefined : result.error,
    },
  });
  if (!result.ok) {
    await addFlag({ kind: 'question', patientId: p.id, text: `Message to ${side === 'patient' ? p.name : p.companionName ?? 'partner'} failed: ${result.error}` });
  }
  return { ok: result.ok };
}

/** Records something the patient/partner sent. Text is encrypted (it may describe symptoms). */
export async function recordInbound(p: Patient, side: Side, text: string, waMessageId?: string): Promise<boolean> {
  try {
    await db.message.create({
      data: {
        patientId: p.id, to: side, direction: 'in', language: side === 'patient' ? p.language : partnerLanguage(p),
        text: encrypt(text), textEncrypted: true, status: 'delivered', waMessageId,
      },
    });
    return true;
  } catch {
    return false; // duplicate WhatsApp message id: already processed
  }
}

export async function sendAudioNote(p: Patient, buf: Buffer) {
  const phone = patientPhone(p);
  if (!phone) return;
  const r = await wa.sendAudio(waNumber(phone), buf);
  await db.message.create({
    data: { patientId: p.id, to: 'patient', direction: 'out', language: p.language, text: T[p.language as Lang].voiceNote, audio: true, status: r.ok ? (r.mock ? 'mock' : 'sent') : 'failed', error: r.ok ? undefined : r.error },
  });
}
