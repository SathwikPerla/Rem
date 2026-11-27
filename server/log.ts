/**
 * The only place the server writes to the console. Everything passes through redact(), so a phone number, a patient or
 * partner name, or message text cannot reach the logs even by accident (PRODUCT_PLAN section 9: "Logs carry no patient data").
 * Log ids, counts and event names. Do not log a value you would not want printed on a wall.
 */

const SECRET_KEY = /^(name|.*name|phone.*|.*phone|text|body|message|msg|transcript|readback.*|items|companion|partner|reply|note|address|email|code|otp|token|secret|.*key|authorization|cookie)$/i;

const PATTERNS: [RegExp, string][] = [
  [/v1\.[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g, '[encrypted]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  [/(?<![\w.])(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, '[phone]'],
  [/\d{10,}/g, '[number]'],
];

export function redactText(s: string): string {
  return PATTERNS.reduce((out, [re, to]) => out.replace(re, to), s);
}

export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 4) return '[deep]';
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY.test(k) && v !== undefined && v !== null ? '[redacted]' : redact(v, depth + 1);
  return out;
}

/**
 * What is safe to say about an error: its class, a database/Node code, and where it was thrown (stack frames only).
 * The message is left out on purpose: database and library errors quote the values they choked on, and a name or a message
 * text cannot be recognised and redacted by pattern.
 */
function describeError(e: unknown): Record<string, unknown> {
  if (!(e instanceof Error)) return { error: 'unknown' };
  const code = 'code' in e && typeof e.code === 'string' ? e.code : undefined;
  const where = (e.stack ?? '').split('\n').filter((l) => l.trimStart().startsWith('at ')).slice(0, 3).map((l) => l.trim());
  return { error: e.name, errCode: code, where };
}

type Fields = Record<string, unknown>;
const line = (level: string, event: string, fields: Fields = {}) => JSON.stringify({ at: new Date().toISOString(), level, event, ...(redact(fields) as Fields) });

export const log = {
  info: (event: string, fields?: Fields) => console.log(line('info', event, fields)),
  warn: (event: string, fields?: Fields) => console.warn(line('warn', event, fields)),
  error: (event: string, err?: unknown, fields?: Fields) => console.error(line('error', event, { ...describeError(err), ...fields })),
  /** Development only: prints the login code so a developer can sign in without WhatsApp. The phone is masked. */
  devLoginCode: (maskedPhone: string, code: string) => console.log(`[rem] login code for ${maskedPhone}: ${code}`),
};
