import type { Lang } from '@rem/core';

/** Server-side messages that are not part of the bot's own string table (bot/strings.ts) or the templates. */
export interface ServerStrings {
  consentPartner: string;
  consentThanks: string;
  consentDeclined: string;
  recordsCaption: string;
  recordsNone: string;
  pdf: { title: string; patient: string; visit: string; doctor: string; adherence: string; taken: string; missed: string; generated: string };
  /** The prescription PDF sent on WhatsApp when the doctor ends the consultation. */
  rx: { title: string; date: string; issue: string; medicines: string; followUp: string; caption: string; footer: string; link: string };
}

export const S: Record<Lang, ServerStrings> = {
  en: {
    consentPartner: '{partner} will also be asked to confirm your doses.',
    consentThanks: 'Thank you. Here is your plan.',
    consentDeclined: 'OK. You will not get messages from Rem. Reply START at any time to begin.',
    recordsCaption: 'Your medicine records from Rem.',
    recordsNone: 'No records found yet.',
    pdf: { title: 'Medicine record', patient: 'Patient', visit: 'Visit', doctor: 'Doctor', adherence: 'Doses taken', taken: 'taken', missed: 'missed', generated: 'Generated' },
    rx: { title: 'Prescription', date: 'Date', issue: 'Issue', medicines: 'Medicines', followUp: 'Follow-up', caption: 'Your prescription from {doctor}', footer: 'Sent by {doctor} through Rem. Medicine reminders come on WhatsApp.', link: 'Prescription PDF' },
  },
  hi: {
    consentPartner: '{partner} जी से भी आपकी खुराक की पुष्टि पूछी जाएगी।',
    consentThanks: 'धन्यवाद। यह रही आपकी योजना।',
    consentDeclined: 'ठीक है। आपको Rem से संदेश नहीं मिलेंगे। शुरू करने के लिए कभी भी START लिखें।',
    recordsCaption: 'Rem से आपका दवा रिकॉर्ड।',
    recordsNone: 'अभी कोई रिकॉर्ड नहीं मिला।',
    pdf: { title: 'दवा रिकॉर्ड', patient: 'मरीज़', visit: 'जाँच', doctor: 'डॉक्टर', adherence: 'ली गई खुराक', taken: 'ली गई', missed: 'छूटी', generated: 'बनाया गया' },
    rx: { title: 'पर्चा', date: 'तारीख़', issue: 'समस्या', medicines: 'दवाएँ', followUp: 'फिर से दिखाना', caption: '{doctor} का आपका पर्चा', footer: '{doctor} ने Rem से भेजा। दवा की याद WhatsApp पर आएगी।', link: 'पर्चे की PDF' },
  },
  te: {
    consentPartner: '{partner} గారిని కూడా మీ మోతాదుల గురించి అడుగుతారు.',
    consentThanks: 'ధన్యవాదాలు. ఇదిగో మీ ప్రణాళిక.',
    consentDeclined: 'సరే. మీకు Rem నుండి సందేశాలు రావు. మళ్లీ మొదలుపెట్టడానికి ఎప్పుడైనా START అని పంపండి.',
    recordsCaption: 'Rem నుండి మీ మందుల రికార్డు.',
    recordsNone: 'ఇంకా ఏ రికార్డులు లేవు.',
    pdf: { title: 'మందుల రికార్డు', patient: 'రోగి', visit: 'సందర్శన', doctor: 'డాక్టర్', adherence: 'వేసుకున్న మోతాదులు', taken: 'వేసుకున్నవి', missed: 'మిస్ అయినవి', generated: 'తయారు చేసిన తేదీ' },
    rx: { title: 'ప్రిస్క్రిప్షన్', date: 'తేదీ', issue: 'సమస్య', medicines: 'మందులు', followUp: 'మళ్లీ రావలసింది', caption: '{doctor} గారి నుండి మీ ప్రిస్క్రిప్షన్', footer: '{doctor} గారు Rem ద్వారా పంపారు. మందుల రిమైండర్లు WhatsApp లో వస్తాయి.', link: 'ప్రిస్క్రిప్షన్ PDF' },
  },
  ta: {
    consentPartner: '{partner} அவர்களிடமும் உங்கள் மருந்துகள் பற்றி கேட்கப்படும்.',
    consentThanks: 'நன்றி. இதோ உங்கள் திட்டம்.',
    consentDeclined: 'சரி. Rem-இலிருந்து உங்களுக்குச் செய்திகள் வராது. தொடங்க எப்போது வேண்டுமானாலும் START என அனுப்பவும்.',
    recordsCaption: 'Rem-இலிருந்து உங்கள் மருந்துப் பதிவுகள்.',
    recordsNone: 'இன்னும் பதிவுகள் எதுவும் இல்லை.',
    pdf: { title: 'மருந்துப் பதிவு', patient: 'நோயாளி', visit: 'வருகை', doctor: 'மருத்துவர்', adherence: 'எடுத்த மருந்துகள்', taken: 'எடுத்தவை', missed: 'தவறியவை', generated: 'உருவாக்கப்பட்டது' },
    rx: { title: 'மருந்துச் சீட்டு', date: 'தேதி', issue: 'பிரச்சனை', medicines: 'மருந்துகள்', followUp: 'மீண்டும் வர வேண்டியது', caption: '{doctor} அவர்களின் உங்கள் மருந்துச் சீட்டு', footer: '{doctor} Rem மூலம் அனுப்பியது. மருந்து நினைவூட்டல்கள் WhatsApp இல் வரும்.', link: 'மருந்துச் சீட்டு PDF' },
  },
  kn: {
    consentPartner: '{partner} ಅವರನ್ನೂ ನಿಮ್ಮ ಡೋಸ್‌ಗಳ ಬಗ್ಗೆ ಕೇಳಲಾಗುತ್ತದೆ.',
    consentThanks: 'ಧನ್ಯವಾದ. ಇಲ್ಲಿದೆ ನಿಮ್ಮ ಯೋಜನೆ.',
    consentDeclined: 'ಸರಿ. ನಿಮಗೆ Rem ನಿಂದ ಸಂದೇಶಗಳು ಬರುವುದಿಲ್ಲ. ಮತ್ತೆ ಆರಂಭಿಸಲು ಯಾವಾಗ ಬೇಕಾದರೂ START ಎಂದು ಕಳುಹಿಸಿ.',
    recordsCaption: 'Rem ನಿಂದ ನಿಮ್ಮ ಔಷಧಿ ದಾಖಲೆಗಳು.',
    recordsNone: 'ಇನ್ನೂ ಯಾವುದೇ ದಾಖಲೆಗಳಿಲ್ಲ.',
    pdf: { title: 'ಔಷಧಿ ದಾಖಲೆ', patient: 'ರೋಗಿ', visit: 'ಭೇಟಿ', doctor: 'ವೈದ್ಯರು', adherence: 'ತೆಗೆದುಕೊಂಡ ಡೋಸ್‌ಗಳು', taken: 'ತೆಗೆದುಕೊಂಡವು', missed: 'ತಪ್ಪಿದವು', generated: 'ತಯಾರಿಸಿದ ದಿನಾಂಕ' },
    rx: { title: 'ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್', date: 'ದಿನಾಂಕ', issue: 'ಸಮಸ್ಯೆ', medicines: 'ಔಷಧಿಗಳು', followUp: 'ಮತ್ತೆ ಬರಬೇಕಾದದ್ದು', caption: '{doctor} ಅವರಿಂದ ನಿಮ್ಮ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್', footer: '{doctor} Rem ಮೂಲಕ ಕಳುಹಿಸಿದ್ದಾರೆ. ಔಷಧಿ ಜ್ಞಾಪನೆಗಳು WhatsApp ನಲ್ಲಿ ಬರುತ್ತವೆ.', link: 'ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ PDF' },
  },
};
