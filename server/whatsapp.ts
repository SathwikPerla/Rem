import { env, whatsappLive } from './config';

/** WhatsApp limits: reply-button titles ≤ 20 characters, ≤ 3 buttons; body ≤ 1024. */
export const BUTTON_TITLE_MAX = 20;

export interface Button {
  id: string;
  title: string;
}

export type SendResult = { ok: true; id: string; mock?: boolean } | { ok: false; error: string };

const base = () => `https://graph.facebook.com/${env.WHATSAPP_GRAPH_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}`;

function clip(s: string, n: number): string {
  const chars = [...s];
  return chars.length <= n ? s : chars.slice(0, n - 1).join('') + '…';
}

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
    if (!res.ok || !data.messages?.[0]?.id) return { ok: false, error: data.error?.message ?? `HTTP ${res.status}` };
    return { ok: true, id: data.messages[0].id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function sendText(to: string, text: string) {
  return post('/messages', { messaging_product: 'whatsapp', to, type: 'text', text: { body: clip(text, 4096), preview_url: false } });
}

export function sendButtons(to: string, text: string, buttons: Button[]) {
  return post('/messages', {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: clip(text, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: clip(b.title, BUTTON_TITLE_MAX) } })) },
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
    components.push({ type: 'body', parameters: params.map((p) => ({ type: 'text', text: clip(p.replace(/\s*\n\s*/g, ' · ').replace(/ {4,}/g, '   '), 1000) })) });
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
  if (!id) return { ok: false, error: 'media upload failed' } as SendResult;
  return post('/messages', { messaging_product: 'whatsapp', to, type: 'audio', audio: { id } });
}

export async function sendDocument(to: string, data: Buffer, filename: string, caption: string) {
  if (!whatsappLive) return post('', null);
  const id = await uploadMedia(data, 'application/pdf', filename);
  if (!id) return { ok: false, error: 'media upload failed' } as SendResult;
  return post('/messages', { messaging_product: 'whatsapp', to, type: 'document', document: { id, filename, caption: clip(caption, 1024) } });
}

// ---------- webhook payloads ----------

export interface Inbound {
  from: string;
  id: string;
  at: Date;
  kind: 'text' | 'button' | 'audio' | 'other';
  text: string;
  /** Button payload / reply id, when the user tapped a button. */
  payload?: string;
}

export interface StatusUpdate {
  id: string;
  status: string;
  error?: string;
}

interface WebhookBody {
  entry?: { changes?: { value?: {
    messages?: {
      from: string; id: string; timestamp?: string; type: string;
      text?: { body?: string };
      interactive?: { button_reply?: { id: string; title: string } };
      button?: { payload?: string; text?: string };
    }[];
    statuses?: { id: string; status: string; errors?: { title?: string; message?: string }[] }[];
  } }[] }[];
}

export function parseWebhook(body: unknown): { messages: Inbound[]; statuses: StatusUpdate[] } {
  const messages: Inbound[] = [];
  const statuses: StatusUpdate[] = [];
  for (const e of (body as WebhookBody)?.entry ?? []) {
    for (const c of e.changes ?? []) {
      const v = c.value ?? {};
      for (const m of v.messages ?? []) {
        const at = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();
        if (m.type === 'text') messages.push({ from: m.from, id: m.id, at, kind: 'text', text: m.text?.body ?? '' });
        else if (m.type === 'interactive' && m.interactive?.button_reply) {
          messages.push({ from: m.from, id: m.id, at, kind: 'button', text: m.interactive.button_reply.title, payload: m.interactive.button_reply.id });
        } else if (m.type === 'button') {
          messages.push({ from: m.from, id: m.id, at, kind: 'button', text: m.button?.text ?? '', payload: m.button?.payload });
        } else if (m.type === 'audio') messages.push({ from: m.from, id: m.id, at, kind: 'audio', text: '' });
        else messages.push({ from: m.from, id: m.id, at, kind: 'other', text: '' });
      }
      for (const s of v.statuses ?? []) statuses.push({ id: s.id, status: s.status, error: s.errors?.[0]?.message ?? s.errors?.[0]?.title });
    }
  }
  return { messages, statuses };
}
