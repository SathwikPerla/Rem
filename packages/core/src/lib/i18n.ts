import type { DoseSlot, DurationUnit, Item, Lang, Repeat, Slot } from '../types';
import { fmt12 } from './item';

export const LANGS: Lang[] = ['en', 'hi', 'te', 'ta', 'kn'];
export const LANG_NAME: Record<Lang, string> = { en: 'English', hi: 'Hindi', te: 'Telugu', ta: 'Tamil', kn: 'Kannada' };
export const LANG_BCP: Record<Lang, string> = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN' };

type MealSlot = 'morning' | 'afternoon' | 'night';
type AnySlot = Exclude<Slot, 'custom'>;
/** [singular (n = 1), plural]; {n} is the number. */
type OneMany = [string, string];

export interface Strings {
  taken: string;
  done: string;
  remindLater: string;
  yes: string;
  no: string;
  tablet: string;
  tablets: string;
  units: Record<'minutes' | 'hours' | 'km' | 'steps', string>;
  doseUnits: Record<'mg' | 'mcg' | 'g' | 'ml' | 'units' | 'IU', string>;
  /** Time-of-day words used instead of AM/PM ("రాత్రి 8:30"). Empty for English. */
  dayPart: { morning: string; afternoon: string; evening: string; night: string } | null;
  /** Sentence separator ("। " in Hindi). */
  stop: string;
  voiceNote: string;
  greeting: string; // {patient} {doctor}
  planFooter: string; // {taken}
  /** Headings for the doctor's accepted advice lines sent with the plan. */
  eatHeader: string;
  avoidHeader: string;
  adviceHeader: string;
  after: Record<MealSlot, string>;
  before: Record<MealSlot, string>;
  at: Record<AnySlot, string>;
  every: Record<AnySlot, string>;
  afterFood: string;
  beforeFood: string;
  forDur: Record<DurationUnit, OneMany>;
  comeBackIn: Record<DurationUnit, OneMany>;
  bring: string; // {x}
  followupReminder: string; // {doctor} {bring}
  /** Keyed by lowercase routine name. */
  routine: Record<string, string>;
  ackTaken: string;
  ackLater: string;
  unclear: string; // {taken} {later}
  medical: string; // {doctor}
  emergency: string;
  selfHarm: string;
  nothingDue: string;
  partnerIntro: string; // {partner} {patient} {doctor}
  partnerCheck: string; // {patient} {medicine} {time}
  partnerNo: string; // {patient}
  partnerPatientTook: string; // {patient} {medicine} {time}
  partnerUnclear: string; // {yes} {no}
  shareOn: string; // {doctor}
  shareOff: string; // {doctor}
  confirmed: string;
  missed: string;
  noVoice: string;
}

const ROUTINES_EN = { walk: 'Walk', exercise: 'Exercise', yoga: 'Yoga', jogging: 'Jogging', running: 'Running', swimming: 'Swimming', cycling: 'Cycling', diet: 'Diet', meditation: 'Meditation', pranayam: 'Pranayam', 'no sugar': 'No sugar' };

export const T: Record<Lang, Strings> = {
  en: {
    taken: 'Taken', done: 'Done', remindLater: 'Remind later', yes: 'Yes', no: 'No',
    tablet: 'tablet', tablets: 'tablets',
    units: { minutes: 'minutes', hours: 'hours', km: 'km', steps: 'steps' },
    doseUnits: { mg: 'mg', mcg: 'mcg', g: 'g', ml: 'ml', units: 'units', IU: 'IU' },
    dayPart: null, stop: '. ',
    voiceNote: 'Voice message',
    greeting: 'Hello {patient}, {doctor} has sent your medicine plan:',
    planFooter: 'I will remind you at each time. After taking your medicine, please tap "{taken}".',
    eatHeader: 'Foods to have:',
    avoidHeader: 'Avoid:',
    adviceHeader: "Doctor's advice:",
    after: { morning: 'after breakfast', afternoon: 'after lunch', night: 'after dinner' },
    before: { morning: 'before breakfast', afternoon: 'before lunch', night: 'before dinner' },
    at: { morning: 'in the morning', afternoon: 'in the afternoon', evening: 'in the evening', night: 'at night', bedtime: 'at bedtime' },
    every: { morning: 'every morning', afternoon: 'every afternoon', evening: 'every evening', night: 'every night', bedtime: 'every night at bedtime' },
    afterFood: 'after food', beforeFood: 'before food',
    forDur: { day: ['for 1 day', 'for {n} days'], week: ['for 1 week', 'for {n} weeks'], month: ['for 1 month', 'for {n} months'] },
    comeBackIn: { day: ['Come back in 1 day', 'Come back in {n} days'], week: ['Come back in 1 week', 'Come back in {n} weeks'], month: ['Come back in 1 month', 'Come back in {n} months'] },
    bring: 'Bring: {x}',
    followupReminder: 'Reminder: your visit to {doctor} is tomorrow.{bring}',
    routine: ROUTINES_EN,
    ackTaken: 'Thank you. Noted. ✅', ackLater: 'OK, I will remind you again in 15 minutes.',
    unclear: 'Please tap "{taken}" or "{later}".',
    medical: 'Please ask {doctor}. I have told the doctor.',
    emergency: 'If this is an emergency, call 108 now.',
    selfHarm: 'You are not alone. Please call Tele-MANAS 14416 (free, 24 hours) or 108 now.',
    nothingDue: 'No medicine is due right now.',
    partnerIntro: "Hello {partner}. {doctor} has added you as a support person for {patient}'s medicines. If {patient} does not confirm a dose within 15 minutes, I will ask you. Please answer Yes or No. Reply STOP to stop these messages.",
    partnerCheck: 'Has {patient} taken {medicine} ({time})?',
    partnerNo: 'Noted. I will keep reminding {patient}.',
    partnerPatientTook: '{patient} has taken {medicine} ({time}). Thank you.',
    partnerUnclear: 'Please tap "{yes}" or "{no}".',
    shareOn: 'OK. {doctor} can now see your history.', shareOff: 'OK. {doctor} can no longer see your history.',
    confirmed: '✓ Confirmed', missed: '✗ Missed', noVoice: 'Voice not available on this device',
  },
  hi: {
    taken: 'ले लिया', done: 'हो गया', remindLater: 'बाद में याद दिलाएँ', yes: 'हाँ', no: 'नहीं',
    tablet: 'गोली', tablets: 'गोलियाँ',
    units: { minutes: 'मिनट', hours: 'घंटे', km: 'किलोमीटर', steps: 'कदम' },
    doseUnits: { mg: 'मि.ग्रा.', mcg: 'माइक्रोग्राम', g: 'ग्राम', ml: 'मि.ली.', units: 'यूनिट', IU: 'IU' },
    dayPart: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम', night: 'रात' }, stop: '। ',
    voiceNote: 'वॉइस संदेश',
    greeting: 'नमस्ते {patient} जी, {doctor} ने आपकी दवाइयों की यह योजना भेजी है:',
    planFooter: 'हर दवा के समय मैं आपको याद दिलाऊँगा। दवा लेने के बाद "{taken}" दबाएँ।',
    eatHeader: 'ये खाएँ:',
    avoidHeader: 'इनसे बचें:',
    adviceHeader: "डॉक्टर की सलाह:",
    after: { morning: 'नाश्ते के बाद', afternoon: 'दोपहर के खाने के बाद', night: 'रात के खाने के बाद' },
    before: { morning: 'नाश्ते से पहले', afternoon: 'दोपहर के खाने से पहले', night: 'रात के खाने से पहले' },
    at: { morning: 'सुबह', afternoon: 'दोपहर में', evening: 'शाम को', night: 'रात को', bedtime: 'सोने से पहले' },
    every: { morning: 'हर सुबह', afternoon: 'हर दोपहर', evening: 'हर शाम', night: 'हर रात', bedtime: 'हर रात सोने से पहले' },
    afterFood: 'खाने के बाद', beforeFood: 'खाने से पहले',
    forDur: { day: ['1 दिन तक', '{n} दिन तक'], week: ['1 हफ्ते तक', '{n} हफ्ते तक'], month: ['1 महीने तक', '{n} महीने तक'] },
    comeBackIn: { day: ['1 दिन बाद दोबारा आइए', '{n} दिन बाद दोबारा आइए'], week: ['1 हफ्ते बाद दोबारा आइए', '{n} हफ्ते बाद दोबारा आइए'], month: ['1 महीने बाद दोबारा आइए', '{n} महीने बाद दोबारा आइए'] },
    bring: 'साथ लाएँ: {x}',
    followupReminder: 'याद दिलाना: कल {doctor} के पास आपकी जाँच है।{bring}',
    routine: { walk: 'पैदल चलना', exercise: 'व्यायाम', yoga: 'योग', jogging: 'जॉगिंग', running: 'दौड़ना', swimming: 'तैराकी', cycling: 'साइकिल चलाना', diet: 'खान-पान', meditation: 'ध्यान', pranayam: 'प्राणायाम', 'no sugar': 'चीनी नहीं' },
    ackTaken: 'धन्यवाद। दर्ज कर लिया। ✅', ackLater: 'ठीक है, मैं 15 मिनट बाद फिर याद दिलाऊँगा।',
    unclear: 'कृपया "{taken}" या "{later}" दबाएँ।',
    medical: 'कृपया {doctor} से पूछें। मैंने डॉक्टर को बता दिया है।',
    emergency: 'अगर यह आपातकाल है, तो अभी 108 पर कॉल करें।',
    selfHarm: 'आप अकेले नहीं हैं। कृपया अभी टेली-मानस 14416 (मुफ़्त, 24 घंटे) या 108 पर कॉल करें।',
    nothingDue: 'अभी कोई दवा लेनी बाकी नहीं है।',
    partnerIntro: 'नमस्ते {partner} जी। {doctor} ने आपको {patient} जी की दवाइयों के लिए सहायक के रूप में जोड़ा है। अगर {patient} जी 15 मिनट में दवा लेने की पुष्टि नहीं करते, तो मैं आपसे पूछूँगा। कृपया हाँ या नहीं में जवाब दें। ये संदेश रोकने के लिए STOP लिखें।',
    partnerCheck: 'क्या {patient} जी ने {medicine} ({time}) ले ली है?',
    partnerNo: 'ठीक है। मैं {patient} जी को याद दिलाता रहूँगा।',
    partnerPatientTook: '{patient} जी ने {medicine} ({time}) ले ली है। धन्यवाद।',
    partnerUnclear: 'कृपया "{yes}" या "{no}" दबाएँ।',
    shareOn: 'ठीक है। अब {doctor} आपका इतिहास देख सकते हैं।', shareOff: 'ठीक है। अब {doctor} आपका इतिहास नहीं देख सकते।',
    confirmed: '✓ पुष्टि हो गई', missed: '✗ छूट गई', noVoice: 'इस फ़ोन पर आवाज़ उपलब्ध नहीं है',
  },
  te: {
    taken: 'వేసుకున్నాను', done: 'చేశాను', remindLater: 'తర్వాత గుర్తు చేయండి', yes: 'అవును', no: 'లేదు',
    tablet: 'మాత్ర', tablets: 'మాత్రలు',
    units: { minutes: 'నిమిషాలు', hours: 'గంటలు', km: 'కిలోమీటర్లు', steps: 'అడుగులు' },
    doseUnits: { mg: 'మి.గ్రా.', mcg: 'మైక్రోగ్రాములు', g: 'గ్రాములు', ml: 'మి.లీ.', units: 'యూనిట్లు', IU: 'IU' },
    dayPart: { morning: 'ఉదయం', afternoon: 'మధ్యాహ్నం', evening: 'సాయంత్రం', night: 'రాత్రి' }, stop: '. ',
    voiceNote: 'వాయిస్ సందేశం',
    greeting: 'నమస్కారం {patient} గారు, {doctor} గారు మీ కోసం ఈ మందుల వివరాలు పంపారు:',
    planFooter: 'ప్రతి సమయానికి నేను గుర్తు చేస్తాను. మందు వేసుకున్న తర్వాత "{taken}" నొక్కండి.',
    eatHeader: 'ఇవి తినండి:',
    avoidHeader: 'వీటిని మానుకోండి:',
    adviceHeader: "డాక్టర్ గారి సలహా:",
    after: { morning: 'ఉదయం టిఫిన్ తర్వాత', afternoon: 'మధ్యాహ్న భోజనం తర్వాత', night: 'రాత్రి భోజనం తర్వాత' },
    before: { morning: 'ఉదయం టిఫిన్ ముందు', afternoon: 'మధ్యాహ్న భోజనానికి ముందు', night: 'రాత్రి భోజనానికి ముందు' },
    at: { morning: 'ఉదయం', afternoon: 'మధ్యాహ్నం', evening: 'సాయంత్రం', night: 'రాత్రి', bedtime: 'పడుకునే ముందు' },
    every: { morning: 'ప్రతి ఉదయం', afternoon: 'ప్రతి మధ్యాహ్నం', evening: 'ప్రతి సాయంత్రం', night: 'ప్రతి రాత్రి', bedtime: 'ప్రతి రాత్రి పడుకునే ముందు' },
    afterFood: 'భోజనం తర్వాత', beforeFood: 'భోజనానికి ముందు',
    forDur: { day: ['1 రోజు పాటు', '{n} రోజుల పాటు'], week: ['1 వారం పాటు', '{n} వారాల పాటు'], month: ['1 నెల పాటు', '{n} నెలల పాటు'] },
    comeBackIn: { day: ['1 రోజు తర్వాత మళ్లీ రండి', '{n} రోజుల తర్వాత మళ్లీ రండి'], week: ['1 వారం తర్వాత మళ్లీ రండి', '{n} వారాల తర్వాత మళ్లీ రండి'], month: ['1 నెల తర్వాత మళ్లీ రండి', '{n} నెలల తర్వాత మళ్లీ రండి'] },
    bring: 'తీసుకురండి: {x}',
    followupReminder: 'గుర్తు: రేపు {doctor} గారి దగ్గర మీ పరీక్ష ఉంది.{bring}',
    routine: { walk: 'నడక', exercise: 'వ్యాయామం', yoga: 'యోగా', jogging: 'జాగింగ్', running: 'పరుగు', swimming: 'ఈత', cycling: 'సైకిల్ తొక్కడం', diet: 'ఆహార నియమం', meditation: 'ధ్యానం', pranayam: 'ప్రాణాయామం', 'no sugar': 'చక్కెర వద్దు' },
    ackTaken: 'ధన్యవాదాలు. నమోదు చేశాను. ✅', ackLater: 'సరే, 15 నిమిషాల తర్వాత మళ్లీ గుర్తు చేస్తాను.',
    unclear: 'దయచేసి "{taken}" లేదా "{later}" నొక్కండి.',
    medical: 'దయచేసి {doctor} గారిని అడగండి. నేను డాక్టర్ గారికి తెలియజేశాను.',
    emergency: 'ఇది అత్యవసరం అయితే, వెంటనే 108 కి కాల్ చేయండి.',
    selfHarm: 'మీరు ఒంటరి కాదు. దయచేసి ఇప్పుడే టెలి-మానస్ 14416 (ఉచితం, 24 గంటలు) లేదా 108 కి కాల్ చేయండి.',
    nothingDue: 'ప్రస్తుతం వేసుకోవాల్సిన మందు ఏదీ లేదు.',
    partnerIntro: 'నమస్కారం {partner} గారు. {doctor} గారు మిమ్మల్ని {patient} గారి మందుల విషయంలో సహాయకులుగా చేర్చారు. {patient} గారు 15 నిమిషాల్లో మందు వేసుకున్నట్టు చెప్పకపోతే, మిమ్మల్ని అడుగుతాను. దయచేసి అవును లేదా లేదు అని చెప్పండి. ఈ సందేశాలు ఆపడానికి STOP అని పంపండి.',
    partnerCheck: '{patient} గారు {medicine} ({time}) వేసుకున్నారా?',
    partnerNo: 'సరే. {patient} గారికి గుర్తు చేస్తూనే ఉంటాను.',
    partnerPatientTook: '{patient} గారు {medicine} ({time}) వేసుకున్నారు. ధన్యవాదాలు.',
    partnerUnclear: 'దయచేసి "{yes}" లేదా "{no}" నొక్కండి.',
    shareOn: 'సరే. ఇప్పుడు {doctor} గారు మీ చరిత్రను చూడగలరు.', shareOff: 'సరే. ఇకపై {doctor} గారు మీ చరిత్రను చూడలేరు.',
    confirmed: '✓ నిర్ధారించారు', missed: '✗ మిస్ అయింది', noVoice: 'ఈ ఫోన్‌లో వాయిస్ అందుబాటులో లేదు',
  },
  ta: {
    taken: 'எடுத்துக்கொண்டேன்', done: 'முடிந்தது', remindLater: 'பிறகு நினைவூட்டவும்', yes: 'ஆம்', no: 'இல்லை',
    tablet: 'மாத்திரை', tablets: 'மாத்திரைகள்',
    units: { minutes: 'நிமிடங்கள்', hours: 'மணி நேரம்', km: 'கிலோமீட்டர்', steps: 'அடிகள்' },
    doseUnits: { mg: 'மி.கி.', mcg: 'மைக்ரோகிராம்', g: 'கிராம்', ml: 'மி.லி.', units: 'யூனிட்', IU: 'IU' },
    dayPart: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை', night: 'இரவு' }, stop: '. ',
    voiceNote: 'குரல் செய்தி',
    greeting: 'வணக்கம் {patient}, {doctor} உங்களுக்கான மருந்துத் திட்டத்தை அனுப்பியுள்ளார்:',
    planFooter: 'ஒவ்வொரு நேரத்திலும் நான் நினைவூட்டுவேன். மருந்து எடுத்த பிறகு "{taken}" அழுத்தவும்.',
    eatHeader: 'சாப்பிட வேண்டியவை:',
    avoidHeader: 'தவிர்க்க வேண்டியவை:',
    adviceHeader: "மருத்துவரின் அறிவுரை:",
    after: { morning: 'காலை உணவுக்குப் பிறகு', afternoon: 'மதிய உணவுக்குப் பிறகு', night: 'இரவு உணவுக்குப் பிறகு' },
    before: { morning: 'காலை உணவுக்கு முன்', afternoon: 'மதிய உணவுக்கு முன்', night: 'இரவு உணவுக்கு முன்' },
    at: { morning: 'காலையில்', afternoon: 'மதியம்', evening: 'மாலையில்', night: 'இரவில்', bedtime: 'படுக்கும் முன்' },
    every: { morning: 'தினமும் காலை', afternoon: 'தினமும் மதியம்', evening: 'தினமும் மாலை', night: 'தினமும் இரவு', bedtime: 'தினமும் படுக்கும் முன்' },
    afterFood: 'உணவுக்குப் பிறகு', beforeFood: 'உணவுக்கு முன்',
    forDur: { day: ['1 நாளுக்கு', '{n} நாட்களுக்கு'], week: ['1 வாரத்துக்கு', '{n} வாரங்களுக்கு'], month: ['1 மாதத்துக்கு', '{n} மாதங்களுக்கு'] },
    comeBackIn: { day: ['1 நாள் கழித்து மீண்டும் வரவும்', '{n} நாட்கள் கழித்து மீண்டும் வரவும்'], week: ['1 வாரம் கழித்து மீண்டும் வரவும்', '{n} வாரங்கள் கழித்து மீண்டும் வரவும்'], month: ['1 மாதம் கழித்து மீண்டும் வரவும்', '{n} மாதங்கள் கழித்து மீண்டும் வரவும்'] },
    bring: 'கொண்டு வரவும்: {x}',
    followupReminder: 'நினைவூட்டல்: நாளை {doctor} அவர்களிடம் உங்கள் பரிசோதனை உள்ளது.{bring}',
    routine: { walk: 'நடைப்பயிற்சி', exercise: 'உடற்பயிற்சி', yoga: 'யோகா', jogging: 'ஜாகிங்', running: 'ஓட்டம்', swimming: 'நீச்சல்', cycling: 'சைக்கிள் ஓட்டுதல்', diet: 'உணவுக் கட்டுப்பாடு', meditation: 'தியானம்', pranayam: 'பிராணாயாமம்', 'no sugar': 'சர்க்கரை வேண்டாம்' },
    ackTaken: 'நன்றி. பதிவு செய்தேன். ✅', ackLater: 'சரி, 15 நிமிடங்களில் மீண்டும் நினைவூட்டுவேன்.',
    unclear: 'தயவுசெய்து "{taken}" அல்லது "{later}" அழுத்தவும்.',
    medical: 'தயவுசெய்து {doctor} அவர்களிடம் கேளுங்கள். நான் மருத்துவரிடம் தெரிவித்துவிட்டேன்.',
    emergency: 'இது அவசரநிலை என்றால், உடனே 108 ஐ அழைக்கவும்.',
    selfHarm: 'நீங்கள் தனியாக இல்லை. தயவுசெய்து இப்போதே டெலி-மனஸ் 14416 (இலவசம், 24 மணி நேரம்) அல்லது 108 ஐ அழைக்கவும்.',
    nothingDue: 'இப்போது எடுக்க வேண்டிய மருந்து எதுவும் இல்லை.',
    partnerIntro: 'வணக்கம் {partner}. {doctor} உங்களை {patient} அவர்களின் மருந்துகளுக்கான உதவியாளராகச் சேர்த்துள்ளார். {patient} 15 நிமிடங்களுக்குள் உறுதிப்படுத்தவில்லை என்றால், நான் உங்களிடம் கேட்பேன். தயவுசெய்து ஆம் அல்லது இல்லை என்று பதிலளிக்கவும். இந்தச் செய்திகளை நிறுத்த STOP என அனுப்பவும்.',
    partnerCheck: '{patient} {medicine} ({time}) எடுத்துக்கொண்டாரா?',
    partnerNo: 'சரி. {patient} அவர்களுக்குத் தொடர்ந்து நினைவூட்டுவேன்.',
    partnerPatientTook: '{patient} {medicine} ({time}) எடுத்துக்கொண்டார். நன்றி.',
    partnerUnclear: 'தயவுசெய்து "{yes}" அல்லது "{no}" அழுத்தவும்.',
    shareOn: 'சரி. இப்போது {doctor} உங்கள் வரலாற்றைப் பார்க்கலாம்.', shareOff: 'சரி. இனி {doctor} உங்கள் வரலாற்றைப் பார்க்க முடியாது.',
    confirmed: '✓ உறுதிசெய்யப்பட்டது', missed: '✗ தவறியது', noVoice: 'இந்த போனில் குரல் வசதி இல்லை',
  },
  kn: {
    taken: 'ತೆಗೆದುಕೊಂಡೆ', done: 'ಆಯಿತು', remindLater: 'ನಂತರ ನೆನಪಿಸಿ', yes: 'ಹೌದು', no: 'ಇಲ್ಲ',
    tablet: 'ಮಾತ್ರೆ', tablets: 'ಮಾತ್ರೆಗಳು',
    units: { minutes: 'ನಿಮಿಷಗಳು', hours: 'ಗಂಟೆಗಳು', km: 'ಕಿಲೋಮೀಟರ್', steps: 'ಹೆಜ್ಜೆಗಳು' },
    doseUnits: { mg: 'ಮಿ.ಗ್ರಾಂ', mcg: 'ಮೈಕ್ರೋಗ್ರಾಂ', g: 'ಗ್ರಾಂ', ml: 'ಮಿ.ಲೀ', units: 'ಯೂನಿಟ್', IU: 'IU' },
    dayPart: { morning: 'ಬೆಳಿಗ್ಗೆ', afternoon: 'ಮಧ್ಯಾಹ್ನ', evening: 'ಸಂಜೆ', night: 'ರಾತ್ರಿ' }, stop: '. ',
    voiceNote: 'ಧ್ವನಿ ಸಂದೇಶ',
    greeting: 'ನಮಸ್ಕಾರ {patient} ಅವರೇ, {doctor} ಅವರು ನಿಮ್ಮ ಔಷಧಿಗಳ ಯೋಜನೆಯನ್ನು ಕಳುಹಿಸಿದ್ದಾರೆ:',
    planFooter: 'ಪ್ರತಿ ಸಮಯಕ್ಕೆ ನಾನು ನೆನಪಿಸುತ್ತೇನೆ. ಮಾತ್ರೆ ತೆಗೆದುಕೊಂಡ ನಂತರ "{taken}" ಒತ್ತಿ.',
    eatHeader: 'ಇವುಗಳನ್ನು ತಿನ್ನಿ:',
    avoidHeader: 'ಇವುಗಳನ್ನು ತಪ್ಪಿಸಿ:',
    adviceHeader: "ವೈದ್ಯರ ಸಲಹೆ:",
    after: { morning: 'ಬೆಳಗಿನ ತಿಂಡಿಯ ನಂತರ', afternoon: 'ಮಧ್ಯಾಹ್ನದ ಊಟದ ನಂತರ', night: 'ರಾತ್ರಿ ಊಟದ ನಂತರ' },
    before: { morning: 'ಬೆಳಗಿನ ತಿಂಡಿಗೆ ಮುಂಚೆ', afternoon: 'ಮಧ್ಯಾಹ್ನದ ಊಟಕ್ಕೆ ಮುಂಚೆ', night: 'ರಾತ್ರಿ ಊಟಕ್ಕೆ ಮುಂಚೆ' },
    at: { morning: 'ಬೆಳಿಗ್ಗೆ', afternoon: 'ಮಧ್ಯಾಹ್ನ', evening: 'ಸಂಜೆ', night: 'ರಾತ್ರಿ', bedtime: 'ಮಲಗುವ ಮೊದಲು' },
    every: { morning: 'ಪ್ರತಿ ಬೆಳಿಗ್ಗೆ', afternoon: 'ಪ್ರತಿ ಮಧ್ಯಾಹ್ನ', evening: 'ಪ್ರತಿ ಸಂಜೆ', night: 'ಪ್ರತಿ ರಾತ್ರಿ', bedtime: 'ಪ್ರತಿ ರಾತ್ರಿ ಮಲಗುವ ಮೊದಲು' },
    afterFood: 'ಊಟದ ನಂತರ', beforeFood: 'ಊಟಕ್ಕೆ ಮುಂಚೆ',
    forDur: { day: ['1 ದಿನ', '{n} ದಿನಗಳ ಕಾಲ'], week: ['1 ವಾರ', '{n} ವಾರಗಳ ಕಾಲ'], month: ['1 ತಿಂಗಳು', '{n} ತಿಂಗಳ ಕಾಲ'] },
    comeBackIn: { day: ['1 ದಿನದ ನಂತರ ಮತ್ತೆ ಬನ್ನಿ', '{n} ದಿನಗಳ ನಂತರ ಮತ್ತೆ ಬನ್ನಿ'], week: ['1 ವಾರದ ನಂತರ ಮತ್ತೆ ಬನ್ನಿ', '{n} ವಾರಗಳ ನಂತರ ಮತ್ತೆ ಬನ್ನಿ'], month: ['1 ತಿಂಗಳ ನಂತರ ಮತ್ತೆ ಬನ್ನಿ', '{n} ತಿಂಗಳ ನಂತರ ಮತ್ತೆ ಬನ್ನಿ'] },
    bring: 'ತನ್ನಿ: {x}',
    followupReminder: 'ನೆನಪಿಡಿ: ನಾಳೆ {doctor} ಅವರ ಬಳಿ ನಿಮ್ಮ ಭೇಟಿ ಇದೆ.{bring}',
    routine: { walk: 'ನಡಿಗೆ', exercise: 'ವ್ಯಾಯಾಮ', yoga: 'ಯೋಗ', jogging: 'ಜಾಗಿಂಗ್', running: 'ಓಟ', swimming: 'ಈಜು', cycling: 'ಸೈಕಲ್ ಸವಾರಿ', diet: 'ಆಹಾರ ಪಥ್ಯ', meditation: 'ಧ್ಯಾನ', pranayam: 'ಪ್ರಾಣಾಯಾಮ', 'no sugar': 'ಸಕ್ಕರೆ ಬೇಡ' },
    ackTaken: 'ಧನ್ಯವಾದ. ದಾಖಲಿಸಿದ್ದೇನೆ. ✅', ackLater: 'ಸರಿ, 15 ನಿಮಿಷಗಳಲ್ಲಿ ಮತ್ತೆ ನೆನಪಿಸುತ್ತೇನೆ.',
    unclear: 'ದಯವಿಟ್ಟು "{taken}" ಅಥವಾ "{later}" ಒತ್ತಿ.',
    medical: 'ದಯವಿಟ್ಟು {doctor} ಅವರನ್ನು ಕೇಳಿ. ನಾನು ವೈದ್ಯರಿಗೆ ತಿಳಿಸಿದ್ದೇನೆ.',
    emergency: 'ಇದು ತುರ್ತು ಪರಿಸ್ಥಿತಿಯಾದರೆ, ಈಗಲೇ 108 ಗೆ ಕರೆ ಮಾಡಿ.',
    selfHarm: 'ನೀವು ಒಬ್ಬಂಟಿಯಲ್ಲ. ದಯವಿಟ್ಟು ಈಗಲೇ ಟೆಲಿ-ಮಾನಸ್ 14416 (ಉಚಿತ, 24 ಗಂಟೆ) ಅಥವಾ 108 ಗೆ ಕರೆ ಮಾಡಿ.',
    nothingDue: 'ಈಗ ತೆಗೆದುಕೊಳ್ಳಬೇಕಾದ ಔಷಧಿ ಯಾವುದೂ ಇಲ್ಲ.',
    partnerIntro: 'ನಮಸ್ಕಾರ {partner} ಅವರೇ. {doctor} ಅವರು ನಿಮ್ಮನ್ನು {patient} ಅವರ ಔಷಧಿಗಳಿಗೆ ಸಹಾಯಕರಾಗಿ ಸೇರಿಸಿದ್ದಾರೆ. {patient} ಅವರು 15 ನಿಮಿಷಗಳಲ್ಲಿ ದೃಢೀಕರಿಸದಿದ್ದರೆ, ನಾನು ನಿಮ್ಮನ್ನು ಕೇಳುತ್ತೇನೆ. ದಯವಿಟ್ಟು ಹೌದು ಅಥವಾ ಇಲ್ಲ ಎಂದು ಉತ್ತರಿಸಿ. ಈ ಸಂದೇಶಗಳನ್ನು ನಿಲ್ಲಿಸಲು STOP ಎಂದು ಕಳುಹಿಸಿ.',
    partnerCheck: '{patient} ಅವರು {medicine} ({time}) ತೆಗೆದುಕೊಂಡರೇ?',
    partnerNo: 'ಸರಿ. {patient} ಅವರಿಗೆ ನೆನಪಿಸುತ್ತಲೇ ಇರುತ್ತೇನೆ.',
    partnerPatientTook: '{patient} ಅವರು {medicine} ({time}) ತೆಗೆದುಕೊಂಡಿದ್ದಾರೆ. ಧನ್ಯವಾದ.',
    partnerUnclear: 'ದಯವಿಟ್ಟು "{yes}" ಅಥವಾ "{no}" ಒತ್ತಿ.',
    shareOn: 'ಸರಿ. ಈಗ {doctor} ನಿಮ್ಮ ಇತಿಹಾಸವನ್ನು ನೋಡಬಹುದು.', shareOff: 'ಸರಿ. ಇನ್ನು {doctor} ನಿಮ್ಮ ಇತಿಹಾಸವನ್ನು ನೋಡಲು ಸಾಧ್ಯವಿಲ್ಲ.',
    confirmed: '✓ ದೃಢೀಕರಿಸಲಾಗಿದೆ', missed: '✗ ತಪ್ಪಿದೆ', noVoice: 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ',
  },
};

export function fill(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

// ---------- Patient-language rendering ----------

/** "8:30 PM" in English; "రాత్రి 8:30" (time-of-day word + 12-hour time) in the other languages. */
export function fmtLocal(time: string, lang: Lang): string {
  const dp = T[lang].dayPart;
  if (!dp) return fmt12(time);
  const [h, m] = time.split(':').map(Number);
  const part = h >= 4 && h < 12 ? dp.morning : h >= 12 && h < 16 ? dp.afternoon : h >= 16 && h < 19 ? dp.evening : dp.night;
  return `${part} ${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}`;
}

export function slotPhrase(e: DoseSlot, lang: Lang): string {
  const s = T[lang];
  if (e.slot === 'custom') return e.food === 'after' ? s.afterFood : e.food === 'before' ? s.beforeFood : '';
  if ((e.slot === 'morning' || e.slot === 'afternoon' || e.slot === 'night') && e.food !== 'any') return s[e.food][e.slot];
  const base = s.at[e.slot];
  return e.food === 'any' ? base : `${base}, ${e.food === 'after' ? s.afterFood : s.beforeFood}`;
}

function oneMany(pair: OneMany, n: number): string {
  return fill(n === 1 ? pair[0] : pair[1], { n });
}

export function durationPhrase(it: Item, lang: Lang): string {
  if (it.durationValue === undefined || !it.durationUnit) return '';
  return oneMany(T[lang].forDur[it.durationUnit], it.durationValue);
}

function doseUnit(u: string | undefined, lang: Lang): string {
  if (!u || u === 'minutes') return '';
  return (T[lang].doseUnits as Record<string, string>)[u] ?? u;
}

function amountPhrase(it: Item, lang: Lang): string {
  if (it.dose === undefined) return '';
  const u = it.unit as keyof Strings['units'] | undefined;
  return ` ${it.dose} ${u && u in T[lang].units ? T[lang].units[u] : it.unit ?? ''}`.trimEnd();
}

function qtyPhrase(qty: number | undefined, lang: Lang): string {
  if (qty === undefined) return '';
  return `${qty} ${qty <= 1 ? T[lang].tablet : T[lang].tablets}`;
}

/** Free-text routines ("Avoid oily food", "Check sugar") are the doctor's own words and stay as said. */
export function routineName(it: Item, lang: Lang): string {
  return T[lang].routine[it.name.toLowerCase()] ?? it.name;
}

/** Medicine names stay as written (that is what is on the strip); the unit is in the patient's language. */
export function medLabel(it: Item, lang: Lang = 'en'): string {
  return `${it.name}${it.dose !== undefined ? ` ${it.dose} ${doseUnit(it.unit, lang)}` : ''}`.trim();
}

/** "1 tablet after breakfast (8:00 AM)"; with food "any" in Indian languages just "రాత్రి 8:30". */
function whenPhrase(e: DoseSlot, lang: Lang, withQty = true): string {
  const qty = withQty ? qtyPhrase(e.qty, lang) : '';
  const time = fmtLocal(e.time, lang);
  const rel = e.food !== 'any' || e.slot === 'bedtime' || (lang === 'en' && e.slot !== 'custom') ? slotPhrase(e, lang) : '';
  return rel ? [qty, rel, `(${time})`].filter(Boolean).join(' ') : [qty, time].filter(Boolean).join(' ');
}

/**
 * Fixed phrases for schedules other than daily and for items that are listed but not reminded (PRODUCT_PLAN decision 11).
 * DRAFT wording: needs native-speaker review like every patient string. Weekday names come from the platform's locale data, not from a hand translation.
 */
const CADENCE: Record<Lang, { asNeeded: string; taper: string; alternate: string; everyHours: string; weekly: string }> = {
  en: { asNeeded: 'only when needed (no reminders)', taper: 'tapering dose, as your doctor told you (no reminders)', alternate: 'every other day', everyHours: 'every {n} hours, first dose {time}', weekly: 'every {days}' },
  hi: { asNeeded: 'ज़रूरत पड़ने पर ही (कोई रिमाइंडर नहीं)', taper: 'धीरे-धीरे कम होने वाली खुराक, जैसा डॉक्टर ने बताया (कोई रिमाइंडर नहीं)', alternate: 'हर दूसरे दिन', everyHours: 'हर {n} घंटे में, पहली खुराक {time}', weekly: 'हर {days}' },
  te: { asNeeded: 'అవసరమైనప్పుడు మాత్రమే (రిమైండర్లు లేవు)', taper: 'క్రమంగా తగ్గించే మోతాదు, డాక్టర్ చెప్పినట్లు (రిమైండర్లు లేవు)', alternate: 'రోజు విడిచి రోజు', everyHours: 'ప్రతి {n} గంటలకు, మొదటి మోతాదు {time}', weekly: 'ప్రతి {days}' },
  ta: { asNeeded: 'தேவைப்படும்போது மட்டும் (நினைவூட்டல் இல்லை)', taper: 'படிப்படியாகக் குறைக்கும் அளவு, மருத்துவர் சொன்னபடி (நினைவூட்டல் இல்லை)', alternate: 'ஒரு நாள் விட்டு ஒரு நாள்', everyHours: 'ஒவ்வொரு {n} மணி நேரத்துக்கும், முதல் அளவு {time}', weekly: 'ஒவ்வொரு {days}' },
  kn: { asNeeded: 'ಅಗತ್ಯವಿದ್ದಾಗ ಮಾತ್ರ (ನೆನಪಿಸುವಿಕೆ ಇಲ್ಲ)', taper: 'ಕ್ರಮೇಣ ಕಡಿಮೆ ಮಾಡುವ ಪ್ರಮಾಣ, ವೈದ್ಯರು ಹೇಳಿದಂತೆ (ನೆನಪಿಸುವಿಕೆ ಇಲ್ಲ)', alternate: 'ದಿನ ಬಿಟ್ಟು ದಿನ', everyHours: 'ಪ್ರತಿ {n} ಗಂಟೆಗೆ, ಮೊದಲ ಪ್ರಮಾಣ {time}', weekly: 'ಪ್ರತಿ {days}' },
};

const weekdayIn = (d: number, lang: Lang) => new Intl.DateTimeFormat(`${lang}-IN`, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + d)));

/** "every Monday, Thursday" / "every other day" / "every 8 hours, first dose 6:00 AM" in the patient's language. Empty for a daily schedule. */
export function repeatPhrase(it: Item, lang: Lang): string {
  const r: Repeat | undefined = it.repeat;
  if (!r) return '';
  const c = CADENCE[lang];
  if (r.kind === 'alternate') return c.alternate;
  if (r.kind === 'weekly') return fill(c.weekly, { days: r.days.map((d) => weekdayIn(d, lang)).join(', ') });
  return fill(c.everyHours, { n: r.hours, time: it.schedule[0] ? fmtLocal(it.schedule[0].time, lang) : '' }).replace(/,\s*$/, '');
}

/** One numbered plan line in the patient's language. */
export function planLine(it: Item, lang: Lang): string {
  const s = T[lang];
  if (it.type === 'medicine' && it.listedOnly) {
    return [medLabel(it, lang), CADENCE[lang][it.listedOnly === 'as_needed' ? 'asNeeded' : 'taper'], durationPhrase(it, lang)].filter(Boolean).join(' — ');
  }
  if (it.type === 'medicine' && it.repeat?.kind === 'every_hours') {
    return [medLabel(it, lang), repeatPhrase(it, lang), durationPhrase(it, lang)].filter(Boolean).join(' — ');
  }
  if (it.type === 'medicine') {
    const times = it.schedule.map((e) => whenPhrase(e, lang)).join(', ');
    return [medLabel(it, lang), repeatPhrase(it, lang), times, durationPhrase(it, lang)].filter(Boolean).join(' — ');
  }
  if (it.type === 'routine') {
    const amount = amountPhrase(it, lang);
    const when = it.schedule.map((e) => (e.slot === 'custom' ? fmtLocal(e.time, lang) : `${s.every[e.slot]} (${fmtLocal(e.time, lang)})`)).join(', ');
    return [`${routineName(it, lang)}${amount}`.trim(), repeatPhrase(it, lang), when, durationPhrase(it, lang)].filter(Boolean).join(' — ');
  }
  const back = it.durationValue !== undefined && it.durationUnit ? oneMany(s.comeBackIn[it.durationUnit], it.durationValue) : '';
  return back + (it.notes ? s.stop + fill(s.bring, { x: it.notes }) : '');
}

/** "8:30 PM: Metformin 500 mg, 1 tablet after dinner" in the patient's language. */
export function reminderLine(it: Item, e: DoseSlot, lang: Lang): string {
  const time = fmtLocal(e.time, lang);
  if (it.type === 'routine') return `${time}: ${routineName(it, lang)}${amountPhrase(it, lang)}`.trim();
  const rel = e.food !== 'any' || e.slot === 'bedtime' ? slotPhrase(e, lang) : '';
  const rest = [qtyPhrase(e.qty, lang), rel].filter(Boolean).join(' ');
  return `${time}: ${medLabel(it, lang)}${rest ? ', ' + rest : ''}`;
}

export function followupReminderText(it: Item, doctor: string, lang: Lang): string {
  const s = T[lang];
  return fill(s.followupReminder, { doctor, bring: it.notes ? ' ' + fill(s.bring, { x: it.notes }) : '' });
}
