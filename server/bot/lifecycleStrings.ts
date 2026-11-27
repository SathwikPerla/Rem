import type { Lang } from '@rem/core';

/**
 * Fixed bot texts for the reminder and plan life cycle (PRODUCT_PLAN 5.3, 6, 4.2): replies to "Remind later", the helper (partner) approval,
 * a doctor stopping a medicine, away mode. Same rules as strings.ts: fixed, human-reviewed, in the person's own language (rule 5), never
 * generated, never a fallback to another language. DRAFT wording: every string needs native-speaker review before the pilot.
 * Placeholders: {time} {partner} {last4} {doctor} {medicines} {date} {phone}. Button titles are at most 20 characters (checked by the tests).
 */
export interface LifecycleStrings {
  remindAt: string;
  noMoreReminders: string;
  partnerAsk: string;
  partnerAllow: string;
  partnerDeny: string;
  partnerAsked: string;
  partnerNotAllowed: string;
  partnerAgreed: string;
  partnerNotAgreed: string;
  partnerStopped: string;
  /** "Doctor stopped this medicine". */
  stoppedMedicine: string;
  /** "Reminders only": the medicines are not changed. */
  remindersStopped: string;
  awayLine: string;
  awayLineNoPhone: string;
}

export const R: Record<Lang, LifecycleStrings> = {
  en: {
    remindAt: 'OK. I will remind you again at {time}.',
    noMoreReminders: 'Noted. I will not send another reminder for this time.',
    partnerAsk: 'Dr {doctor} suggested {partner} (number ending {last4}) as your helper. They will see the medicine name and time if you do not confirm a dose. Do you allow this?',
    partnerAllow: 'Allow',
    partnerDeny: "Don't allow",
    partnerAsked: 'OK. I have asked {partner}. Your reminders continue.',
    partnerNotAllowed: 'OK. {partner} will not be asked.',
    partnerAgreed: '{partner} has agreed to help you.',
    partnerNotAgreed: '{partner} has not agreed. Your reminders continue.',
    partnerStopped: '{partner} will no longer get messages about your medicines.',
    stoppedMedicine: 'Dr {doctor} has stopped {medicines}.',
    remindersStopped: 'Reminders for {medicines} have stopped. Your medicines are not changed. Ask Dr {doctor} before changing any medicine.',
    awayLine: 'Dr {doctor} is away until {date}. For urgent problems call {phone} or 108.',
    awayLineNoPhone: 'Dr {doctor} is away until {date}. For urgent problems call 108.',
  },
  hi: {
    remindAt: 'ठीक है। मैं {time} पर फिर याद दिलाऊँगा।',
    noMoreReminders: 'ठीक है। इस समय के लिए मैं और रिमाइंडर नहीं भेजूँगा।',
    partnerAsk: 'डॉ. {doctor} ने {partner} (नंबर के अंतिम अंक {last4}) को आपका सहायक बनाने का सुझाव दिया है। अगर आप किसी खुराक की पुष्टि नहीं करेंगे, तो उन्हें दवा का नाम और समय दिखेगा। क्या आप इसकी अनुमति देते हैं?',
    partnerAllow: 'अनुमति दें',
    partnerDeny: 'अनुमति नहीं',
    partnerAsked: 'ठीक है। मैंने {partner} से पूछ लिया है। आपके रिमाइंडर जारी रहेंगे।',
    partnerNotAllowed: 'ठीक है। {partner} से नहीं पूछा जाएगा।',
    partnerAgreed: '{partner} आपकी मदद करने के लिए सहमत हो गए हैं।',
    partnerNotAgreed: '{partner} सहमत नहीं हुए। आपके रिमाइंडर जारी रहेंगे।',
    partnerStopped: '{partner} को अब आपकी दवाइयों के बारे में संदेश नहीं मिलेंगे।',
    stoppedMedicine: 'डॉ. {doctor} ने {medicines} बंद कर दी है।',
    remindersStopped: '{medicines} के रिमाइंडर बंद हो गए हैं। आपकी दवाइयाँ नहीं बदली गई हैं। कोई भी दवा बदलने से पहले डॉ. {doctor} से पूछें।',
    awayLine: 'डॉ. {doctor} {date} तक बाहर हैं। ज़रूरी समस्या के लिए {phone} या 108 पर कॉल करें।',
    awayLineNoPhone: 'डॉ. {doctor} {date} तक बाहर हैं। ज़रूरी समस्या के लिए 108 पर कॉल करें।',
  },
  te: {
    remindAt: 'సరే. {time} కి మళ్లీ గుర్తు చేస్తాను.',
    noMoreReminders: 'సరే. ఈ సమయానికి ఇక రిమైండర్ పంపను.',
    partnerAsk: 'డా. {doctor} {partner} గారిని ({last4} తో ముగిసే నంబర్) మీ సహాయకులుగా సూచించారు. మీరు మోతాదును నిర్ధారించకపోతే వారికి మందు పేరు మరియు సమయం కనిపిస్తాయి. దీనికి మీరు అనుమతిస్తారా?',
    partnerAllow: 'అనుమతిస్తాను',
    partnerDeny: 'అనుమతించను',
    partnerAsked: 'సరే. {partner} గారిని అడిగాను. మీ రిమైండర్లు కొనసాగుతాయి.',
    partnerNotAllowed: 'సరే. {partner} గారిని అడగను.',
    partnerAgreed: '{partner} గారు మీకు సహాయం చేయడానికి అంగీకరించారు.',
    partnerNotAgreed: '{partner} గారు అంగీకరించలేదు. మీ రిమైండర్లు కొనసాగుతాయి.',
    partnerStopped: '{partner} గారికి ఇకపై మీ మందుల గురించి సందేశాలు రావు.',
    stoppedMedicine: 'డా. {doctor} {medicines} ఆపారు.',
    remindersStopped: '{medicines} రిమైండర్లు ఆగిపోయాయి. మీ మందులు మారలేదు. ఏ మందునైనా మార్చే ముందు డా. {doctor} ను అడగండి.',
    awayLine: 'డా. {doctor} {date} వరకు అందుబాటులో లేరు. అత్యవసర సమస్యలకు {phone} లేదా 108 కు కాల్ చేయండి.',
    awayLineNoPhone: 'డా. {doctor} {date} వరకు అందుబాటులో లేరు. అత్యవసర సమస్యలకు 108 కు కాల్ చేయండి.',
  },
  ta: {
    remindAt: 'சரி. {time} மணிக்கு மீண்டும் நினைவூட்டுவேன்.',
    noMoreReminders: 'சரி. இந்த நேரத்திற்கு இனி நினைவூட்டல் அனுப்ப மாட்டேன்.',
    partnerAsk: 'டாக்டர் {doctor} {partner} அவர்களை ({last4} இல் முடியும் எண்) உங்கள் உதவியாளராகப் பரிந்துரைத்துள்ளார். நீங்கள் ஒரு அளவை உறுதி செய்யாவிட்டால் அவர்களுக்கு மருந்தின் பெயரும் நேரமும் தெரியும். இதை அனுமதிக்கிறீர்களா?',
    partnerAllow: 'அனுமதி',
    partnerDeny: 'அனுமதிக்கமாட்டேன்',
    partnerAsked: 'சரி. {partner} அவர்களிடம் கேட்டுள்ளேன். உங்கள் நினைவூட்டல்கள் தொடரும்.',
    partnerNotAllowed: 'சரி. {partner} அவர்களிடம் கேட்க மாட்டேன்.',
    partnerAgreed: '{partner} அவர்கள் உங்களுக்கு உதவ ஒப்புக்கொண்டுள்ளார்.',
    partnerNotAgreed: '{partner} அவர்கள் ஒப்புக்கொள்ளவில்லை. உங்கள் நினைவூட்டல்கள் தொடரும்.',
    partnerStopped: '{partner} அவர்களுக்கு இனி உங்கள் மருந்துகள் பற்றிய செய்திகள் வராது.',
    stoppedMedicine: 'டாக்டர் {doctor} {medicines} நிறுத்தியுள்ளார்.',
    remindersStopped: '{medicines} நினைவூட்டல்கள் நின்றுவிட்டன. உங்கள் மருந்துகள் மாற்றப்படவில்லை. எந்த மருந்தையும் மாற்றுவதற்கு முன் டாக்டர் {doctor} அவர்களிடம் கேளுங்கள்.',
    awayLine: 'டாக்டர் {doctor} {date} வரை வெளியே இருக்கிறார். அவசரப் பிரச்சினைகளுக்கு {phone} அல்லது 108 ஐ அழைக்கவும்.',
    awayLineNoPhone: 'டாக்டர் {doctor} {date} வரை வெளியே இருக்கிறார். அவசரப் பிரச்சினைகளுக்கு 108 ஐ அழைக்கவும்.',
  },
  kn: {
    remindAt: 'ಸರಿ. {time} ಕ್ಕೆ ಮತ್ತೆ ನೆನಪಿಸುತ್ತೇನೆ.',
    noMoreReminders: 'ಸರಿ. ಈ ಸಮಯಕ್ಕೆ ಇನ್ನು ನೆನಪಿಸುವ ಸಂದೇಶ ಕಳುಹಿಸುವುದಿಲ್ಲ.',
    partnerAsk: 'ಡಾ. {doctor} ಅವರು {partner} ಅವರನ್ನು ({last4} ನಲ್ಲಿ ಕೊನೆಗೊಳ್ಳುವ ಸಂಖ್ಯೆ) ನಿಮ್ಮ ಸಹಾಯಕರಾಗಿ ಸೂಚಿಸಿದ್ದಾರೆ. ನೀವು ಒಂದು ಪ್ರಮಾಣವನ್ನು ದೃಢೀಕರಿಸದಿದ್ದರೆ ಅವರಿಗೆ ಔಷಧಿಯ ಹೆಸರು ಮತ್ತು ಸಮಯ ಕಾಣಿಸುತ್ತದೆ. ಇದಕ್ಕೆ ನೀವು ಅನುಮತಿಸುತ್ತೀರಾ?',
    partnerAllow: 'ಅನುಮತಿಸಿ',
    partnerDeny: 'ಅನುಮತಿಸುವುದಿಲ್ಲ',
    partnerAsked: 'ಸರಿ. {partner} ಅವರನ್ನು ಕೇಳಿದ್ದೇನೆ. ನಿಮ್ಮ ನೆನಪಿನ ಸಂದೇಶಗಳು ಮುಂದುವರಿಯುತ್ತವೆ.',
    partnerNotAllowed: 'ಸರಿ. {partner} ಅವರನ್ನು ಕೇಳುವುದಿಲ್ಲ.',
    partnerAgreed: '{partner} ಅವರು ನಿಮಗೆ ಸಹಾಯ ಮಾಡಲು ಒಪ್ಪಿದ್ದಾರೆ.',
    partnerNotAgreed: '{partner} ಅವರು ಒಪ್ಪಲಿಲ್ಲ. ನಿಮ್ಮ ನೆನಪಿನ ಸಂದೇಶಗಳು ಮುಂದುವರಿಯುತ್ತವೆ.',
    partnerStopped: '{partner} ಅವರಿಗೆ ಇನ್ನು ಮುಂದೆ ನಿಮ್ಮ ಔಷಧಿಗಳ ಬಗ್ಗೆ ಸಂದೇಶಗಳು ಬರುವುದಿಲ್ಲ.',
    stoppedMedicine: 'ಡಾ. {doctor} ಅವರು {medicines} ನಿಲ್ಲಿಸಿದ್ದಾರೆ.',
    remindersStopped: '{medicines} ನೆನಪಿನ ಸಂದೇಶಗಳು ನಿಂತಿವೆ. ನಿಮ್ಮ ಔಷಧಿಗಳು ಬದಲಾಗಿಲ್ಲ. ಯಾವುದೇ ಔಷಧಿ ಬದಲಾಯಿಸುವ ಮೊದಲು ಡಾ. {doctor} ಅವರನ್ನು ಕೇಳಿ.',
    awayLine: 'ಡಾ. {doctor} ಅವರು {date} ವರೆಗೆ ಲಭ್ಯವಿಲ್ಲ. ತುರ್ತು ಸಮಸ್ಯೆಗಳಿಗೆ {phone} ಅಥವಾ 108 ಗೆ ಕರೆ ಮಾಡಿ.',
    awayLineNoPhone: 'ಡಾ. {doctor} ಅವರು {date} ವರೆಗೆ ಲಭ್ಯವಿಲ್ಲ. ತುರ್ತು ಸಮಸ್ಯೆಗಳಿಗೆ 108 ಗೆ ಕರೆ ಮಾಡಿ.',
  },
};
