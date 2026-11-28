import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { LlmOutput, validateLlmOutput, type ParseOutput } from '@rem/core';
import { env } from './config';

/**
 * Server-side dictation parsing (PRODUCT_PLAN F10, decision 13). The model sees only one dictation segment, never a phone number or the
 * patient header. Its output is untrusted: validateLlmOutput drops anything the doctor did not say (rule 1, "never invent a value"), and
 * nothing it writes ever reaches a patient. Any failure or a slow answer returns null so the caller keeps the rule parser's result.
 */
export const LLM_TIMEOUT_MS = 8000;

const SYSTEM = `You turn an Indian doctor's spoken prescription into JSON. The speech may mix English, Hindi, Telugu, Tamil and Kannada.
Rules:
- Record ONLY what the doctor said. Never add, change or suggest medicines, doses, times or durations.
- If a value is unclear or not said, use null and add an entry to "uncertain" (field: dose | times | duration | name). Never guess.
- "heard" must be copied exactly from the transcript.
- Default times: morning/after breakfast 08:00, before breakfast 07:30, afternoon/after lunch 13:30, before lunch 13:00, evening 18:00, night/after dinner 20:30, before dinner 20:00, bedtime 22:00. A clock time the doctor states uses slot "custom".
- Walk, diet, exercise and tests are type "routine". "Come back in 2 weeks with X" is type "followup" with durationValue/durationUnit and notes "X".
- Word map: subah=morning, dopahar=afternoon, shaam=evening, raat=night, sone se pehle=bedtime, khaane ke baad=after food, khaane se pehle=before food, khaali pet=empty stomach, roz=daily, din mein do baar=twice a day, goli=tablet, hafta=week, mahina=month.
- Put commands like "done", "confirm", "change X to Y" in "commands" instead of items.`;

/** Takes the raw model call so tests can fake it; production uses the configured provider. */
export type LlmCall = (segment: string, signal: AbortSignal) => Promise<unknown>;

/** Per-utterance parsing. Gemini is not used here: it is called once, after the consultation (server/consult.ts). */
export const llmConfigured = () => (env.LLM_PROVIDER === 'anthropic' || env.LLM_PROVIDER === 'openai') && !!env.LLM_API_KEY;

/** Phone numbers, "new patient ..." headers and anything else that names the patient never leave the server. */
export function stripForLlm(text: string): string {
  return text
    .replace(/\bnew patient\b[^.\n]*/gi, ' ')
    .replace(/(?:\+?\d[\s-]?){7,}/g, ' ')
    .replace(/\b(?:phone|number|mobile|contact)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function callAnthropic(segment: string, signal: AbortSignal): Promise<unknown> {
  const client = new Anthropic({ apiKey: env.LLM_API_KEY, timeout: LLM_TIMEOUT_MS, maxRetries: 0 });
  const res = await client.messages.parse(
    { model: env.LLM_MODEL, max_tokens: 4000, output_config: { effort: 'low', format: zodOutputFormat(LlmOutput) }, system: SYSTEM, messages: [{ role: 'user', content: segment }] },
    { signal },
  );
  if (res.stop_reason === 'refusal') throw new Error('refused');
  return res.parsed_output;
}

async function callOpenAi(segment: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(`${env.LLM_BASE_URL || 'https://api.openai.com/v1'}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LLM_API_KEY}` },
    body: JSON.stringify({
      model: env.LLM_MODEL,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: SYSTEM + '\nReply with JSON only: {"items": [...], "uncertain": [...], "commands": [...]}' }, { role: 'user', content: segment }],
    }),
    signal,
  });
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return JSON.parse(data.choices?.[0]?.message?.content ?? '');
}

const providerCall: LlmCall = (segment, signal) => (env.LLM_PROVIDER === 'anthropic' ? callAnthropic(segment, signal) : callOpenAi(segment, signal));

/** The validated parse, or null (no key, timeout, provider error, malformed or refused output). Never throws. */
export async function llmParse(segment: string, normalized: string, custom: string[], call: LlmCall = providerCall, timeoutMs = LLM_TIMEOUT_MS): Promise<ParseOutput | null> {
  if (call === providerCall && !llmConfigured()) return null;
  const clean = stripForLlm(segment);
  if (!clean) return null;
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => (ctl.abort(), resolve(null)), timeoutMs);
  });
  try {
    const raw = await Promise.race([call(clean, ctl.signal), timeout]);
    if (raw === null) return null;
    return validateLlmOutput(raw, clean, stripForLlm(normalized), custom);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
