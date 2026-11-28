import { env, whatsappLive } from './config';

/** Nothing here shortens text: every string and template is checked against WhatsApp's limits by the tests, and a message that is too long is refused by WhatsApp rather than silently cut. */

export interface Button {
  id: string;
  title: string;
}

/**
 * `retryable` = WhatsApp answered 429 or 5xx (or the network failed before any answer): trying again later is safe and allowed.
 * `timeout` = we sent the request and never saw an answer, so the message may or may not have gone out. Plans and consent are never auto-retried then.
 */
export type SendResult = { ok: true; id: string; mock?: boolean } | { ok: false; error: string; status?: number; retryable: boolean; timeout: boolean };

const base = () => `https://graph.facebook.com/${env.WHATSAPP_GRAPH_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}`;

async function post(path: string, body: unknown): Promise<SendResult> {
  if (!whatsappLive) return { ok: true, id: `mock-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, mock: true };
  try {
    const res = await fetch(`${base()}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok || !data.messages?.[0]?.id) return { ok: false, error: data.error?.message ?? `HTTP ${res.status}`, status: res.status, retryable: res.status === 429 || res.status >= 500, timeout: false };
    return { ok: true, id: data.messages[0].id };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return { ok: false, error: e instanceof Error ? e.message : String(e), retryable: true, timeout };
  }
}

export function sendText(to: string, text: string) {
  return post('/messages', { messaging_product: 'whatsapp', to, type: 'text', text: { body: text, preview_url: false } });
}

export function sendButtons(to: string, text: string, buttons: Button[]) {
  return post('/messages', {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title } })) },
    },
  });
}

/** A WhatsApp list message (the main menu, pickers): at most 10 rows, row titles at most 24 characters. */
export function sendList(to: string, text: string, buttonLabel: string, rows: Button[]) {
  return post('/messages', {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text },
      action: { button: buttonLabel, sections: [{ rows: rows.map((r) => ({ id: r.id, title: r.title })) }] },
    },
  });
}

/**
 * Approved template (needed outside the 24-hour customer-service window).
 * `params` fill {{1}}, {{2}}… in the body; `quickReplies` set the payload of each quick-reply button.
 */
export function sendTemplate(to: string, name: string, lang: string, params: string[], quickReplies: string[] = []) {
  const components: unknown[] = [];
  if (params.length) {
    components.push({ type: 'body', parameters: params.map((p) => ({ type: 'text', text: p })) });
  }
  quickReplies.forEach((payload, index) => components.push({ type: 'button', sub_type: 'quick_reply', index: String(index), parameters: [{ type: 'payload', payload }] }));
  return post('/messages', {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: { name: `${env.WHATSAPP_TEMPLATE_PREFIX}${name}`, language: { code: lang }, components },
  });
}

/** Authentication template with a copy-code button, used for doctor login codes. */
export function sendOtpTemplate(to: string, code: string) {
  return post('/messages', {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: `${env.WHATSAPP_TEMPLATE_PREFIX}otp`,
      language: { code: 'en' },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: code }] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
      ],
    },
  });
}

async function uploadMedia(data: Buffer, mime: string, filename: string): Promise<string | null> {
  if (!whatsappLive) return null;
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mime);
  form.append('file', new Blob([new Uint8Array(data)], { type: mime }), filename);
  try {
    const res = await fetch(`${base()}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    const j = (await res.json().catch(() => ({}))) as { id?: string };
    return res.ok && j.id ? j.id : null;
  } catch {
    return null;
  }
}

export async function sendAudio(to: string, data: Buffer, mime = 'audio/ogg') {
  if (!whatsappLive) return post('', null);
  const id = await uploadMedia(data, mime, 'plan.ogg');
  if (!id) return { ok: false, error: 'media upload failed', retryable: true, timeout: false } as SendResult;
  return post('/messages', { messaging_product: 'whatsapp', to, type: 'audio', audio: { id } });
}

/** The bytes of a media message the person sent (Cloud API: media id -> short-lived URL -> download, both with the token). Null when WhatsApp is in mock mode, too big, or the download fails. */
export async function downloadMedia(mediaId: string, maxBytes = 8_000_000): Promise<Buffer | null> {
  if (!whatsappLive) return null;
  const headers = { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` };
  try {
    const meta = await fetch(`https://graph.facebook.com/${env.WHATSAPP_GRAPH_VERSION}/${encodeURIComponent(mediaId)}`, { headers, signal: AbortSignal.timeout(10_000) });
    const j = (await meta.json().catch(() => ({}))) as { url?: string; file_size?: number };
    if (!meta.ok || !j.url || (j.file_size ?? 0) > maxBytes) return null;
    const file = await fetch(j.url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!file.ok) return null;
    const data = Buffer.from(await file.arrayBuffer());
    return data.length <= maxBytes ? data : null;
  } catch {
    return null;
  }
}

export async function sendDocument(to: string, data: Buffer, filename: string, caption: string) {
  if (!whatsappLive) return post('', null);
  const id = await uploadMedia(data, 'application/pdf', filename);
  if (!id) return { ok: false, error: 'media upload failed', retryable: true, timeout: false } as SendResult;
  return post('/messages', { messaging_product: 'whatsapp', to, type: 'document', document: { id, filename, caption } });
}

// ---------- webhook payloads ----------

export type InboundKind = 'text' | 'button' | 'audio' | 'image' | 'video' | 'document' | 'sticker' | 'location' | 'contacts' | 'reaction' | 'other';

export interface Inbound {
  from: string;
  id: string;
  at: Date;
  kind: InboundKind;
  /** Text typed, a button or list title, a media caption, or the emoji of a reaction. */
  text: string;
  /** Button payload / list row id, when the user tapped one. */
  payload?: string;
  /** Marked as forwarded by WhatsApp: never a command, consent or "taken". */
  forwarded?: boolean;
  /** For a reaction: the id of the message that was reacted to. */
  reactionTo?: string;
  /** For a voice note: WhatsApp's media id, used to download the audio for transcription (the audio is never stored). */
  mediaId?: string;
  /** Set in memory by the voice-note handler: `text` is a machine transcript, not what the person typed. Never stored in the webhook inbox. */
  transcribed?: boolean;
}

export interface StatusUpdate {
  id: string;
  status: string;
  error?: string;
}

interface WaMessage {
  from: string; id: string; timestamp?: string; type: string;
  context?: { forwarded?: boolean; frequently_forwarded?: boolean };
  text?: { body?: string };
  interactive?: { button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
  button?: { payload?: string; text?: string };
  reaction?: { message_id?: string; emoji?: string };
  audio?: { id?: string };
  image?: { caption?: string }; video?: { caption?: string }; document?: { caption?: string };
}

interface WebhookBody {
  entry?: { changes?: { value?: { messages?: WaMessage[]; statuses?: { id: string; status: string; errors?: { title?: string; message?: string }[] }[] } }[] }[];
}

const MEDIA = new Set<string>(['audio', 'image', 'video', 'document', 'sticker', 'location', 'contacts']);

export function parseMessage(m: WaMessage): Inbound {
  const at = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();
  const base = { from: m.from, id: m.id, at, forwarded: !!(m.context?.forwarded || m.context?.frequently_forwarded) || undefined };
  if (m.type === 'text') return { ...base, kind: 'text', text: m.text?.body ?? '' };
  if (m.type === 'interactive') {
    const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
    if (r) return { ...base, kind: 'button', text: r.title, payload: r.id };
  }
  if (m.type === 'button') return { ...base, kind: 'button', text: m.button?.text ?? '', payload: m.button?.payload };
  if (m.type === 'reaction') return { ...base, kind: 'reaction', text: m.reaction?.emoji ?? '', reactionTo: m.reaction?.message_id };
  if (MEDIA.has(m.type)) return { ...base, kind: m.type as InboundKind, text: m.image?.caption ?? m.video?.caption ?? m.document?.caption ?? '', ...(m.type === 'audio' && m.audio?.id ? { mediaId: m.audio.id } : {}) };
  return { ...base, kind: 'other', text: '' };
}

/** The messages and delivery receipts in one webhook call, in a form that can be stored and processed later. */
export function parseWebhook(body: unknown): { messages: Inbound[]; statuses: StatusUpdate[] } {
  const messages: Inbound[] = [];
  const statuses: StatusUpdate[] = [];
  for (const e of (body as WebhookBody)?.entry ?? []) {
    for (const c of e.changes ?? []) {
      const v = c.value ?? {};
      for (const m of v.messages ?? []) messages.push(parseMessage(m));
      for (const s of v.statuses ?? []) statuses.push({ id: s.id, status: s.status, error: s.errors?.[0]?.message ?? s.errors?.[0]?.title });
    }
  }
  return { messages, statuses };
}
