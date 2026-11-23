import type { Lang } from '../src/types';

/** Messages that exist only in the real (Phase 2) app. Placeholders: {doctor} {clinic} {patient}. */
export interface ServerStrings {
  consent: string;
  consentPartner: string;
  agree: string;
  decline: string;
  consentThanks: string;
  consentDeclined: string;
  restarted: string;
  audioReply: string;
  recordsCaption: string;
  recordsNone: string;
  pdf: { title: string; patient: string; visit: string; doctor: string; adherence: string; taken: string; missed: string; generated: string };
}

export const S: Record<Lang, ServerStrings> = {
  en: {
    consentPartner: '{partner} will also be asked to confirm your doses.',
    consent: '{doctor} ({clinic}) uses Rem to send your medicine plan and reminders on WhatsApp. Tap "I agree" to receive them. This also lets {doctor} see your medicine history. Reply STOP at any time to stop.',
    agree: 'I agree', decline: 'No',
    consentThanks: 'Thank you. Here is your plan.',
    consentDeclined: 'OK. You will not get messages from Rem. Reply START at any time to begin.',
    restarted: 'Welcome back. Your reminders are on again.',
    audioReply: 'I cannot listen to voice messages yet. Please tap a button or type your reply.',
    recordsCaption: 'Your medicine records from Rem.',
    recordsNone: 'No records found yet.',
    pdf: { title: 'Medicine record', patient: 'Patient', visit: 'Visit', doctor: 'Doctor', adherence: 'Doses taken', taken: 'taken', missed: 'missed', generated: 'Generated' },
  },
  hi: {
    consentPartner: '{partner} जी से भी आपकी खुराक की पुष्टि पूछी जाएगी।',
    consent: '{doctor} ({clinic}) आपकी दवा की योजना और याद दिलाने वाले संदेश WhatsApp पर भेजने के लिए Rem का उपयोग करते हैं। इन्हें पाने के लिए "मैं सहमत हूँ" दबाएं। इससे {doctor} आपकी दवाइयों का इतिहास भी देख सकेंगे। कभी भी रोकने के लिए STOP लिखें।',
    agree: 'मैं सहमत हूँ', decline: 'नहीं',
    consentThanks: 'धन्यवाद। यह रही आपकी योजना।',
    consentDeclined: 'ठीक है। आपको Rem से संदेश नहीं मिलेंगे। शुरू करने के लिए कभी भी START लिखें।',
    restarted: 'फिर से स्वागत है। आपके रिमाइंडर फिर से चालू हैं।',
    audioReply: 'मैं अभी वॉइस संदेश नहीं सुन सकता। कृपया बटन दबाएं या लिखकर जवाब दें।',
    recordsCaption: 'Rem से आपका दवा रिकॉर्ड।',
    recordsNone: 'अभी कोई रिकॉर्ड नहीं मिला।',
    pdf: { title: 'दवा रिकॉर्ड', patient: 'मरीज़', visit: 'जाँच', doctor: 'डॉक्टर', adherence: 'ली गई खुराक', taken: 'ली गई', missed: 'छूटी', generated: 'बनाया गया' },
  },
  te: {
    consentPartner: '{partner} గారిని కూడా మీ మోతాదుల గురించి అడుగుతారు.',
    consent: '{doctor} ({clinic}) మీ మందుల ప్రణాళిక మరియు గుర్తింపు సందేశాలను WhatsApp లో పంపడానికి Rem ను ఉపయోగిస్తారు. వాటిని పొందడానికి "నేను అంగీకరిస్తున్నాను" నొక్కండి. దీనివల్ల {doctor} మీ మందుల చరిత్రను కూడా చూడగలరు. ఎప్పుడైనా ఆపడానికి STOP అని పంపండి.',
    agree: 'అంగీకరిస్తున్నాను', decline: 'వద్దు',
    consentThanks: 'ధన్యవాదాలు. ఇదిగో మీ ప్రణాళిక.',
    consentDeclined: 'సరే. మీకు Rem నుండి సందేశాలు రావు. మళ్లీ మొదలుపెట్టడానికి ఎప్పుడైనా START అని పంపండి.',
    restarted: 'మళ్లీ స్వాగతం. మీ గుర్తింపులు మళ్లీ మొదలయ్యాయి.',
    audioReply: 'నేను ఇంకా వాయిస్ సందేశాలు వినలేను. దయచేసి బటన్ నొక్కండి లేదా టైప్ చేసి జవాబివ్వండి.',
    recordsCaption: 'Rem నుండి మీ మందుల రికార్డు.',
    recordsNone: 'ఇంకా ఏ రికార్డులు లేవు.',
    pdf: { title: 'మందుల రికార్డు', patient: 'రోగి', visit: 'సందర్శన', doctor: 'డాక్టర్', adherence: 'వేసుకున్న మోతాదులు', taken: 'వేసుకున్నవి', missed: 'మిస్ అయినవి', generated: 'తయారు చేసిన తేదీ' },
  },
  ta: {
    consentPartner: '{partner} அவர்களிடமும் உங்கள் மருந்துகள் பற்றி கேட்கப்படும்.',
    consent: '{doctor} ({clinic}) உங்கள் மருந்துத் திட்டத்தையும் நினைவூட்டல்களையும் WhatsApp-ல் அனுப்ப Rem-ஐப் பயன்படுத்துகிறார். அவற்றைப் பெற "நான் ஒப்புக்கொள்கிறேன்" அழுத்தவும். இதன் மூலம் {doctor} உங்கள் மருந்து வரலாற்றையும் பார்க்கலாம். எப்போது வேண்டுமானாலும் நிறுத்த STOP என அனுப்பவும்.',
    agree: 'ஒப்புக்கொள்கிறேன்', decline: 'வேண்டாம்',
    consentThanks: 'நன்றி. இதோ உங்கள் திட்டம்.',
    consentDeclined: 'சரி. Rem-இலிருந்து உங்களுக்குச் செய்திகள் வராது. தொடங்க எப்போது வேண்டுமானாலும் START என அனுப்பவும்.',
    restarted: 'மீண்டும் வருக. உங்கள் நினைவூட்டல்கள் மீண்டும் தொடங்கின.',
    audioReply: 'என்னால் இன்னும் குரல் செய்திகளைக் கேட்க முடியாது. தயவுசெய்து ஒரு பொத்தானை அழுத்தவும் அல்லது தட்டச்சு செய்யவும்.',
    recordsCaption: 'Rem-இலிருந்து உங்கள் மருந்துப் பதிவுகள்.',
    recordsNone: 'இன்னும் பதிவுகள் எதுவும் இல்லை.',
    pdf: { title: 'மருந்துப் பதிவு', patient: 'நோயாளி', visit: 'வருகை', doctor: 'மருத்துவர்', adherence: 'எடுத்த மருந்துகள்', taken: 'எடுத்தவை', missed: 'தவறியவை', generated: 'உருவாக்கப்பட்டது' },
  },
  kn: {
    consentPartner: '{partner} ಅವರನ್ನೂ ನಿಮ್ಮ ಡೋಸ್‌ಗಳ ಬಗ್ಗೆ ಕೇಳಲಾಗುತ್ತದೆ.',
    consent: '{doctor} ({clinic}) ನಿಮ್ಮ ಔಷಧಿ ಯೋಜನೆ ಮತ್ತು ನೆನಪಿನ ಸಂದೇಶಗಳನ್ನು WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಲು Rem ಅನ್ನು ಬಳಸುತ್ತಾರೆ. ಅವುಗಳನ್ನು ಪಡೆಯಲು "ನಾನು ಒಪ್ಪುತ್ತೇನೆ" ಒತ್ತಿ. ಇದರಿಂದ {doctor} ನಿಮ್ಮ ಔಷಧಿ ಇತಿಹಾಸವನ್ನೂ ನೋಡಬಹುದು. ಯಾವಾಗ ಬೇಕಾದರೂ ನಿಲ್ಲಿಸಲು STOP ಎಂದು ಕಳುಹಿಸಿ.',
    agree: 'ಒಪ್ಪುತ್ತೇನೆ', decline: 'ಬೇಡ',
    consentThanks: 'ಧನ್ಯವಾದ. ಇಲ್ಲಿದೆ ನಿಮ್ಮ ಯೋಜನೆ.',
    consentDeclined: 'ಸರಿ. ನಿಮಗೆ Rem ನಿಂದ ಸಂದೇಶಗಳು ಬರುವುದಿಲ್ಲ. ಮತ್ತೆ ಆರಂಭಿಸಲು ಯಾವಾಗ ಬೇಕಾದರೂ START ಎಂದು ಕಳುಹಿಸಿ.',
    restarted: 'ಮತ್ತೆ ಸ್ವಾಗತ. ನಿಮ್ಮ ನೆನಪಿನ ಸಂದೇಶಗಳು ಮತ್ತೆ ಆರಂಭವಾಗಿವೆ.',
    audioReply: 'ನಾನು ಇನ್ನೂ ಧ್ವನಿ ಸಂದೇಶಗಳನ್ನು ಕೇಳಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಬಟನ್ ಒತ್ತಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ ಉತ್ತರಿಸಿ.',
    recordsCaption: 'Rem ನಿಂದ ನಿಮ್ಮ ಔಷಧಿ ದಾಖಲೆಗಳು.',
    recordsNone: 'ಇನ್ನೂ ಯಾವುದೇ ದಾಖಲೆಗಳಿಲ್ಲ.',
    pdf: { title: 'ಔಷಧಿ ದಾಖಲೆ', patient: 'ರೋಗಿ', visit: 'ಭೇಟಿ', doctor: 'ವೈದ್ಯರು', adherence: 'ತೆಗೆದುಕೊಂಡ ಡೋಸ್‌ಗಳು', taken: 'ತೆಗೆದುಕೊಂಡವು', missed: 'ತಪ್ಪಿದವು', generated: 'ತಯಾರಿಸಿದ ದಿನಾಂಕ' },
  },
};
