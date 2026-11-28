import type { Lang } from '@rem/core';

/**
 * The doctor's quick replies (PRODUCT_PLAN 4.2 Inbox, 01-features E1). Fixed, pre-translated sentences: the doctor picks one and
 * Rem sends exactly that text in the patient's language. Nothing here is generated or machine-translated at send time (rule 5), and
 * nothing advises (rule 1): each line only says the doctor saw the message, or points to the clinic, or to 108.
 *
 * Session-only: a reply answers something the patient just wrote, so WhatsApp's 24-hour window is open. After 24 hours the doctor
 * is shown "Call instead" and nothing is sent (no template, so nothing to approve).
 *
 * The Hindi, Telugu, Tamil and Kannada sentences are drafts that need review by a native speaker before the pilot.
 */
export const QUICK_REPLY_KEYS = ['seen', 'call_clinic', 'come_clinic', 'come_today', 'emergency_108'] as const;
export type QuickReplyKey = (typeof QUICK_REPLY_KEYS)[number];

interface Strings {
  /** "Message from Dr {doctor} ({clinic}):" */
  prefix: (doctor: string, clinic: string) => string;
  seen: string;
  call_clinic: (phone: string) => string;
  come_clinic: string;
  come_today: string;
  emergency_108: string;
}

const T: Record<Lang, Strings> = {
  en: {
    prefix: (d, c) => `Message from Dr ${d} (${c}):`,
    seen: 'I have seen your message.',
    call_clinic: (p) => `Please call the clinic on ${p}.`,
    come_clinic: 'Please come to the clinic.',
    come_today: 'Please come to the clinic today.',
    emergency_108: 'If this is an emergency, call 108 now.',
  },
  hi: {
    prefix: (d, c) => `Dr ${d} (${c}) का संदेश:`,
    seen: 'मैंने आपका संदेश देख लिया है।',
    call_clinic: (p) => `कृपया क्लिनिक को ${p} पर फ़ोन करें।`,
    come_clinic: 'कृपया क्लिनिक आइए।',
    come_today: 'कृपया आज क्लिनिक आइए।',
    emergency_108: 'अगर यह आपातकाल है, तो अभी 108 पर फ़ोन करें।',
  },
  te: {
    prefix: (d, c) => `Dr ${d} (${c}) నుండి సందేశం:`,
    seen: 'మీ సందేశం చూశాను.',
    call_clinic: (p) => `దయచేసి క్లినిక్‌కు ${p} నంబర్‌కు ఫోన్ చేయండి.`,
    come_clinic: 'దయచేసి క్లినిక్‌కు రండి.',
    come_today: 'దయచేసి ఈ రోజు క్లినిక్‌కు రండి.',
    emergency_108: 'ఇది అత్యవసరమైతే, వెంటనే 108కు ఫోన్ చేయండి.',
  },
  ta: {
    prefix: (d, c) => `Dr ${d} (${c}) அனுப்பிய செய்தி:`,
    seen: 'உங்கள் செய்தியைப் பார்த்தேன்.',
    call_clinic: (p) => `தயவுசெய்து கிளினிக்கை ${p} என்ற எண்ணில் அழைக்கவும்.`,
    come_clinic: 'தயவுசெய்து கிளினிக்கிற்கு வாருங்கள்.',
    come_today: 'தயவுசெய்து இன்று கிளினிக்கிற்கு வாருங்கள்.',
    emergency_108: 'இது அவசரநிலை என்றால், உடனே 108-ஐ அழைக்கவும்.',
  },
  kn: {
    prefix: (d, c) => `Dr ${d} (${c}) ಅವರ ಸಂದೇಶ:`,
    seen: 'ನಿಮ್ಮ ಸಂದೇಶವನ್ನು ನೋಡಿದ್ದೇನೆ.',
    call_clinic: (p) => `ದಯವಿಟ್ಟು ಕ್ಲಿನಿಕ್‌ಗೆ ${p} ಗೆ ಕರೆ ಮಾಡಿ.`,
    come_clinic: 'ದಯವಿಟ್ಟು ಕ್ಲಿನಿಕ್‌ಗೆ ಬನ್ನಿ.',
    come_today: 'ದಯವಿಟ್ಟು ಇಂದು ಕ್ಲಿನಿಕ್‌ಗೆ ಬನ್ನಿ.',
    emergency_108: 'ಇದು ತುರ್ತು ಪರಿಸ್ಥಿತಿಯಾಗಿದ್ದರೆ, ಈಗಲೇ 108 ಗೆ ಕರೆ ಮಾಡಿ.',
  },
};

/** What the doctor reads on the button (English). */
export const QUICK_REPLY_LABELS: Record<QuickReplyKey, string> = {
  seen: 'I have seen your message',
  call_clinic: 'Please call the clinic',
  come_clinic: 'Please come to the clinic',
  come_today: 'Please come to the clinic today',
  emergency_108: 'If this is an emergency, call 108 now',
};

/** The doctor's name as patients see it: a stored "Dr. Sharma" becomes "Sharma", because "Dr" is part of the fixed sentence. */
const bareDoctor = (name: string) => name.replace(/^\s*dr\.?\s+/i, '').trim() || name;

export interface QuickReplyContext { doctor: string; clinic: string; clinicPhone: string | null }

/** The exact text the patient receives, or null when the reply needs a clinic phone the clinic has not set. */
export function quickReplyText(key: QuickReplyKey, lang: Lang, ctx: QuickReplyContext): string | null {
  const t = T[lang];
  if (key === 'call_clinic' && !ctx.clinicPhone) return null;
  const body = key === 'call_clinic' ? t.call_clinic(ctx.clinicPhone!) : t[key];
  return `${t.prefix(bareDoctor(ctx.doctor), ctx.clinic)} ${body}`;
}
