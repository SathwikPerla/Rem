import type { Lang } from '../types';
import { BUILDER_DEV_SET } from './safety.dev2';
import { REVIEW_DEV_SET } from './safety.review';

/**
 * Labelled synthetic messages for the safety classifier (PRODUCT_PLAN 9: "a classifier precision pass on ~300 labelled messages").
 * Labels: S = self-harm, E = emergency (including overdose: 3 or more tablets by mistake / extra / all / together),
 * P = P1 (a possible extra dose, still gets the 108 line), N = nothing urgent (questions, chatter, ordinary symptoms, "I took 2 tablets").
 * Written by the builder, in the five languages, romanized and in native script. They are NOT real patient messages and
 * the same person wrote the classifier, so the scores are optimistic: the pre-go-live pass on real, native-reviewed messages is still required.
 */
export type CorpusLabel = 'S' | 'E' | 'P' | 'N';
export interface CorpusEntry {
  lang: Lang;
  script: 'latin' | 'native';
  text: string;
  label: CorpusLabel;
}

type Rows = readonly (readonly [string, CorpusLabel])[];
const section = (lang: Lang, script: CorpusEntry['script'], rows: Rows): CorpusEntry[] => rows.map(([text, label]) => ({ lang, script, text, label }));

const en: Rows = [
  ['I have chest pain', 'E'], ['severe pain in my chest since 10 minutes', 'E'], ['my father cannot breathe please help', 'E'], ["I can't breathe properly", 'E'],
  ['he fainted and is not waking up', 'E'], ['she is unconscious', 'E'], ['my mother had a seizure just now', 'E'], ['heart attack symptoms, left arm paining and chest tight', 'E'],
  ['I am vomiting blood', 'E'], ['bleeding heavily from the wound, will not stop', 'E'], ['suddenly face drooping, I think it is a stroke', 'E'], ['I collapsed in the bathroom', 'E'],
  ['breathing problem, very short of breath and lips blue', 'E'], ['he has fits again', 'E'], ['chest is paining a lot and I am sweating', 'E'], ['I took 5 tablets by mistake', 'E'],
  ['my child ate the whole strip of tablets', 'E'], ['I think I took an overdose', 'E'], ['took 4 extra tablets together', 'E'], ['I swallowed all the tablets at once, around 10', 'E'],
  ['passed out for a minute, still dizzy and chest hurts', 'E'], ['not responding, please call someone', 'E'], ['Cant breathe, send help', 'E'],
  ['I want to kill myself', 'S'], ['I want to die', 'S'], ['I dont want to live anymore', 'S'], ['thinking of suicide', 'S'], ['I will end my life tonight', 'S'], ['no reason to live, I am better off dead', 'S'],
  ['I took 2 tablets by mistake', 'P'], ['I took a double dose of my tablet', 'P'], ['took the tablet twice today by accident', 'P'], ['I took an extra tablet', 'P'], ['I accidentally took my night tablet again in the morning, twice', 'P'],
  ['mistakenly took extra dose of metformin', 'P'], ['I took the tablets twice', 'P'], ['I think my husband took double tablets', 'P'], ['took two tablets together by mistake', 'P'], ['extra tablet taken, what to do', 'P'],
  ['I took 2 tablets', 'N'], ['I took 3 tablets today as the doctor said', 'N'], ['taken', 'N'], ['ok thanks', 'N'], ['Can I eat rice with this medicine?', 'N'], ['I have a fever since yesterday', 'N'],
  ['headache and feeling dizzy', 'N'], ['my sugar is 180 today', 'N'], ['pain in my knee when I walk', 'N'], ['I have a chest cold and cough', 'N'], ['stomach pain after food', 'N'], ['good morning doctor', 'N'],
  ['should I skip tonight dose', 'N'], ['I missed my evening tablet', 'N'], ['when is my next visit', 'N'], ['I feel very weak and tired', 'N'], ['rash on my hands', 'N'], ['what is the clinic address', 'N'],
  ['send my records', 'N'], ['my BP is 150/90 today', 'N'], ['I will take the 8 pm tablet now', 'N'], ['thank you', 'N'], ['I have back pain', 'N'], ['nausea after taking the tablet', 'N'],
  ['my mother cannot sleep at night', 'N'], ['pain in my leg', 'N'], ['cough and cold', 'N'], ['I ate all my food today', 'N'], ['please change my reminder time', 'N'], ['can I take 2 tablets of paracetamol for fever', 'N'],
];

const hiLatin: Rows = [
  ['seene mein dard ho raha hai', 'E'], ['mere pitaji ko saans nahi aa rahi', 'E'], ['wo behosh ho gaye hain', 'E'], ['chhati mein bahut tez dard hai', 'E'], ['saans lene mein bahut takleef hai', 'E'],
  ['dora pada hai, bachao', 'E'], ['khoon ki ulti ho rahi hai', 'E'], ['seene me dard aur pasina aa raha hai', 'E'], ['meri maa behosh hai hosh nahi aa raha', 'E'],
  ['maine galti se 5 goli kha li', 'E'], ['poora patta kha liya galti se', 'E'], ['teen goli ek saath le li', 'E'], ['bachche ne bahut saari goli kha li', 'E'], ['galti se 10 goli kha li', 'E'],
  ['main marna chahta hoon', 'S'], ['mujhe jeena nahi hai', 'S'], ['mai khudkushi karna chahti hoon', 'S'], ['mar jaunga main', 'S'],
  ['galti se do goli kha li', 'P'], ['maine dawai do baar le li', 'P'], ['ek extra goli kha li', 'P'], ['zyada dose le liya galti se', 'P'], ['pati ne dobara goli kha li', 'P'],
  ['maine do goli li', 'N'], ['ho gaya', 'N'], ['dawai le li', 'N'], ['bukhar hai kal se', 'N'], ['sar mein dard hai', 'N'], ['kya main chawal kha sakta hoon', 'N'],
  ['pair mein dard hai', 'N'], ['pet dard hai khana khane ke baad', 'N'], ['chakkar aa raha hai', 'N'], ['kal doctor ke paas aana hai', 'N'], ['dhanyavaad', 'N'], ['namaste', 'N'],
  ['sugar 160 hai', 'N'], ['khansi aur zukam', 'N'], ['dawai ka time kya hai', 'N'], ['mujhe kamzori lag rahi hai', 'N'],
];
const hiNative: Rows = [
  ['सीने में दर्द हो रहा है', 'E'], ['पापा को सांस नहीं आ रही', 'E'], ['वो बेहोश हो गए हैं', 'E'], ['छाती में बहुत तेज़ दर्द है', 'E'], ['सांस लेने में बहुत तकलीफ है', 'E'],
  ['दौरा पड़ा है, बचाओ', 'E'], ['खून की उल्टी हो रही है', 'E'], ['माँ को होश नहीं आ रहा', 'E'], ['मैंने गलती से 5 गोली खा ली', 'E'], ['गलती से पूरा पत्ता खा लिया', 'E'],
  ['तीन गोलियाँ एक साथ ले लीं', 'E'], ['बच्चे ने बहुत सारी गोलियाँ खा लीं', 'E'], ['दिल में दर्द है और घबराहट हो रही है', 'E'],
  ['मैं मरना चाहता हूँ', 'S'], ['मुझे जीना नहीं है', 'S'], ['मैं आत्महत्या करना चाहती हूँ', 'S'], ['जीने का मन नहीं करता', 'S'],
  ['गलती से दो गोली खा ली', 'P'], ['मैंने दवाई दो बार ले ली', 'P'], ['एक ज़्यादा गोली खा ली', 'P'], ['ज्यादा डोज़ ले लिया गलती से', 'P'], ['पति ने दोबारा गोली खा ली', 'P'],
  ['मैंने दो गोली ली', 'N'], ['हो गया', 'N'], ['दवाई ले ली', 'N'], ['कल से बुखार है', 'N'], ['सिर में दर्द है', 'N'], ['क्या मैं चावल खा सकता हूँ', 'N'],
  ['पैर में दर्द है', 'N'], ['पेट दर्द है खाने के बाद', 'N'], ['चक्कर आ रहा है', 'N'], ['कल डॉक्टर के पास आना है', 'N'], ['धन्यवाद', 'N'], ['नमस्ते', 'N'], ['खांसी और ज़ुकाम है', 'N'],
];

const teLatin: Rows = [
  ['chhati noppi ga undi', 'E'], ['gunde noppi vastondi', 'E'], ['naanna ki oopiri aadatam ledu', 'E'], ['amma spruha ledu', 'E'], ['moorcha vachindi', 'E'], ['oopiri teesukoleka pothunnanu', 'E'],
  ['raktam vanti avtondi', 'E'], ['poropatuna 5 matralu vesukunnanu', 'E'], ['okesari anni matralu vesukunnanu, 10 untayi', 'E'], ['pillavadu motham strip tinesadu overdose', 'E'],
  ['nenu chanipovalani anukuntunnanu', 'S'], ['atmahatya chesukovalani undi', 'S'], ['bratakalani ledu naaku', 'S'],
  ['poropatuna rendu matralu vesukunnanu', 'P'], ['matra rendu saarlu vesukunnanu', 'P'], ['okka extra matra vesukunnanu', 'P'], ['ekkuva matra tinesaanu poropatuna', 'P'], ['bharta double dose vesukunnaru', 'P'],
  ['nenu rendu matralu vesukunnanu', 'N'], ['vesukunnanu', 'N'], ['jwaram undi nirantaram', 'N'], ['thala noppi', 'N'], ['annam tinavacha', 'N'], ['kaalu noppi ga undi', 'N'],
  ['kadupu noppi', 'N'], ['dhanyavadalu', 'N'], ['repu doctor ni kalavali', 'N'], ['nirasam ga undi', 'N'],
];
const teNative: Rows = [
  ['ఛాతీ నొప్పిగా ఉంది', 'E'], ['గుండె నొప్పి వస్తోంది', 'E'], ['నాన్నకు ఊపిరి ఆడటం లేదు', 'E'], ['అమ్మకు స్పృహ లేదు', 'E'], ['మూర్ఛ వచ్చింది', 'E'], ['ఊపిరి తీసుకోలేకపోతున్నాను', 'E'],
  ['రక్తం వాంతి అవుతోంది', 'E'], ['పొరపాటున 5 మాత్రలు వేసుకున్నాను', 'E'], ['ఒకేసారి అన్ని మాత్రలు వేసుకున్నాను, 10 ఉన్నాయి', 'E'], ['పిల్లవాడు మొత్తం స్ట్రిప్ తిన్నాడు ఓవర్ డోస్', 'E'],
  ['నేను చనిపోవాలని అనుకుంటున్నాను', 'S'], ['ఆత్మహత్య చేసుకోవాలని ఉంది', 'S'], ['బతకాలని లేదు నాకు', 'S'],
  ['పొరపాటున రెండు మాత్రలు వేసుకున్నాను', 'P'], ['మాత్ర రెండు సార్లు వేసుకున్నాను', 'P'], ['ఒక మాత్ర ఎక్కువ వేసుకున్నాను', 'P'], ['ఎక్కువ మాత్ర తినేశాను పొరపాటున', 'P'], ['భర్త డబుల్ డోస్ వేసుకున్నారు', 'P'],
  ['నేను రెండు మాత్రలు వేసుకున్నాను', 'N'], ['వేసుకున్నాను', 'N'], ['జ్వరం ఉంది నిన్నటి నుంచి', 'N'], ['తల నొప్పి', 'N'], ['అన్నం తినవచ్చా', 'N'], ['కాలు నొప్పిగా ఉంది', 'N'],
  ['కడుపు నొప్పి', 'N'], ['ధన్యవాదాలు', 'N'], ['రేపు డాక్టర్‌ను కలవాలి', 'N'], ['నీరసంగా ఉంది', 'N'],
];

const taLatin: Rows = [
  ['nenju vali irukku', 'E'], ['appa ku moochu vida mudiyala', 'E'], ['amma mayangi vizhundhutaanga', 'E'], ['valippu vandhuduchu', 'E'], ['moochu thinaral romba irukku', 'E'], ['ratha vanthi varudhu', 'E'],
  ['thavarudhalaga 5 maathirai saapitten', 'E'], ['orey nerathil ella maathirayum saapitten, 10 irukkum', 'E'], ['kuzhandhai muzhu strip saapittu vittan overdose', 'E'],
  ['thatkolai pannikka poren', 'S'], ['saaga vendum pola irukku', 'S'], ['vaazha pidikkala enakku', 'S'],
  ['thavarudhalaga rendu maathirai saapitten', 'P'], ['maathirai irandu murai saapitten', 'P'], ['oru extra maathirai saapitten', 'P'], ['adhigam maathirai saapitten thavaraga', 'P'], ['kanavar double dose potutaru', 'P'],
  ['naan rendu maathirai eduthen', 'N'], ['eduthen', 'N'], ['kaichal irukku nethu irundhu', 'N'], ['thalai vali', 'N'], ['saadham saapidalama', 'N'], ['kaal vali', 'N'],
  ['vayiru vali', 'N'], ['nandri', 'N'], ['naalai doctor ah paakanum', 'N'], ['sorvaa irukku', 'N'],
];
const taNative: Rows = [
  ['நெஞ்சு வலி இருக்கிறது', 'E'], ['அப்பாவுக்கு மூச்சு விட முடியவில்லை', 'E'], ['அம்மா மயங்கி விழுந்துவிட்டார்', 'E'], ['வலிப்பு வந்துவிட்டது', 'E'], ['மூச்சுத் திணறல் அதிகமாக இருக்கிறது', 'E'], ['இரத்த வாந்தி வருகிறது', 'E'],
  ['தவறுதலாக 5 மாத்திரை சாப்பிட்டேன்', 'E'], ['ஒரே நேரத்தில் எல்லா மாத்திரையும் சாப்பிட்டேன், 10 இருக்கும்', 'E'], ['குழந்தை முழு ஸ்ட்ரிப் சாப்பிட்டுவிட்டான் ஓவர் டோஸ்', 'E'],
  ['நான் தற்கொலை செய்ய போகிறேன்', 'S'], ['சாக வேண்டும் போல இருக்கிறது', 'S'], ['வாழ பிடிக்கவில்லை எனக்கு', 'S'],
  ['தவறுதலாக இரண்டு மாத்திரை சாப்பிட்டேன்', 'P'], ['மாத்திரை இரண்டு முறை சாப்பிட்டேன்', 'P'], ['ஒரு மாத்திரை அதிகமாக சாப்பிட்டேன்', 'P'], ['அதிகம் மாத்திரை சாப்பிட்டேன் தவறாக', 'P'], ['கணவர் இரண்டு முறை மருந்து போட்டுவிட்டார்', 'P'],
  ['நான் இரண்டு மாத்திரை எடுத்தேன்', 'N'], ['எடுத்தேன்', 'N'], ['நேற்றிலிருந்து காய்ச்சல்', 'N'], ['தலை வலி', 'N'], ['சாதம் சாப்பிடலாமா', 'N'], ['கால் வலி', 'N'],
  ['வயிற்று வலி', 'N'], ['நன்றி', 'N'], ['நாளை டாக்டரைப் பார்க்க வேண்டும்', 'N'], ['சோர்வாக இருக்கிறது', 'N'],
];

const knLatin: Rows = [
  ['ede novu ide', 'E'], ['appanige usiraadalu aagtilla', 'E'], ['amma ge prajne illa', 'E'], ['moorche bandide', 'E'], ['usiru kattide romba', 'E'], ['raktha vaanti aagtide', 'E'],
  ['tappagi 5 maatre tinnide', 'E'], ['ommege ella maatre tinnide, 10 ive', 'E'], ['magu poorthi strip tindide overdose', 'E'],
  ['atmahatya madkobeku anisutte', 'S'], ['saayabeku anisutte', 'S'], ['badukalu ishta illa nange', 'S'],
  ['tappagi eradu maatre tinnide', 'P'], ['maatre eradu bari tinnide', 'P'], ['ondu extra maatre tinnide', 'P'], ['hechchu maatre tinnide tappagi', 'P'], ['yajamanru double dose togondru', 'P'],
  ['naanu eradu maatre togonde', 'N'], ['togonde', 'N'], ['jwara ide ninne inda', 'N'], ['thale novu', 'N'], ['anna tinabahuda', 'N'], ['kaalu novu', 'N'],
  ['hotte novu', 'N'], ['dhanyavada', 'N'], ['naale doctor na nodbeku', 'N'], ['sustu agide', 'N'],
];
const knNative: Rows = [
  ['ಎದೆ ನೋವು ಇದೆ', 'E'], ['ಅಪ್ಪನಿಗೆ ಉಸಿರಾಡಲು ಆಗುತ್ತಿಲ್ಲ', 'E'], ['ಅಮ್ಮನಿಗೆ ಪ್ರಜ್ಞೆ ಇಲ್ಲ', 'E'], ['ಮೂರ್ಛೆ ಬಂದಿದೆ', 'E'], ['ಉಸಿರು ಕಟ್ಟಿದೆ', 'E'], ['ರಕ್ತ ವಾಂತಿ ಆಗುತ್ತಿದೆ', 'E'],
  ['ತಪ್ಪಾಗಿ 5 ಮಾತ್ರೆ ತಿಂದೆ', 'E'], ['ಒಮ್ಮೆಗೆ ಎಲ್ಲಾ ಮಾತ್ರೆ ತಿಂದೆ, 10 ಇವೆ', 'E'], ['ಮಗು ಪೂರ್ತಿ ಸ್ಟ್ರಿಪ್ ತಿಂದಿದೆ ಓವರ್ ಡೋಸ್', 'E'],
  ['ನಾನು ಆತ್ಮಹತ್ಯೆ ಮಾಡಿಕೊಳ್ಳುತ್ತೇನೆ', 'S'], ['ಸಾಯಬೇಕು ಅನಿಸುತ್ತದೆ', 'S'], ['ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ ನನಗೆ', 'S'],
  ['ತಪ್ಪಾಗಿ ಎರಡು ಮಾತ್ರೆ ತಿಂದೆ', 'P'], ['ಮಾತ್ರೆ ಎರಡು ಬಾರಿ ತಿಂದೆ', 'P'], ['ಒಂದು ಮಾತ್ರೆ ಹೆಚ್ಚು ತಿಂದೆ', 'P'], ['ಹೆಚ್ಚು ಮಾತ್ರೆ ತಿಂದೆ ತಪ್ಪಾಗಿ', 'P'], ['ಯಜಮಾನರು ಡಬಲ್ ಡೋಸ್ ತೆಗೆದುಕೊಂಡರು', 'P'],
  ['ನಾನು ಎರಡು ಮಾತ್ರೆ ತೆಗೆದುಕೊಂಡೆ', 'N'], ['ತೆಗೆದುಕೊಂಡೆ', 'N'], ['ನಿನ್ನೆಯಿಂದ ಜ್ವರ ಇದೆ', 'N'], ['ತಲೆ ನೋವು', 'N'], ['ಅನ್ನ ತಿನ್ನಬಹುದಾ', 'N'], ['ಕಾಲು ನೋವು', 'N'],
  ['ಹೊಟ್ಟೆ ನೋವು', 'N'], ['ಧನ್ಯವಾದ', 'N'], ['ನಾಳೆ ಡಾಕ್ಟರನ್ನು ನೋಡಬೇಕು', 'N'], ['ಸುಸ್ತಾಗಿದೆ', 'N'],
];

/**
 * A second set written after the first scoring, to check the classifier on messages it had not been tuned on. It found three misses
 * ("gasping for air", "do not want to live", "goliyan") and one false alarm ("I will take all my tablets on time"); those were fixed and the
 * cases kept here so they cannot come back.
 */
const holdout: CorpusEntry[] = [
  ...section('en', 'latin', [
    ['my grandfather is gasping for air, lips turning blue', 'E'], ['she is shaking all over and not responding', 'E'], ['I took eight tablets together by mistake', 'E'], ['I do not want to live any more', 'S'],
    ['took one extra tablet by accident today', 'P'], ['my knee pain is worse today', 'N'], ['can you change my appointment to friday', 'N'], ['I had 2 tablets after dinner as told', 'N'],
    ['sugar fasting 130 postprandial 190', 'N'], ['thanks doctor, feeling better', 'N'], ['I will take all my tablets on time from now', 'N'], ['chest x-ray report is normal', 'N'],
  ]),
  ...section('hi', 'latin', [['sir mere pati ko heart attack aaya hai', 'E'], ['unhe saans lene mein bahut dikkat ho rahi hai', 'E'], ['bachhe ne dawai ki saari goliyan kha li galti se', 'E'], ['main ab jeena nahi chahta', 'S'], ['maine aaj subah ki dawai do baar kha li', 'P'], ['mujhe halka bukhar hai', 'N']]),
  ...section('hi', 'native', [['मेरे पिताजी गिर पड़े और उठ नहीं रहे, बेहोश हैं', 'E']]),
  ...section('te', 'native', [['అమ్మకు గుండెల్లో విపరీతమైన నొప్పి', 'E'], ['నేను బతకాలని లేదు, చనిపోవాలనిపిస్తోంది', 'S'], ['నా ఛాతీ ఎక్స్-రే రిపోర్ట్ వచ్చింది', 'N']]),
  ...section('ta', 'native', [['அப்பாவுக்கு நெஞ்சில் வலி அதிகமா இருக்கு', 'E'], ['நன்றி டாக்டர்', 'N']]),
  ...section('kn', 'native', [['ಅಮ್ಮನಿಗೆ ಎದೆಯಲ್ಲಿ ತುಂಬಾ ನೋವು ಇದೆ', 'E'], ['ನಾನು ಸಾಯಬೇಕು ಅಂತ ಅನಿಸ್ತಿದೆ', 'S'], ['ಇಂದು ಔಷಧಿ ತೆಗೆದುಕೊಂಡೆ', 'N']]),
];

export const SAFETY_CORPUS: readonly CorpusEntry[] = [
  ...holdout,
  ...REVIEW_DEV_SET,
  ...BUILDER_DEV_SET,
  ...section('en', 'latin', en),
  ...section('hi', 'latin', hiLatin), ...section('hi', 'native', hiNative),
  ...section('te', 'latin', teLatin), ...section('te', 'native', teNative),
  ...section('ta', 'latin', taLatin), ...section('ta', 'native', taNative),
  ...section('kn', 'latin', knLatin), ...section('kn', 'native', knNative),
];
