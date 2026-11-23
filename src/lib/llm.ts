import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { API_KEY, BASE_URL, MODEL, PROVIDER, llmEnabled } from './llmConfig';
import { LlmOutput } from './llmSchema';
import { validateLlmOutput } from './llmValidate';
import type { ParseOutput } from './parser';

const SYSTEM = `You turn an Indian doctor's spoken prescription into JSON. The speech may mix English, Hindi, Telugu, Tamil and Kannada.
Rules:
- Record ONLY what the doctor said. Never add, change or suggest medicines, doses, times or durations.
- If a value is unclear or not said, use null and add an entry to "uncertain" (field: dose | times | duration | name). Never guess.
- "heard" must be copied exactly from the transcript.
- Default times: morning/after breakfast 08:00, before breakfast 07:30, afternoon/after lunch 13:30, before lunch 13:00, evening 18:00, night/after dinner 20:30, before dinner 20:00, bedtime 22:00. A clock time the doctor states uses slot "custom".
- Walk, diet, exercise and tests are type "routine". "Come back in 2 weeks with X" is type "followup" with durationValue/durationUnit and notes "X".
- Word map: subah=morning, dopahar=afternoon, shaam=evening, raat=night, sone se pehle=bedtime, khaane ke baad=after food, khaane se pehle=before food, khaali pet=empty stomach, roz=daily, din mein do baar=twice a day, goli=tablet, hafta=week, mahina=month.
- Put commands like "done", "confirm", "change X to Y" in "commands" instead of items.`;

async function callAnthropic(transcript: string): Promise<unknown> {
  const client = new Anthropic({ apiKey: API_KEY, dangerouslyAllowBrowser: true, timeout: 20_000, maxRetries: 1 });
  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low', format: zodOutputFormat(LlmOutput) },
    system: SYSTEM,
    messages: [{ role: 'user', content: transcript }],
  });
  if (res.stop_reason === 'refusal') throw new Error('refused');
  return res.parsed_output;
}

async function callOpenAiCompatible(transcript: string): Promise<unknown> {
  const res = await fetch(`${BASE_URL || 'https://api.openai.com/v1'}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({
      model: MODEL,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM + '\nReply with JSON only: {"items": [...], "uncertain": [...], "commands": [...]}' },
        { role: 'user', content: transcript },
      ],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
  const data = await res.json();
  return JSON.parse(data.choices?.[0]?.message?.content ?? '');
}


/** Returns null on any failure so the caller falls back to the rule parser. */
export async function llmParse(transcript: string, normalized: string, custom: string[]): Promise<ParseOutput | null> {
  if (!llmEnabled()) return null;
  try {
    const raw = PROVIDER === 'anthropic' ? await callAnthropic(transcript) : await callOpenAiCompatible(transcript);
    return validateLlmOutput(raw, transcript, normalized, custom);
  } catch {
    return null;
  }
}
