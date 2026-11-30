/**
 * After a consultation: the transcript, and any photo of the doctor's written prescription, go to Gemini once, which sorts both into notes.
 * Photos are sent as they are (they may show the patient's name) and are never stored by Rem. The patient's name and phone numbers are removed
 * first, the request is not stored by the API (store: false), and every note is checked against the transcript (groundConsult).
 * Terms (ai.google.dev/gemini-api/terms, read 2026-11-28): the Gemini API may not be used in clinical practice, and unpaid use may be read
 * by people and used for training. Demo with made-up patients only.
 */
import { NOTE_GROUPS, groundConsult, type GroundedConsult, type Lang } from '@rem/core';
import { env } from './config';
import { SYSTEM_PROMPT } from './consultPrompt';
import { log } from './log';

export const CONSULT_TIMEOUT_MS = 25_000;
export const GEMINI_DEFAULT_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_DEFAULT_MODEL = 'gemini-4-hydrogen';

const source = { type: 'string', enum: ['voice', 'photo'] };
const note = { type: 'object', properties: { text: { type: 'string' }, quote: { type: 'string' }, source, said_in: { type: 'string', enum: ['english', 'other'] }, meaning: { type: 'string' }, patientText: { type: 'string' } }, required: ['text', 'quote', 'source', 'said_in'] };
const SCHEMA = {
  type: 'object',
  properties: {
    ...Object.fromEntries(NOTE_GROUPS.map((g) => [g, { type: 'array', items: note }])),
    medicines: { type: 'array', items: { type: 'object', properties: { quote: { type: 'string' }, source }, required: ['quote', 'source'] } },
  },
  required: [...NOTE_GROUPS, 'medicines'],
};

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export interface ConsultPhoto { mime: (typeof PHOTO_TYPES)[number]; data: string }
export interface ConsultExtra { photos?: ConsultPhoto[]; language?: Lang }

/** Takes the raw model call so tests can fake it. */
export type ConsultCall = (transcript: string, signal: AbortSignal, extra?: ConsultExtra) => Promise<unknown>;

const LANG_WORD: Record<Lang, string> = { en: 'English', hi: 'Hindi', te: 'Telugu', ta: 'Tamil', kn: 'Kannada' };

/** The words the model reads: the transcript (or a note that there is none) and, for lines the patient gets, which language to use. */
function inputText(transcript: string, extra: ConsultExtra): string {
  const n = extra.photos?.length ?? 0;
  const lang = extra.language && extra.language !== 'en' ? `\nPatient language: ${LANG_WORD[extra.language]}. Give "patientText" for every eat, avoid and advice line.` : '\nPatient language: English. Leave "patientText" out.';
  return `Transcript:\n${transcript || '(nothing was recorded)'}\n\nPrescription photos attached: ${n}.${lang}`;
}

export const consultConfigured = () => env.LLM_PROVIDER === 'gemini' && !!env.LLM_API_KEY;

export const geminiCall: ConsultCall = async (transcript, signal, extra = {}) => {
  const base = (env.LLM_BASE_URL || GEMINI_DEFAULT_URL).replace(/\/+$/, '');
  const res = await fetch(`${base}/interactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.LLM_API_KEY!, 'Api-Revision': '2026-05-20' },
    body: JSON.stringify({
      model: env.LLM_MODEL.startsWith('gemini') ? env.LLM_MODEL : GEMINI_DEFAULT_MODEL,
      system_instruction: SYSTEM_PROMPT,
      input: [{ type: 'text', text: inputText(transcript, extra) }, ...(extra.photos ?? []).map((p) => ({ type: p.mime === 'application/pdf' ? 'document' : 'image', data: p.data, mime_type: p.mime }))],
      store: false,
      // Lite models refuse the low thinking setting (minimum budget 512): they get their default.
      ...(/-lite/.test(env.LLM_MODEL) ? {} : { generation_config: { thinking_level: 'low' } }),
      response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA },
    }),
    signal,
  });
  // The status only: the provider's message could quote the transcript or the key. A refused key is told apart so the doctor's screen can say so.
  if (!res.ok) {
    const rejected = res.status === 401 || res.status === 403 || (res.status === 400 && /API_KEY_INVALID/.test(await res.text().catch(() => '')));
    throw new Error(rejected ? 'gemini_key_rejected' : `gemini_http_${res.status}`);
  }
  const data = (await res.json()) as { steps?: { type?: string; content?: { type?: string; text?: string }[] }[] };
  const text = (data.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
  return JSON.parse(text);
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The patient's (and helper's) name and anything that looks like a phone number stay on the server. */
export function stripIdentity(transcript: string, names: string[]): string {
  let out = transcript.replace(/(?:\+?\d[\s-]?){7,}/g, ' ');
  for (const word of names.flatMap((n) => n.split(/\s+/)).filter((w) => w.length > 1)) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{M}])${escape(word)}(?![\\p{L}\\p{M}])`, 'giu'), ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

export type ConsultResult = ({ ok: true } & GroundedConsult) | { ok: false; reason: 'not_configured' | 'key_rejected' | 'rate_limited' | 'busy' | 'failed' };

export async function organiseConsult(transcript: string, names: string[], call?: ConsultCall, timeoutMs = CONSULT_TIMEOUT_MS, extra: ConsultExtra = {}): Promise<ConsultResult> {
  if (!call && !consultConfigured()) return { ok: false, reason: 'not_configured' };
  const clean = stripIdentity(transcript, names);
  const photos = extra.photos ?? [];
  if (!clean && !photos.length) return { ok: true, notes: [], medicineQuotes: [], photoMedicines: [] };
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    // Reading handwriting takes longer than sorting words.
    timer = setTimeout(() => (ctl.abort(), reject(new Error('timeout'))), photos.length ? timeoutMs * 2 : timeoutMs);
  });
  try {
    const raw = await Promise.race([(call ?? geminiCall)(clean, ctl.signal, { photos, language: extra.language }), timeout]);
    return { ok: true, ...groundConsult(raw, clean, { photo: photos.length > 0, language: extra.language }) };
  } catch (e) {
    // Never the transcript, the photo or the key: only what kind of failure it was.
    const known = e instanceof Error && /^(gemini_http_\d+|gemini_key_rejected|timeout)$/.test(e.message) ? e.message : 'bad_answer';
    log.warn('consult_notes_failed', { reason: known, photos: photos.length });
    // Told apart so the doctor's screen can say what to do: a used-up free quota (429) or a busy model (503) is not a broken key.
    return { ok: false, reason: known === 'gemini_key_rejected' ? 'key_rejected' : known === 'gemini_http_429' ? 'rate_limited' : known === 'gemini_http_503' ? 'busy' : 'failed' };
  } finally {
    clearTimeout(timer);
  }
}
