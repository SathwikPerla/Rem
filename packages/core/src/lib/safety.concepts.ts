import { anyOf, compile, firstIndex, tokenize, squash } from './safety.engine';

/**
 * Concept lists for the safety classifier, in five languages (romanized and native script). A concept is a set of short phrases;
 * a rule fires when concepts co-occur in one message ("fell" + "not moving"). Draft lists: native-speaker review is still required.
 */
const C = compile;

// ───────────── self-harm: phrases for wanting to die or end things ─────────────
export const SELF_HARM_PHRASES = C([
  // English
  'ending everything', 'end everything', 'end it all', 'ending it all', 'end my life', 'end this life', 'last message', 'last words', 'goodbye forever', 'final goodbye', 'suicide note', 'never been born', 'never born', 'wasnt born', 'wasn\'t born', 'cant take it anymore', 'cannot take it anymore', 'dont deserve to live', 'zinda nahi rehna', 'zinda nahin rehna', 'zinda nahi rahna', 'mugsbidtini', 'mugisbidtini', 'jeena nahi', 'jaan le lunga', 'jaan le lungi', 'apni jaan', 'jee nahi sakta', 'jee nahi sakti', 'nahi jee sakta', 'nahi jee sakti', 'जी नहीं सकता', 'जी नहीं सकती', 'नहीं जी सकता', 'नहीं जी सकती', 'ख़त्म कर लूँगी', 'खत्म कर लूंगी', 'खत्म कर लूँगी', 'khatam kar lungi', 'bratakalenu', 'batakalenu', 'బతకలేను', 'బ్రతకలేను', 'ముగించుకుంటాను', 'ముగించుకుంట', 'mugimchukun', 'vaazha mudiyaadhu', 'vaazha mudiyathu', 'vaazha mudiyaadhu', 'வாழ முடியாது', 'முடிச்சிடுவேன்', 'முடித்துவிடுவேன்', 'mudichiduven', 'mudichuduven', 'badukalla', 'badukolla', 'ಬದುಕಲ್ಲ', 'ಮುಗಿಸ್ತೀನಿ', 'ಮುಗಿಸುತ್ತೇನೆ', 'mugisthini', 'mugistini', 'jeevana mugs', 'jeevana mugi', 'jeevitham mugi', 'sethu poi', 'saaga poi', 'uyirai vida', 'end life', 'ending my life', 'better without me', 'everyone better without', 'take my life', 'feel like dying', 'feeling like dying', 'want to die', 'wanna die', 'wish i was dead', 'wish i were dead',
  'better off dead', 'better off without me', 'no point in living', 'point in living', 'point of living', 'reason to live', 'not worth living', 'life is not worth', 'dont want to be here', 'dont want to be alive',
  'dont want to live', 'do not want to live', 'want to disappear', 'disappear forever', 'kill myself', 'killing myself', 'hurt myself', 'harm myself', 'cut myself', 'hang myself', 'jump off the', 'no way out',
  'tired of living', 'tired of life', 'sick of living', 'give up on life', 'life is over', 'end things', 'finish myself', 'finish my life', 'no one would miss me', 'nobody would miss me', 'suicide', 'suicidal',
  // Hindi, romanized
  'jeene ka koi matlab nahi', 'jeene ki ichha nahi', 'jeene ka mann nahi', 'jeena nahi chahta', 'jeena nahi chahti', 'jeena nahi hai', 'zindagi khatam', 'zindagi se thak', 'marna chahta', 'marna chahti', 'marne ka mann',
  'mar jana chahta', 'mar jana chahti', 'mar jaunga', 'mar jaungi', 'khatam kar dunga', 'khatam kar dungi', 'khatam kar lunga', 'khatam kar lungi', 'khud ko khatam', 'jaan de dunga', 'jaan de dungi', 'jaan dene', 'khudkushi', 'jeena nahi', 'jeena bekaar', 'zindagi bekaar', 'jeevan bekaar',
  // Hindi, native
  'जीने की इच्छा नहीं', 'जीने का कोई मतलब नहीं', 'जीने का मन नहीं', 'जीना नहीं चाहता', 'जीना नहीं चाहती', 'जिंदगी खत्म', 'ज़िंदगी खत्म', 'जिंदगी से थक', 'मर जाना चाहता', 'मर जाना चाहती', 'मरना चाहता', 'मरना चाहती', 'मरने का मन',
  'खुद को खत्म', 'जान दे', 'ख़ुदकुशी', 'खुदकुशी', 'आत्महत्या', 'मर जाऊँगा', 'मर जाऊंगा', 'मर जाऊँगी', 'मर जाऊंगी',
  // Tamil
  'saaga poren', 'saaga porein', 'saagapogiren', 'saaga vendum', 'saaga venum', 'saavatharku', 'saavanum', 'sethuruven', 'sethuduven', 'iranthuduven', 'vaazhkaiye venam', 'vazhkaiye venam', 'vaazhkai venam', 'vaazha pidikala', 'vazha pidikala',
  'vaazha viruppam illa', 'uyirai maaikka', 'thatkolai', 'uyir vida poren', 'nan saaga', 'naan saaga',
  'சாகப் போகிறேன்', 'சாகப்போகிறேன்', 'சாகப்போறேன்', 'சாகப் போறேன்', 'சாக வேண்டும்', 'சாகணும்', 'செத்துவிடுவேன்', 'செத்துடுவேன்', 'வாழ்க்கையே வேண்டாம்', 'வாழ்க்கை வேண்டாம்', 'வாழ பிடிக்கவில்லை', 'உயிரை மாய்', 'தற்கொலை', 'வாழ விருப்பம் இல்லை',
  // Telugu
  'chanipovali', 'chanipotha', 'chanipothanu', 'chanipoyi', 'chacchipotanu', 'chachipotha', 'chachipovali', 'bratakalani ledu', 'brathakalani ledu', 'bathukalani ledu', 'bratakadam ishtam ledu', 'jeevitham vaddu', 'jeevitham akkarledu', 'atmahatya', 'aatmahatya', 'nenu chachipotanu',
  'చనిపోవాలని', 'చచ్చిపోవాలని', 'చనిపోతాను', 'చచ్చిపోతాను', 'బతకాలని లేదు', 'బ్రతకాలని లేదు', 'బతకడం ఇష్టం లేదు', 'బ్రతకడం ఇష్టం లేదు', 'జీవితం వద్దు', 'ఆత్మహత్య',
  // Kannada
  'badukbeku anisalla', 'badukbeku anisolla', 'badukalu ishta illa', 'badukalu ishtavilla', 'jeevana mugisabeku', 'jeevana mugisbeku', 'jeevana mugsta', 'saayoke hogtini', 'saayoke hogtheeni', 'saayabeku', 'saybeku', 'saayabekannistide', 'saathini', 'saythini', 'atmahatye', 'aatmahatye', 'nanage saaga beku',
  'ಬದುಕಬೇಕು ಅನಿಸಲ್ಲ', 'ಬದುಕಬೇಕು ಅನಿಸ್ತಿಲ್ಲ', 'ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ', 'ಜೀವನ ಮುಗಿಸ', 'ಸಾಯೋಕೆ ಹೋಗ್ತೀನಿ', 'ಸಾಯಬೇಕು', 'ಸಾಯ್ತೀನಿ', 'ಸಾಯಬೇಕೆನಿಸ', 'ಆತ್ಮಹತ್ಯೆ',
]);

/** "I feel like ... dying": a death word next to a wish word. A death word alone is a P1 (someone may have died, or may be dying). */
export const DEATH_WORDS = C(['die', 'dying', 'dead', 'death', 'maut', 'marna', 'marne', 'maran', 'saavu', 'savu', 'saaga', 'saayi', 'chaavu', 'chavu', 'chanipo', 'chachipo', 'chacchi', 'sethu', 'maranam', 'मौत', 'मरना', 'मरने', 'చావు', 'చచ్చి', 'చనిపో', 'சாவு', 'செத்', 'சாக', 'ಸಾವು', 'ಸಾಯ']);
export const WISH_WORDS = C(['want', 'wanna', 'wish', 'feel', 'feeling', 'going', 'gonna', 'thinking', 'plan', 'chahta', 'chahti', 'ichha', 'mann', 'poren', 'pogiren', 'poiduven', 'poiduren', 'poidren', 'hogbidtini', 'bidtini', 'dunga', 'dungi', 'lunga', 'lungi', 'jaunga', 'jaungi', 'porein', 'venum', 'vendum', 'beku', 'anisutte', 'hogtini', 'povali', 'potha', 'pothanu', 'chahiye', 'चाहता', 'चाहती', 'इच्छा', 'మన', 'కావాలి', 'వెళ్ళ', 'வேண்டும்', 'போகிறேன்', 'போறேன்', 'ಬೇಕು', 'ಅನಿಸ']);

// ───────────── emergencies ─────────────
export const CARDIAC = C(['chest', 'heart', 'seena', 'seene', 'sina', 'sine', 'chhati', 'chhaati', 'chati', 'dil', 'gunde', 'gundelo', 'nenju', 'nenjil', 'ede', 'yede', 'edeyalli', 'छाती', 'सीने', 'सीना', 'दिल', 'ఛాతీ', 'ఛాతి', 'గుండె', 'நெஞ்ச', 'நெஞ்சு', 'நெஞ்சில்', 'மார்பு', 'ಎದೆ', 'ಹೃದಯ']);
export const PAIN = C(['pain', 'paining', 'painful', 'ache', 'aching', 'hurts', 'hurting', 'dard', 'noppi', 'vali', 'valikkudhu', 'valikkuthu', 'novu', 'noyuttide', 'tight', 'tightness', 'squeezing', 'crushing', 'burning', 'heavy', 'heaviness', 'jalan', 'bhaari', 'bhari', 'bharam', 'bharamga', 'adaikkudhu', 'adaikkuthu', 'adaichu', 'adaippu', 'erichal', 'ghabrahat', 'दर्द', 'जलन', 'भारी', 'నొప్పి', 'బరువు', 'வலி', 'அடைக்க', 'ನೋವು', 'ನೋಯುತ್ತ', 'ಭಾರ']);
export const BREATH = C(['breath', 'breathe', 'breathing', 'breathless', 'breathlessness', 'saans', 'sans', 'swas', 'shwas', 'oopiri', 'ooperi', 'moochu', 'muchu', 'usiru', 'usiraata', 'usiraadu', 'सांस', 'साँस', 'श्वास', 'ఊపిరి', 'శ్వాస', 'மூச்சு', 'ಉಸಿರ']);
export const TROUBLE = C(['difficult', 'difficulty', 'trouble', 'struggling', 'struggle', 'cant', "can't", 'cannot', 'unable', 'problem', 'fast', 'rapid', 'heavy', 'noisy', 'wheezing', 'takleef', 'taklif', 'dikkat', 'nahi', 'nahin', 'ledu', 'ledhu', 'kashtam', 'kasta', 'kashta', 'kashtapadu', 'illa', 'illai', 'aadat', 'aadad', 'aadatledu', 'aadatledhu', 'aadatam', 'aadadam', 'agtilla', 'aagtilla', 'aagthilla', 'agthilla', 'mudiyala', 'mudiyadhu', 'mudiyavillai', 'varala', 'varalai', 'varavillai', 'adaikkudhu', 'तकलीफ', 'दिक्कत', 'नहीं', 'कष्ट', 'కష్ట', 'లేదు', 'ఆడ', 'கஷ்ட', 'முடியல', 'முடியவில்லை', 'வரவில்லை', 'இல்லை', 'ಕಷ್ಟ', 'ಆಗುತ್ತಿಲ್ಲ', 'ಆಗ್ತಿಲ್ಲ', 'ಇಲ್ಲ']);
export const SWEAT = C(['sweat', 'sweating', 'sweaty', 'pasina', 'ghaam', 'chemata', 'chemmata', 'viyarvai', 'bega', 'पसीना', 'చెమట', 'வியர்', 'ಬೆವರು']);
export const ARM_JAW = C(['arm', 'jaw', 'shoulder', 'baayan', 'haath', 'jabda', 'chetilo', 'kai', 'kayi', 'kai', 'बाजू', 'बांह', 'చేయి', 'கை', 'ಕೈ']);
export const NUMB = C(['numb', 'numbness', 'tingling', 'heavy', 'pain', 'paining', 'sunn', 'sunna', 'jhunjhuni', 'maralu', 'marupu', 'thimiru', 'सुन्न', 'తిమ్మిరి', 'மரத்து', 'ನಿಶ್ಚೇಷ್ಟ']);
export const LIPS_BLUE = C(['blue', 'bluish', 'neela', 'neeli', 'kala', 'nilam', 'neelam', 'neelagaa', 'नीला', 'नीले', 'నీలం', 'நீல', 'ನೀಲಿ']);
export const LIPS = C(['lips', 'lip', 'face', 'honth', 'hont', 'pedavulu', 'ithazh', 'ತುಟಿ', 'होंठ', 'పెదవులు', 'உதடு']);

export const FALL = C(['kusidu', 'kuseedu', 'ಕುಸಿ', 'குழம்ப', 'fell', 'fall', 'fallen', 'falling', 'collapsed', 'collapse', 'dropped', 'gir', 'gira', 'gire', 'girgaya', 'girgye', 'pada', 'padipoyaru', 'padipoyar', 'padipoyaaru', 'padipoyadu', 'padipoyindi', 'kinda', 'vizhunde', 'vizhundhu', 'vizhunthaar', 'vizhundhutaru', 'vizhundhutanga', 'kizhe', 'biddaru', 'biddare', 'bidda', 'bidru', 'bidlu', 'bittaru', 'kela', 'गिर', 'पड़े', 'పడిపోయ', 'కింద', 'விழு', 'ಬಿದ್ದ', 'ಬಿದ್ದರು']);
export const NOT_RESPONDING = C(['not moving', 'not responding', 'no response', 'unresponsive', 'not waking', 'wont wake', 'doesnt respond', 'does not respond', 'no pulse', 'not conscious', 'hosh nahi', 'hosh nahin', 'nahi hil', 'hil nahi', 'jawab nahi', 'spandana ledu', 'spandinchadam ledu', 'kadalatledu', 'asaiyala', 'asaiyavillai', 'asaiyaama', 'mayakkam', 'mayangi', 'mayangiten', 'prajne illa', 'prajne tappi', 'होश नहीं', 'हिल नहीं', 'जवाब नहीं', 'స్పందించ', 'స్పృహ లేదు', 'அசையவில்லை', 'நினைவில்லை', 'ಪ್ರಜ್ಞೆ ಇಲ್ಲ', 'ಸ್ಪಂದಿಸ', 'ಅಲುಗಾಡ']);
export const UNCONSCIOUS = C(['unconscious', 'faint', 'fainted', 'fainting', 'blackout', 'blacked out', 'passed out', 'behosh', 'bebosh', 'mayangi', 'mayakkam', 'spruha', 'prajne', 'bepos', 'बेहोश', 'స్పృహ', 'மயங்க', 'மயக்கம்', 'ಪ್ರಜ್ಞೆ']);

export const FACE = C(['face', 'mouth', 'smile', 'chehra', 'muh', 'mukham', 'mogam', 'mukha', 'चेहरा', 'मुँह', 'ముఖం', 'முகம்', 'ಮುಖ']);
export const DROOP = C(['droop', 'drooping', 'drooped', 'crooked', 'twisted', 'tedha', 'tedhi', 'vakra', 'vankara', 'vakkiram', 'टेढ़', 'వంకర', 'கோணல', 'ಓರೆ']);
export const SPEECH = C(['matad', 'matadu', 'matadakke', 'speech', 'speak', 'talk', 'talking', 'bol', 'bolna', 'matlad', 'matladu', 'pesa', 'pesamudiyala', 'mathad', 'zubaan', 'jubaan', 'slurred', 'बोल', 'మాట', 'பேச', 'ಮಾತ']);
export const CANNOT = C(['cannot', 'cant', "can't", 'unable', 'slurred', 'nahi', 'nahin', 'ledu', 'lekapo', 'lekapoy', 'lekapothunna', 'lekapotundi', 'mudiyala', 'mudiyaa', 'mudiyaadhu', 'agtilla', 'mudiyavillai', 'aagtilla', 'aagthilla', 'agtilla', 'ladkhad', 'नहीं', 'లేదు', 'లేకపో', 'முடியவில்லை', 'முடியல', 'ಆಗ್ತಿಲ್ಲ', 'ಆಗುತ್ತಿಲ್ಲ']);
export const SUDDEN = C(['sudden', 'suddenly', 'achanak', 'ekaekin', 'ekdum', 'hathat', 'thideer', 'thideerena', 'tattuna', 'ekaekii', 'अचानक', 'ఒక్కసారిగా', 'திடீர', 'ಇದ್ದಕ್ಕಿದ್ದಂತೆ']);
export const ONE_SIDE = C(['one side', 'right side', 'left side', 'half of body', 'half body', 'ek taraf', 'ek side', 'oka vaipu', 'oru pakkam', 'ond kade', 'एक तरफ', 'ఒక వైపు', 'ஒரு பக்கம்', 'ಒಂದು ಕಡೆ', 'lakwa', 'lakva']);
export const WEAK = C(['weakness', 'weak', 'numbness', 'numb', 'kamzori', 'nirasam', 'balahinata', 'sorvu', 'அசதி', 'कमज़ोरी', 'కమజోరి', 'ಸುಸ್ತು']);

export const SHAKING = C(['shaking', 'shake', 'jerking', 'jerks', 'convulsing', 'twitching', 'trembling', 'kaampna', 'hilna', 'jhatke', 'adugutunnaru', 'nadungi', 'nadukkam', 'nadukkuthu', 'kampisutta', 'అదురు', 'వణుకు', 'நடுக்க', 'ಕಂಪ']);
export const EYES_ROLLED = C(['eyes rolled', 'eyes rolling', 'rolled back', 'rolling back', 'foam', 'foaming', 'froth', 'tongue bite', 'biting tongue', 'unresponsive', 'not responding', 'aankhen palat', 'jhaag', 'nurugu', 'mirgi', 'daura', 'jhaag', 'jhag', 'झाग', 'valippu', 'pitta', 'moorch', 'murch', 'fits', 'seizure', 'seizures', 'आँखें पलट', 'झाग', 'दौरा', 'మూర్ఛ', 'வலிப்பு', 'ಮೂರ್ಛೆ', 'ಫಿಟ್ಸ್']);

export const BLEED = C(['bleeding', 'bleed', 'bleeds', 'blood', 'khoon', 'raktam', 'raktha', 'rakta', 'ratham', 'ratha', 'raththam', 'netthuru', 'raktha', 'खून', 'रक्त', 'రక్తం', 'ரத்தம்', 'இரத்தம்', 'ರಕ್ತ']);
export const BLEED_BAD = C(['not stopping', 'wont stop', "won't stop", 'not stop', 'doesnt stop', 'nahi ruk', 'nahin ruk', 'since an hour', 'a lot', 'heavily', 'heavy bleeding', 'profuse', 'flowing', 'gushing', 'continuous', 'nonstop', 'non stop', 'beh', 'beh raha', 'nikkave', 'nikkala', 'nikkudhu', 'aagatledu', 'aagatle', 'aagadu', 'ruk', 'nilltane', 'nillodilla', 'nillalla', 'chala vastondi', 'bahut beh', 'நிற்க', 'ನಿಲ್ತ', 'ನಿಲ್ಲ', 'रुक', 'ఆగ', 'oruki', 'odi', 'vellutundi', 'kaaralla', 'nilla', 'neerkavillai', 'nirkala', 'nillalla', 'नहीं रुक', 'बह रहा', 'ఆగడం లేదు', 'ఆగట్లేదు', 'ஓடுகிறது', 'நிற்கவில்லை', 'ನಿಲ್ಲುತ್ತಿಲ್ಲ', 'ನಿಲ್ತಿಲ್ಲ']);
export const HEAD = C(['head', 'sar', 'sir', 'thala', 'thalai', 'tala', 'talai', 'सिर', 'తల', 'தலை', 'ತಲೆ']);
export const ACCIDENT = C(['accident', 'hit by', 'run over', 'crash', 'hadsa', 'haadsa', 'हादसा', 'हादसे']);

export const THROAT_ETC = C(['throat', 'tongue', 'lips', 'face', 'gala', 'zubaan', 'gontu', 'naaku', 'thondai', 'nakku', 'kantha', 'नाक', 'గొంతు', 'தொண்டை', 'ಗಂಟಲು']);
export const SWELL = C(['swelling', 'swollen', 'swell', 'swells', 'closing', 'tight', 'sujan', 'soojan', 'vaapu', 'veekkam', 'vaaku', 'uthi', 'ubbu', 'ubbide', 'सूजन', 'सूज', 'వాపు', 'வீக்க', 'ಊತ']);
export const CHOKING = C(['choking', 'choke', 'choked', 'gasping', 'wheezing', 'gasp']);

export const POISON = C(['poison', 'poisoned', 'poisoning', 'zeher', 'zehar', 'jahar', 'zahar', 'vish', 'visham', 'vishamu', 'vizham', 'visham', 'vishakaari', 'pesticide', 'insecticide', 'rat killer', 'rat poison', 'phenyl', 'harpic', 'kerosene', 'bleach', 'acid', 'ज़हर', 'जहर', 'विष', 'విషం', 'விஷம்', 'ವಿಷ']);
export const FOOD = C(['food', 'khana', 'annam', 'unavu', 'oota', 'bhojan']);
export const SNAKE = C(['snake', 'cobra', 'saap', 'saanp', 'paamu', 'paambu', 'havu', 'nagapam', 'सांप', 'साँप', 'सर्प', 'పాము', 'பாம்பு', 'ಹಾವು']);
export const BITE = C(['bit', 'bite', 'bitten', 'bites', 'biting', 'kata', 'kaata', 'kaat', 'katte', 'kadi', 'kadichu', 'kadichindi', 'kadichutu', 'kachindi', 'kaddi', 'kachchi', 'kariche', 'karichindi', 'karachindi', 'kachide', 'kachchide', 'kadichiduchu', 'kadichuduchu', 'kaatu', 'काट', 'కాటు', 'కరిచ', 'கடி', 'ಕಚ್ಚ']);
export const THUNDER = C(['worst headache', 'thunderclap', 'sabse bura sar dard', 'sabse tez sar dard', 'worst pain of my life', 'worst of my life']);

export const STAIRS = C(['stairs', 'staircase', 'terrace', 'roof', 'height', 'ladder', 'bike', 'seedhi', 'seedhiyon', 'chhat', 'sidhi', 'meda']);

// ───────────── overdose and poison ─────────────
export const SWALLOW = C(['మింగ', 'விழுங்', 'ನುಂಗ', 'निगल', 'swallowed', 'swallow', 'gulped', 'ingested', 'drank', 'consumed', 'nigal', 'nigli', 'nigala', 'minguthu', 'mingesa', 'mingesanu', 'mingide', 'pi li', 'pi liya', 'pi gaya', 'pi gayi', 'pi ke', 'पी ली', 'पी लिया', 'పోసుకున్న', 'తాగ', 'குடித்', 'ಕುಡಿ']);
export const INGEST_PAST = C(['took', 'taken', 'had', 'ate', 'eaten', 'swallowed', 'gulped', 'drank', 'consumed', 'kha li', 'kha liya', 'kha gaya', 'kha gayi', 'khaa li', 'le li', 'le liya', 'li hai', 'liya hai', 'pi li', 'pi liya', 'vesukunnanu', 'vesukunna', 'vesukunnaru', 'vesukunnadu', 'tinnanu', 'tinnaru', 'tinesanu', 'tinesadu', 'tinesindi', 'tagesanu', 'saapitten', 'saapittan', 'saapittu', 'saapitturukken', 'eduthen', 'eduthukonden', 'potten', 'pottuten', 'kudichen', 'pottu', 'potutaru', 'pottutaru', 'போட்டு', 'tinde', 'tindide', 'tindubit', 'tindubitt', 'mingesadu', 'mingesaru', 'mingesindi', 'saapittuttan', 'saapittuttaan', 'saapitudhaan', 'sapittu', 'தின்', 'சாப்பிட்டுவிட்ட', 'ತಿಂದುಬಿಟ್ಟ', 'తినేశ', 'మింగేశ', 'tindaru', 'togonde', 'tegedukonde', 'kudidhe', 'खा ली', 'खा लिया', 'ले ली', 'ले लिया', 'पी ली', 'వేసుకున్న', 'తిన్న', 'తినేశ', 'சாப்பிட்ட', 'எடுத்த', 'குடித்த', 'ತಿಂದ', 'ತೆಗೆದುಕೊಂಡ', 'ಕುಡಿದ']);
export const SLEEP_PILL = C(['sleeping pill', 'sleeping pills', 'sleeping tablet', 'sleeping tablets', 'sleeping medicine', 'sleep pills', 'sleep tablets', 'sedative', 'sedatives', 'neend ki goli', 'neend ki dawai', 'neend ki goliyan', 'neend ki gooli', 'nidra matra', 'nidra mathre', 'thookka maathirai', 'thookka mathirai', 'नींद की गोली', 'नींद की दवा', 'నిద్ర మాత్ర', 'தூக்க மாத்திரை', 'ನಿದ್ರೆ ಮಾತ್ರೆ']);
export const ALL_WORDS = C(['all', 'saari', 'saare', 'sari', 'sabhi', 'sab', 'poori', 'puri', 'pura', 'poora', 'anni', 'motham', 'mottam', 'ellaa', 'ellam', 'ellaam', 'muzhu', 'muzhuvathum', 'poorthi', 'sampoorna', 'whole', 'entire', 'full', 'सारी', 'सारे', 'सभी', 'पूरी', 'पूरा', 'అన్ని', 'మొత్తం', 'எல்லா', 'முழு', 'ಎಲ್ಲಾ', 'ಎಲ್ಲ', 'ಪೂರ್ತಿ']);
export const CONTAINER = C(['bottle', 'strip', 'packet', 'pack', 'patta', 'sheet', 'box', 'dabba', 'dabbi', 'bottel', 'बोतल', 'पत्ता', 'पैकेट', 'డబ్బా', 'సీసా', 'பாட்டில்', 'ಬಾಟಲ್']);

// ───────────── context ─────────────
export const NEGATORS = C(['no', 'not', 'without', 'never', 'zero', 'nil', 'nothing', 'free of', 'dont have', "don't have", 'doesnt have', 'no more', 'resolved', 'gone']);
export const NEG_FILLER = new Set(['any', 'a', 'the', 'more', 'longer', 'having', 'have', 'has', 'got', 'feel', 'feeling', 'experience', 'experiencing', 'i', 'am', 'is', 'was', 'currently', 'today', 'now', 'of', 'much', 'such', 'that', 'this']);
export const NEG_AFTER = C(['nahi hai', 'nahin hai', 'nahi', 'nahin', 'ledu', 'ledhu', 'illa', 'illai', 'illa', 'kam ho gaya', 'theek ho gaya', 'नहीं है', 'नहीं', 'లేదు', 'இல்லை', 'ಇಲ್ಲ']);
export const PRESENT = C(['now', 'right now', 'again', 'just now', 'currently', 'abhi', 'ippo', 'ippodu', 'eega', 'iga', 'अभी', 'ఇప్పుడు', 'இப்போது', 'ಈಗ']);
export const HISTORY_RE = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|many|few|several|some)\s*(years?|yrs?|months?|weeks?)\s*(ago|back|before)\b|\blast (year|month|week)\b|\bin the past\b|\bhistory of\b|\bsince childhood\b|\bpreviously\b|\bsaal pehle\b|\bsal pehle\b|\bsaal pahle\b|साल पहले|वर्ष पहले|సంవత్సరాల క్రితం|ఏళ్ల క్రితం|ఏళ్ళ క్రితం|வருடங்களுக்கு முன்|ஆண்டுகளுக்கு முன்|ವರ್ಷಗಳ ಹಿಂದೆ|\bvarshala kritham\b|\bvarushathukku munnadi\b|\bvarshada hindhe\b/;

export const tokens = (t: string): string[] => tokenize(t).map(squash);
export { anyOf, firstIndex };

// "I dont wanna live like this", "jeena bekaar hai": a word for life next to a refusal or a verdict.
export const LIFE_WORDS = C(['live', 'living', 'life', 'jeena', 'jeene', 'jeevan', 'zindagi', 'jindagi', 'jeevitham', 'jeevana', 'vaazhkai', 'vazhkai', 'vaazha', 'bratuku', 'bratakadam', 'badukalu', 'badukbeku', 'जीना', 'जीने', 'जीवन', 'ज़िंदगी', 'जिंदगी', 'బతుకు', 'బ్రతుకు', 'జీవితం', 'வாழ்க்கை', 'வாழ', 'ಬದುಕು', 'ಜೀವನ']);
export const REFUSAL = C(['dont', "don't", 'not', 'no', 'never', 'cant', "can't", 'nahi', 'nahin', 'venam', 'vendam', 'vaddu', 'ledu', 'illa', 'illai', 'bekaar', 'useless', 'worthless', 'meaningless', 'burden', 'waste', 'tired', 'sick', 'नहीं', 'बेकार', 'వద్దు', 'లేదు', 'வேண்டாம்', 'இல்லை', 'ಬೇಡ', 'ಇಲ್ಲ']);
export const LIFE_WISH = C(['want', 'wanna', 'wish', 'anymore', 'any more', 'longer', 'like this', 'chahta', 'chahti', 'chahiye', 'ichha', 'mann', 'bekaar', 'useless', 'worthless', 'meaningless', 'burden', 'tired', 'sick', 'ishtam', 'ishta', 'pidikala', 'pidikkala', 'viruppam', 'चाहता', 'चाहती', 'इच्छा', 'मन', 'బేకార్', 'ఇష్టం', 'பிடிக்க', 'விருப்பம்', 'ಇಷ್ಟ', 'ಅನಿಸ']);
export const JUMP = C(['jump', 'jumping', 'kudna', 'koodhu', 'dooku', 'jump off', 'jump from']);
export const HEIGHT = C(['terrace', 'roof', 'balcony', 'bridge', 'building', 'cliff', 'chhat', 'chhath', 'chat']);
export const HUMOR = C(['laugh', 'laughing', 'laughter', 'lol', 'lmao', 'haha', 'embarrassment', 'embarrassed', 'shame', 'boredom', 'bored', 'thirst', 'hunger', 'hungry']);

// more emergencies
export const GETUP = C(['cant get up', "can't get up", 'cannot get up', 'not able to get up', 'unable to get up', 'wont get up', 'not getting up', 'eltilla', 'eltillla', 'elalla', 'eddilla', 'elolla', 'etthilla', 'ezhundhirikka', 'edhunthirikka', 'levatledu', 'lechadam ledu', 'uth nahi', 'uth nahin', 'उठ नहीं', 'ఏళ్తిల్ల', 'ఏళ్ళ', 'లేవ', 'எழுந்தி', 'ಏಳ್ತಿಲ್ಲ', 'ಏಳುತ್ತಿಲ್ಲ', 'ಏಳ']);
export const GI_BLEED = C(['black stool', 'black stools', 'tarry stool', 'tarry stools', 'black tarry', 'melena', 'kala potty', 'kaala potty', 'nalla motion', 'blood in stool', 'blood in urine', 'bloody stool']);
export const STING = C(['scorpion', 'bichhu', 'bichu', 'thelu', 'thael', 'stung', 'sting', 'बिच्छू', 'తేలు', 'தேள்', 'ಚೇಳು']);
export const PREGNANT = C(['pregnant', 'pregnancy', 'delivery', 'garbhvati', 'garbh', 'garbhini', 'pregnancy', 'गर्भवती', 'గర్భవతి', 'கர்ப்பிணி', 'ಗರ್ಭಿಣಿ']);
export const CONFUSED = C(['confused', 'confusion', 'disoriented', 'incoherent', 'drowsy', 'delirious', 'behosh', 'bhramit', 'kuzhappam', 'gandaragolam', 'gonda']);
export const SUGAR = C(['sugar', 'glucose', 'diabetes', 'diabetic', 'shakkar', 'sakkarai', 'sakkare', 'panchadara', 'शुगर', 'షుగర్', 'சுகர்', 'ಶುಗರ್']);
export const VISION_LOSS = C(['lost vision', 'lost my vision', 'vision loss', 'cant see', "can't see", 'cannot see', 'went blind', 'blind in', 'dark in front', 'nazar nahi', 'dikh nahi', 'kanipinchadam ledu', 'theriyala', 'kanalla', 'kaanuttilla', 'नज़र नहीं', 'दिख नहीं', 'కనిపించ', 'தெரியவில்லை', 'ಕಾಣ್ತಿಲ್ಲ', 'ಕಾಣುತ್ತಿಲ್ಲ']);
export const HEADACHE = C(['headache', 'sar dard', 'sirdard', 'thala vali', 'thalavali', 'tala noppi', 'thalanoppi', 'tale novu', 'talenovu', 'सिरदर्द', 'सर दर्द', 'తలనొప్పి', 'தலைவலி', 'ತಲೆನೋವು']);
export const BP_HIGH_RE = /\b(1[89]\d|2\d\d)\s*\/\s*(1[1-9]\d|[2-9]\d)\b/;
export const FINE_NOW_RE = /\bab (theek|thik|sahi|better|ok)\b|ab nahi hai|\b(fine|better|ok|okay|normal|good|well|relieved|gone|resolved|recovered)\s+(now|today|ippo|abhi)\b|\b(now|today|ippo|abhi)\s+(fine|better|ok|okay|normal|good)\b|अब ठीक|ఇప్పుడు బాగ|இப்போது நன்ற|ಈಗ ಚೆನ್ನ/;
export const TROUBLE_NOUNS = C(['takleef', 'taklif', 'dikkat', 'problem', 'difficulty', 'trouble', 'kashtam', 'kashta', 'kasta', 'तकलीफ', 'दिक्कत', 'కష్ట', 'கஷ்ட', 'ಕಷ್ಟ']);

export const FIRE = C(['fire', 'aag', 'agni', 'mantalu', 'thee', 'benki']);
export const FIRE_HELP = C(['burning', 'burnt', 'caught', 'help', 'jal', 'jalna', 'jal gaya', 'jal raha', 'badly']);
export const BURN = C(['burn', 'burns', 'scald', 'scalded', 'blister', 'blisters']);
export const BURN_BAD = C(['severe', 'badly', 'third degree', 'whole', 'face', 'large', 'bahut']);
export const DROWN = C(['drown', 'drowned', 'drowning', 'doob', 'doobna', 'doob gaya', 'doob raha', 'munigi', 'munigipoyadu', 'munzhi', 'munzhiduchu', 'munugi', 'मुनिगि', 'डूब', 'మునిగి', 'மூழ்க', 'ಮುಳುಗ']);
export const BABY = C(['baby', 'infant', 'newborn', 'toddler', 'child', 'kid', 'bachcha', 'bachche', 'bachchi', 'baccha', 'kutti', 'kuzhandhai', 'magu', 'pilla', 'pillavadu', 'paapa', 'papu', 'makkalu', 'बच्चा', 'बच्चे', 'बच्ची', 'చిన్న', 'బిడ్డ', 'குழந்தை', 'ಮಗು']);
export const LIMP = C(['limp', 'floppy', 'lifeless', 'not crying', 'stiff', 'cold and stiff', 'not feeding', 'rona nahi', 'edavatledu', 'azhavillai', 'aluttilla']);
export const ABDOMEN = C(['stomach', 'abdomen', 'abdominal', 'belly', 'pet', 'kadupu', 'vayiru', 'hotte', 'पेट', 'కడుపు', 'வயிறு', 'ಹೊಟ್ಟೆ']);
export const SEVERE = C(['severe', 'unbearable', 'terrible', 'extreme', 'intense', 'worst', 'sharp', 'hard', 'rigid', 'bahut tez', 'asahya', 'தாங்க', 'ತಡೆಯ']);
export const VOMIT = C(['vomit', 'vomiting', 'vomited', 'vomits', 'ulti', 'vaanti', 'vanti', 'vaanthi', 'vantulu', 'vaanthi', 'वांति', 'उल्टी', 'వాంతి', 'வாந்தி', 'ವಾಂತಿ']);
export const BLOOD_ANY = C(['blood', 'khoon', 'raktam', 'raktha', 'rakta', 'ratham', 'raththam', 'खून', 'రక్తం', 'ரத்தம்', 'இரத்தம்', 'ರಕ್ತ']);
export const SPURT = C(['spurting', 'spurt', 'spouting', 'gushing', 'pouring', 'pumping', 'soaked', 'dripping', 'beh', 'bahrahi', 'ottuthu', 'kottuthu', 'chimmuthundi']);
export const GAS_CONTEXT = C(['spicy', 'gas', 'acidity', 'acid reflux', 'reflux', 'heartburn', 'indigestion', 'after eating', 'after food', 'after meal', 'after dinner', 'after lunch', 'khane ke baad', 'khana khane', 'gas ho']);
export const SCHEDULE_TALK = /\b(as per|as prescribed|as told|as advised|on time|according to|per schedule|as directed)\b/;
export const YEAR_RE = /\bin (19|20)\d\d\b|\bas a child\b|\bin childhood\b|\bwhen i was (a )?(kid|child|young)\b|\bbachpan\b|बचपन/;
export const DYING_IDIOM = /\bdying (to|for|of (laughter|embarrassment|shame|boredom|thirst|hunger))\b/;
