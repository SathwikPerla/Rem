import { low } from '@rem/core';

/**
 * Keyword intents for the menu and the new commands (PRODUCT_PLAN 5.4, 5.5; 01-features 3.5). The medical / taken / stop words live in
 * @rem/core (bot.ts). Numbers 0-9 and the English words MENU, HELP, STOP, START always work in every language. Draft lists:
 * they need native-speaker sign-off, like every word list in the bot.
 */
export type CommandIntent =
  | 'menu' | 'help' | 'language' | 'today' | 'plan' | 'message_doctor' | 'records' | 'sharing' | 'helper' | 'stop_reminders'
  | 'delete_data' | 'cancel' | 'wrong_name' | 'wrong_medicine' | 'greeting' | 'social';

const has = (t: string, words: string[]) => words.some((w) => (/^[\x00-\x7F]+$/.test(w) ? new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(t) : t.includes(w)));

const MENU = ['menu', 'मेनू', 'మెనూ', 'மெனு', 'ಮೆನು'];
const GREETING = ['hi', 'hello', 'hey', 'namaste', 'namaskaram', 'namaskara', 'vanakkam', 'good morning', 'good evening', 'नमस्ते', 'नमस्कार', 'నమస్కారం', 'నమస్తే', 'வணக்கம்', 'ನಮಸ್ಕಾರ'];
const HELP = ['help', 'madad', 'sahayam', 'udhavi', 'sahaya', 'मदद', 'सहायता', 'సహాయం', 'உதவி', 'ಸಹಾಯ'];
const LANGUAGE = ['language', 'bhasha', 'bhashe', 'mozhi', 'भाषा', 'భాష', 'மொழி', 'ಭಾಷೆ'];
const TODAY = ['today', 'aaj ki dawai', 'eeroju', 'indru', 'indu', 'आज की दवा', 'ఈరోజు మందులు', 'இன்றைய மருந்து', 'ಇಂದಿನ ಔಷಧಿ'];
const PLAN = ['my plan', 'plan', 'my medicines', 'meri dawai', 'naa mandulu', 'en marundhu', 'nanna aushadhi', 'मेरी दवाइयाँ', 'మా మందులు', 'నా మందులు', 'என் மருந்துகள்', 'ನನ್ನ ಔಷಧಿಗಳು'];
const MESSAGE_DOCTOR = ['message doctor', 'message my doctor', 'tell doctor', 'tell the doctor', 'doctor ko message', 'doctor ko batao', 'डॉक्टर को बताओ', 'డాక్టర్‌కు చెప్పండి', 'டாக்டருக்கு சொல்லு', 'ಡಾಕ್ಟರಿಗೆ ಹೇಳಿ'];
const RECORDS = ['my records', 'send my records', 'send records', 'mere records', 'मेरे रिकॉर्ड', 'నా రికార్డులు', 'என் பதிவுகள்', 'ನನ್ನ ದಾಖಲೆಗಳು'];
const SHARING = ['who can see', 'who sees', 'who can see my history'];
const HELPER = ['helper', 'partner', 'sahayak', 'sahayakulu', 'udhaviyaalar', 'sahayaka', 'सहायक', 'సహాయకులు', 'உதவியாளர்', 'ಸಹಾಯಕ'];
const STOP_REMINDERS = ['stop reminders', 'stop all reminders', 'reminder band', 'रिमाइंडर बंद'];
const DELETE = ['delete my data', 'delete data', 'erase my data', 'data delete', 'mera data delete', 'मेरा डेटा हटाओ', 'నా డేటా తొలగించండి', 'என் தரவை நீக்கு', 'ನನ್ನ ಡೇಟಾ ಅಳಿಸಿ'];
const CANCEL = ['cancel', 'radd', 'raddu', 'rathu', 'रद्द', 'రద్దు', 'ரத்து', 'ರದ್ದು'];
const WRONG_NAME = ['wrong name', 'name is wrong', 'galat naam', 'naam galat', 'गलत नाम', 'తప్పు పేరు', 'தவறான பெயர்', 'ತಪ್ಪು ಹೆಸರು'];
const WRONG_MEDICINE = ['wrong medicine', 'wrong tablet', 'wrong dose', 'galat dawai', 'galat dawa', 'गलत दवा', 'తప్పు మందు', 'தவறான மருந்து', 'ತಪ್ಪು ಔಷಧಿ'];
/** Thanks, "ok" and a folded-hands emoji: no reply when nothing is pending (5.1 principle 6). */
const SOCIAL = ['thanks', 'thank you', 'thx', 'ok', 'okay', 'ok thanks', 'okay thanks', 'dhanyavad', 'dhanyavaad', 'shukriya', 'dhanyavadalu', 'nandri', 'dhanyavada', 'good night', 'धन्यवाद', 'शुक्रिया', 'ధన్యవాదాలు', 'நன்றி', 'ಧನ್ಯವಾದ', '🙏', 'theek hai', 'thik hai', 'ठीक है', 'సరే', 'சரி', 'ಸರಿ'];

const MENU_NUMBERS: Record<string, CommandIntent> = { '0': 'menu', '1': 'today', '2': 'plan', '3': 'message_doctor', '4': 'records', '5': 'sharing', '6': 'helper', '7': 'language', '8': 'stop_reminders', '9': 'help' };

/** The row ids of the main menu, in order (a row id is `menu:<intent>`). */
export const MENU_ORDER: CommandIntent[] = ['today', 'plan', 'message_doctor', 'records', 'sharing', 'helper', 'language', 'stop_reminders', 'help'];

const isSocialOnly = (t: string) => {
  const core = t.replace(/[^\p{L}\p{N}\p{M}\s🙏]/gu, ' ').replace(/\s+/g, ' ').trim();
  return core.length > 0 && (SOCIAL.includes(core) || [...core].every((c) => c === '🙏' || c === ' '));
};

/** A command word or number, or null. Whole-message matches only for the short words, so a sentence about something else is not hijacked. */
export function classifyCommand(raw: string): CommandIntent | null {
  const t = low(raw);
  if (!t) return null;
  if (MENU_NUMBERS[t]) return MENU_NUMBERS[t];
  if (has(t, DELETE)) return 'delete_data';
  if (has(t, WRONG_MEDICINE)) return 'wrong_medicine';
  if (has(t, WRONG_NAME)) return 'wrong_name';
  if (has(t, STOP_REMINDERS)) return 'stop_reminders';
  if (has(t, MESSAGE_DOCTOR)) return 'message_doctor';
  if (has(t, RECORDS)) return 'records';
  if (has(t, SHARING) && t.split(' ').length <= 5) return 'sharing';
  if (t === 'sharing') return 'sharing';
  if (isSocialOnly(t)) return 'social';
  const short = t.split(' ').length <= 3;
  if (!short) return null;
  if (has(t, MENU)) return 'menu';
  if (has(t, CANCEL)) return 'cancel';
  if (has(t, GREETING)) return 'greeting';
  if (has(t, HELP)) return 'help';
  if (has(t, LANGUAGE)) return 'language';
  if (has(t, TODAY)) return 'today';
  if (has(t, PLAN)) return 'plan';
  if (has(t, HELPER)) return 'helper';
  return null;
}
