/**
 * Mixed-language word map: spoken phrase → English meaning the parser understands.
 * Hindi (Latin + Devanagari), Telugu, Tamil and Kannada (Latin + native script).
 * Longer phrases are applied before shorter ones.
 */
export const WORD_MAP: [string[], string][] = [
  // meal + relation (Hindi/Telugu/Tamil/Kannada put the relation after the meal word)
  [['nashte se pehle', 'naashte se pehle', 'nashta se pehle', 'नाश्ते से पहले', 'tiffin mundu', 'టిఫిన్ ముందు', 'టిఫిన్ కి ముందు', 'டிஃபன் முன்', 'ತಿಂಡಿಗೆ ಮುಂಚೆ', 'tindi munche'], 'before breakfast'],
  [['nashte ke baad', 'naashte ke baad', 'nashta ke baad', 'नाश्ते के बाद', 'tiffin tarvata', 'టిఫిన్ తర్వాత', 'టిఫిన్ తిన్నాక', 'டிஃபன் பிறகு', 'ತಿಂಡಿ ನಂತರ', 'tindi nantara'], 'after breakfast'],
  [['raat ke khane ke baad', 'raat ke khaane ke baad', 'रात के खाने के बाद', 'రాత్రి భోజనం తర్వాత', 'இரவு உணவுக்குப் பிறகு', 'ರಾತ್ರಿ ಊಟದ ನಂತರ'], 'after dinner'],
  [['raat ke khane se pehle', 'raat ke khaane se pehle', 'रात के खाने से पहले', 'రాత్రి భోజనానికి ముందు', 'இரவு உணவுக்கு முன்', 'ರಾತ್ರಿ ಊಟಕ್ಕೆ ಮುಂಚೆ'], 'before dinner'],
  [['dopahar ke khane ke baad', 'दोपहर के खाने के बाद', 'మధ్యాహ్న భోజనం తర్వాత', 'மதிய உணவுக்குப் பிறகு', 'ಮಧ್ಯಾಹ್ನದ ಊಟದ ನಂತರ'], 'after lunch'],
  [['dopahar ke khane se pehle', 'दोपहर के खाने से पहले', 'మధ్యాహ్న భోజనానికి ముందు', 'மதிய உணவுக்கு முன்', 'ಮಧ್ಯಾಹ್ನದ ಊಟಕ್ಕೆ ಮುಂಚೆ'], 'before lunch'],
  [['nashta', 'naashta', 'nashte', 'नाश्ता', 'नाश्ते', 'tiffin', 'టిఫిన్', 'டிஃபன்', 'ತಿಂಡಿ', 'అల్పాహారం'], 'breakfast'],
  [['aadhi', 'aadha', 'आधी', 'आधा', 'sagam', 'సగం', 'pathi', 'பாதி', 'ardha', 'ಅರ್ಧ'], 'half'],
  [['తిన్నాక', 'అన్నం తిన్నాక', 'சாப்பாட்டுக்கு அப்புறம்', 'சாப்பிட்ட பின்', 'ಊಟ ಆದ ಮೇಲೆ', 'oota aada mele'], 'after food'],
  [['காலையில்', 'ಬೆಳಗ್ಗೆ', 'పొద్దున్నే'], 'morning'],
  [['raat ko', 'रात को', 'రాత్రికి', 'இரவில்'], 'night'],
  // frequency
  [['din mein do baar', 'din me do baar', 'din mein 2 baar', 'दिन में दो बार', 'రోజుకు రెండు సార్లు', 'roju ki rendu sarlu', 'rojuku rendu saarlu', 'rojuku rendu sarlu', 'roju ki rendu saarlu', 'ஒரு நாளைக்கு இரண்டு முறை', 'naalukku rendu murai', 'ದಿನಕ್ಕೆ ಎರಡು ಬಾರಿ', 'dinakke eradu baari'], 'twice a day'],
  [['din mein teen baar', 'din me teen baar', 'दिन में तीन बार', 'రోజుకు మూడు సార్లు', 'roju ki moodu sarlu', 'rojuku moodu saarlu', 'rojuku moodu sarlu', 'roju ki moodu saarlu', 'ஒரு நாளைக்கு மூன்று முறை', 'naalukku moonru murai', 'ದಿನಕ್ಕೆ ಮೂರು ಬಾರಿ', 'dinakke mooru baari'], 'thrice a day'],
  [['din mein ek baar', 'din me ek baar', 'दिन में एक बार', 'రోజుకు ఒకసారి', 'roju ki okasari', 'rojuku okasari', 'rojuki okasari', 'ஒரு நாளைக்கு ஒரு முறை', 'ದಿನಕ್ಕೆ ಒಂದು ಬಾರಿ', 'dinakke ondu baari'], 'once a day'],
  [['roz', 'rozana', 'roj', 'रोज़', 'रोज', 'रोजाना', 'ప్రతి రోజు', 'prati roju', 'தினமும்', 'dhinamum', 'thinamum', 'ಪ್ರತಿದಿನ', 'pratidina'], 'daily'],
  // food
  [['khaane ke baad', 'khane ke baad', 'khana khane ke baad', 'खाने के बाद', 'భోజనం తర్వాత', 'bhojanam tarvata', 'bhojanam tharvatha', 'bhojanam tarvatha', 'bhojanam tharvata', 'tinna tarvata', 'తిన్న తర్వాత', 'சாப்பிட்ட பிறகு', 'saapitta piragu', 'sapta apram', 'ಊಟದ ನಂತರ', 'oota nantara', 'ootada nantara'], 'after food'],
  [['khaane se pehle', 'khane se pehle', 'खाने से पहले', 'భోజనానికి ముందు', 'bhojananiki mundu', 'bhojanam mundu', 'bhojananiki mundhu', 'tine mundu', 'తినే ముందు', 'சாப்பிடுவதற்கு முன்', 'saapiduvatharku mun', 'ಊಟದ ಮೊದಲು', 'oota modalu', 'ootada modalu'], 'before food'],
  [['khaali pet', 'khali pet', 'खाली पेट', 'ఖాళీ కడుపుతో', 'khali kadupu', 'வெறும் வயிற்றில்', 'verum vayitril', 'ಖಾಲಿ ಹೊಟ್ಟೆ', 'khali hotte'], 'empty stomach'],
  // time of day
  [['sone se pehle', 'सोने से पहले', 'పడుకునే ముందు', 'padukune mundu', 'படுக்கும் முன்', 'padukkum mun', 'ಮಲಗುವ ಮೊದಲು', 'malaguva modalu'], 'bedtime'],
  [['subah', 'सुबह', 'ఉదయం', 'udayam', 'పొద్దున', 'podduna', 'காலை', 'kaalai', 'ಬೆಳಿಗ್ಗೆ', 'beligge'], 'morning'],
  [['dopahar', 'dopehar', 'दोपहर', 'మధ్యాహ్నం', 'madhyahnam', 'madhyanam', 'மதியம்', 'madhiyam', 'ಮಧ್ಯಾಹ್ನ', 'madhyahna'], 'afternoon'],
  [['shaam', 'sham', 'शाम', 'సాయంత్రం', 'sayantram', 'மாலை', 'maalai', 'ಸಂಜೆ', 'sanje'], 'evening'],
  [['raat', 'रात', 'రాత్రి', 'ratri', 'இரவு', 'iravu', 'ರಾತ್ರಿ'], 'night'],
  // units and things
  [['goli', 'गोली', 'మాత్ర', 'matra', 'మాత్రలు', 'மாத்திரை', 'maathirai', 'ಮಾತ್ರೆ', 'maatre'], 'tablet'],
  [['baar', 'बार', 'సార్లు', 'sarlu', 'முறை', 'murai', 'ಬಾರಿ', 'baari'], 'times'],
  [['hafta', 'hafte', 'हफ्ता', 'हफ्ते', 'వారం', 'vaaram', 'వారాలు', 'வாரம்', 'ವಾರ'], 'week'],
  [['mahina', 'mahine', 'महीना', 'महीने', 'నెల', 'నెలలు', 'nela', 'nelalu', 'மாதம்', 'maadham', 'ತಿಂಗಳು', 'tingalu'], 'month'],
  [['din', 'दिन', 'రోజులు', 'rojulu', 'నాళ్ళు', 'நாள்', 'நாட்கள்', 'naal', 'naatkal', 'ದಿನ', 'ದಿನಗಳು', 'dina', 'dinagalu'], 'day'],
  [['paidal chalna', 'paidal chaliye', 'पैदल चलना', 'నడక', 'nadaka', 'నడవాలి', 'நடைப்பயிற்சி', 'நடைபயிற்சி', 'nadai payirchi', 'ನಡಿಗೆ', 'nadige'], 'walk'],
  [['cheeni nahi', 'chini nahi', 'चीनी नहीं', 'చక్కెర వద్దు', 'chakkera vaddu', 'சர்க்கரை வேண்டாம்', 'sarkarai vendam', 'ಸಕ್ಕರೆ ಬೇಡ', 'sakkare beda'], 'no sugar'],
  [['ke baad', 'के बाद', 'తర్వాత', 'பிறகு', 'ನಂತರ'], 'after'],
  [['se pehle', 'से पहले', 'ముందు', 'முன்', 'ಮೊದಲು'], 'before'],
];

/** Number words in Indian languages. Only applied when a unit follows ("do goli", "teen mahine"). */
export const NUMBER_WORDS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, pandrah: 15, bees: 20, tees: 30,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'दस': 10,
  okati: 1, okka: 1, rendu: 2, moodu: 3, nalugu: 4, aidu: 5, padi: 10,
  'ఒకటి': 1, 'ఒక': 1, 'రెండు': 2, 'మూడు': 3, 'నాలుగు': 4, 'ఐదు': 5, 'పది': 10,
  onru: 1, oru: 1, irandu: 2, moonru: 3, naangu: 4, ainthu: 5, pathu: 10,
  'ஒன்று': 1, 'ஒரு': 1, 'இரண்டு': 2, 'மூன்று': 3, 'நான்கு': 4, 'ஐந்து': 5, 'பத்து': 10,
  ondu: 1, eradu: 2, mooru: 3, naalku: 4, aidhu: 5, hattu: 10,
  'ಒಂದು': 1, 'ಎರಡು': 2, 'ಮೂರು': 3, 'ನಾಲ್ಕು': 4, 'ಐದು': 5, 'ಹತ್ತು': 10,
};
