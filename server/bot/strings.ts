import type { Lang } from '@rem/core';

/**
 * Fixed, human-reviewed bot texts in each patient's language (rule 5). Nothing here is generated or machine-translated at run time,
 * and nothing falls back to another language. DRAFT wording: every string needs native-speaker review before the pilot.
 * Placeholders: {doctor} {clinic} {time} {date} {name} {phone} {hours} {day} {list} {partner} {patient} {status} {language} {url} {contact}.
 * Titles of buttons are at most 20 characters and list rows at most 24, checked per language by the tests.
 */
export interface MenuRows {
  today: string; plan: string; messageDoctor: string; records: string; sharing: string; helper: string; language: string; stop: string; help: string;
}

export interface BotStrings {
  /** After the 108 line: where the message went. */
  sentToDoctor: string;
  /** For a question to the doctor: honest, with the 108 line. */
  directedSent: string;
  closedNow: string;
  closedNowDay: string;
  voiceReply: string;
  mediaReply: string;
  forwarded: string;
  unknownNotice: string;
  joinInvalid: string;
  joinOtherNumber: string;
  chooseLanguage: string;
  languageButton: string;
  menuBody: string;
  menuButton: string;
  menu: MenuRows;
  stopAsk: string;
  stopYes: string;
  stopKeep: string;
  stopped: string;
  restarted: string;
  restartedNothing: string;
  wrongNumberAsk: string;
  wrongNumber: string;
  itsMe: string;
  wrongNumberDone: string;
  itsMeDone: string;
  listenSent: string;
  listenUnavailable: string;
  whose: string;
  whichDoctor: string;
  typeMessage: string;
  messageNone: string;
  todayHeader: string;
  todayNone: string;
  todayAllDone: string;
  planNone: string;
  helpText: string;
  helpDelete: string;
  deleteAsk: string;
  deleteYes: string;
  deleteNo: string;
  deleteScheduled: string;
  deleteCancelled: string;
  deleteNothing: string;
  languageChanged: string;
  nameAsk: string;
  nameDone: string;
  medicineWrong: string;
  courseEnded: string;
  courseEndedContact: string;
  alreadyNoted: string;
  reminderClosed: string;
  askTaken: string;
  notYet: string;
  noted: string;
  helperNone: string;
  helperLine: string;
  helperRemove: string;
  helperRemoved: string;
  partnerRemoved: string;
  sharingNone: string;
  sharingOne: string;
  sharingYes: string;
  sharingNo: string;
  sharingStop: string;
  sharingStart: string;
  sharingMany: string;
  languageOffer: string;
  identityAsk: string;
  identityNew: string;
  identityFull: string;
  recordsWhich: string;
  nothingPending: string;
  partnerThanks: string;
  partnerDeclined: string;
}

/** Each language's name in its own script (the language list shows these). */
export const LANG_OWN: Record<Lang, string> = { en: 'English', hi: 'हिन्दी', te: 'తెలుగు', ta: 'தமிழ்', kn: 'ಕನ್ನಡ' };

export const B: Record<Lang, BotStrings> = {
  en: {
    sentToDoctor: 'I have sent this to {doctor}.',
    directedSent: 'I have sent this to {doctor}. If this is an emergency, call 108.',
    closedNow: '{clinic} is closed now and opens at {time}. If this is an emergency, call 108 now.',
    closedNowDay: '{clinic} is closed now and opens on {day} at {time}. If this is an emergency, call 108 now.',
    voiceReply: "I can't listen to voice messages yet. Please tap a button or type your message.",
    mediaReply: "I can't use this yet. Please tap a button or type your message.",
    forwarded: "I can't act on forwarded messages. Type your own message or tap a button.",
    unknownNotice: "This is Rem, a reminder service used by clinics. We don't have your number. If your doctor uses Rem, scan the clinic's QR code or ask the clinic. If this is an emergency, call 108.",
    joinInvalid: 'This code is not valid or has expired. Please ask the clinic for a new one.',
    joinOtherNumber: 'This code was made for a different phone number. Please ask the clinic.',
    chooseLanguage: 'Choose your language',
    languageButton: 'Language',
    menuBody: 'Hello {name}. What would you like?',
    menuButton: 'Menu',
    menu: { today: "Today's medicines", plan: 'My plan', messageDoctor: 'Message my doctor', records: 'My records', sharing: 'Who sees my history', helper: 'My helper', language: 'Language', stop: 'Stop reminders', help: 'Help & privacy' },
    stopAsk: 'Stop all reminders from Rem? Your medicines are not changed.',
    stopYes: 'Yes, stop',
    stopKeep: 'Keep reminders',
    stopped: 'You will not get any more messages from Rem. Your medicines are not changed. To start again, send START.',
    restarted: 'Welcome back. Your reminders are on again for: {list}.',
    restartedNothing: 'Welcome back. You have no medicines due right now.',
    wrongNumberAsk: 'Is this the wrong number?',
    wrongNumber: 'Wrong number',
    itsMe: "It's me",
    wrongNumberDone: 'Thank you. I will not send messages to this number for this patient again. I have told the clinic.',
    itsMeDone: 'OK. I have noted your choice. To start again, send START.',
    listenSent: 'Here is the same message as a voice note.',
    listenUnavailable: 'I cannot play audio right now. Please ask the clinic to read this to you.',
    whose: 'For whom?',
    whichDoctor: 'Which doctor?',
    typeMessage: 'Type your message for {doctor}.',
    messageNone: 'I can send a message to a doctor only while you have a plan from them. Please contact the clinic.',
    todayHeader: 'Today, {date}',
    todayNone: 'No medicines are scheduled for today.',
    todayAllDone: "All of today's medicines are done.",
    planNone: 'You have no active plan.',
    helpText: 'Rem sends medicine reminders from your doctor. Tap the buttons on my messages. Send MENU for more, STOP to stop. Privacy: {url}. Questions about your data: {contact}. Clinic: {clinic} {phone}. {hours}',
    helpDelete: 'To delete your data, send: delete my data',
    deleteAsk: 'Delete all Rem data for {name}? Your messages, reminders and contact details will be deleted. Your doctor may keep their prescription record.',
    deleteYes: 'Delete',
    deleteNo: 'Cancel',
    deleteScheduled: 'Your request is noted. Your data will be deleted in 48 hours. To stop this, send CANCEL before then.',
    deleteCancelled: 'Cancelled. Nothing will be deleted.',
    deleteNothing: 'There is no deletion request to cancel.',
    languageChanged: 'OK. I will now send your messages in {language}.',
    nameAsk: 'Type your correct name.',
    nameDone: 'Thank you. I have updated your name.',
    medicineWrong: 'Only {doctor} can change your plan. I have told the doctor.',
    courseEnded: 'No medicine is due. Your plan from {doctor} ended on {date}.',
    courseEndedContact: 'Your plan from {doctor} ended on {date}. Please contact {clinic} on {phone}.',
    alreadyNoted: 'This was already noted ✅',
    reminderClosed: 'This reminder has closed.',
    askTaken: 'Did you take your {time} medicines?',
    notYet: 'Not yet',
    noted: 'Noted.',
    helperNone: 'No helper is set up for you.',
    helperLine: 'Your helper is {partner}.',
    helperRemove: 'Remove',
    helperRemoved: 'OK. {partner} will no longer get messages about you.',
    partnerRemoved: 'You will no longer get messages about {patient}.',
    sharingNone: 'No clinic has your history.',
    sharingOne: '{doctor} ({clinic}): {status}.',
    sharingYes: 'can see your history',
    sharingNo: 'cannot see your history',
    sharingStop: 'Stop sharing',
    sharingStart: 'Share',
    sharingMany: 'Who can see your history:\n{list}\nChoose one.',
    languageOffer: 'Would you like to change your language?',
    identityAsk: '{doctor} ({clinic}) has added a patient on this phone: {name}. Who is this for?',
    identityNew: 'Someone new',
    identityFull: 'This phone already has 3 people. Please tell me which one this is for.',
    recordsWhich: 'Whose records?',
    nothingPending: 'Nothing is waiting for a reply right now. Send MENU for options.',
    partnerThanks: 'Thank you. I will message you only when {patient} does not confirm a dose.',
    partnerDeclined: 'OK. You will not get messages about {patient}.',
  },
  hi: {
    sentToDoctor: 'मैंने यह {doctor} को भेज दिया है।',
    directedSent: 'मैंने यह {doctor} को भेज दिया है। अगर यह आपातकाल है, तो 108 पर कॉल करें।',
    closedNow: '{clinic} अभी बंद है और {time} पर खुलेगा। अगर यह आपातकाल है, तो अभी 108 पर कॉल करें।',
    closedNowDay: '{clinic} अभी बंद है और {day} को {time} पर खुलेगा। अगर यह आपातकाल है, तो अभी 108 पर कॉल करें।',
    voiceReply: 'मैं अभी वॉइस संदेश नहीं सुन सकता। कृपया बटन दबाएँ या लिखकर भेजें।',
    mediaReply: 'मैं अभी इसे इस्तेमाल नहीं कर सकता। कृपया बटन दबाएँ या लिखकर भेजें।',
    forwarded: 'मैं फ़ॉरवर्ड किए गए संदेश पर कुछ नहीं कर सकता। अपना संदेश लिखें या बटन दबाएँ।',
    unknownNotice: 'यह Rem है, क्लिनिकों द्वारा इस्तेमाल की जाने वाली रिमाइंडर सेवा। हमारे पास आपका नंबर नहीं है। अगर आपके डॉक्टर Rem का उपयोग करते हैं, तो क्लिनिक का QR कोड स्कैन करें या क्लिनिक से पूछें। अगर यह आपातकाल है, तो 108 पर कॉल करें।',
    joinInvalid: 'यह कोड सही नहीं है या समाप्त हो गया है। कृपया क्लिनिक से नया कोड माँगें।',
    joinOtherNumber: 'यह कोड किसी दूसरे फ़ोन नंबर के लिए बना था। कृपया क्लिनिक से पूछें।',
    chooseLanguage: 'अपनी भाषा चुनें',
    languageButton: 'भाषा',
    menuBody: 'नमस्ते {name} जी। आप क्या चाहते हैं?',
    menuButton: 'मेनू',
    menu: { today: 'आज की दवाइयाँ', plan: 'मेरी योजना', messageDoctor: 'डॉक्टर को संदेश', records: 'मेरे रिकॉर्ड', sharing: 'मेरा इतिहास कौन देखे', helper: 'मेरा सहायक', language: 'भाषा', stop: 'रिमाइंडर रोकें', help: 'मदद और गोपनीयता' },
    stopAsk: 'Rem के सभी रिमाइंडर रोकें? आपकी दवाइयाँ नहीं बदलती हैं।',
    stopYes: 'हाँ, रोकें',
    stopKeep: 'चालू रखें',
    stopped: 'अब आपको Rem से कोई संदेश नहीं मिलेगा। आपकी दवाइयाँ नहीं बदली हैं। फिर शुरू करने के लिए START लिखें।',
    restarted: 'फिर से स्वागत है। आपके रिमाइंडर फिर से चालू हैं: {list}।',
    restartedNothing: 'फिर से स्वागत है। अभी कोई दवा लेनी बाकी नहीं है।',
    wrongNumberAsk: 'क्या यह गलत नंबर है?',
    wrongNumber: 'गलत नंबर',
    itsMe: 'यह मैं हूँ',
    wrongNumberDone: 'धन्यवाद। मैं इस मरीज़ के लिए इस नंबर पर फिर संदेश नहीं भेजूँगा। मैंने क्लिनिक को बता दिया है।',
    itsMeDone: 'ठीक है, आपका चुनाव दर्ज कर लिया। फिर शुरू करने के लिए START लिखें।',
    listenSent: 'यही संदेश वॉइस नोट में।',
    listenUnavailable: 'मैं अभी ऑडियो नहीं चला सकता। कृपया क्लिनिक से इसे पढ़कर सुनाने को कहें।',
    whose: 'किसके लिए?',
    whichDoctor: 'कौन से डॉक्टर?',
    typeMessage: '{doctor} के लिए अपना संदेश लिखें।',
    messageNone: 'मैं डॉक्टर को संदेश तभी भेज सकता हूँ जब उनकी योजना आपके पास हो। कृपया क्लिनिक से संपर्क करें।',
    todayHeader: 'आज, {date}',
    todayNone: 'आज कोई दवा तय नहीं है।',
    todayAllDone: 'आज की सभी दवाइयाँ हो गई हैं।',
    planNone: 'आपकी कोई चालू योजना नहीं है।',
    helpText: 'Rem आपके डॉक्टर की ओर से दवा के रिमाइंडर भेजता है। मेरे संदेशों के बटन दबाएँ। और विकल्पों के लिए MENU, रोकने के लिए STOP लिखें। गोपनीयता: {url}। आपके डेटा के सवाल: {contact}। क्लिनिक: {clinic} {phone}। {hours}',
    helpDelete: 'अपना डेटा हटाने के लिए लिखें: delete my data',
    deleteAsk: '{name} का सारा Rem डेटा हटाएँ? आपके संदेश, रिमाइंडर और संपर्क जानकारी हटा दी जाएगी। आपके डॉक्टर अपना पर्चे का रिकॉर्ड रख सकते हैं।',
    deleteYes: 'हटाएँ',
    deleteNo: 'रद्द करें',
    deleteScheduled: 'आपका अनुरोध दर्ज हो गया। आपका डेटा 48 घंटे में हटा दिया जाएगा। रोकने के लिए तब तक CANCEL लिखें।',
    deleteCancelled: 'रद्द हो गया। कुछ नहीं हटाया जाएगा।',
    deleteNothing: 'रद्द करने के लिए कोई हटाने का अनुरोध नहीं है।',
    languageChanged: 'ठीक है। अब मैं आपको {language} में संदेश भेजूँगा।',
    nameAsk: 'अपना सही नाम लिखें।',
    nameDone: 'धन्यवाद। आपका नाम बदल दिया गया है।',
    medicineWrong: 'आपकी योजना सिर्फ़ {doctor} बदल सकते हैं। मैंने डॉक्टर को बता दिया है।',
    courseEnded: 'अभी कोई दवा लेनी बाकी नहीं है। {doctor} की आपकी योजना {date} को पूरी हो गई।',
    courseEndedContact: '{doctor} की आपकी योजना {date} को पूरी हो गई। कृपया {clinic} से {phone} पर संपर्क करें।',
    alreadyNoted: 'यह पहले ही दर्ज हो चुका है ✅',
    reminderClosed: 'यह रिमाइंडर बंद हो चुका है।',
    askTaken: 'क्या आपने {time} की दवाइयाँ ले लीं?',
    notYet: 'अभी नहीं',
    noted: 'दर्ज कर लिया।',
    helperNone: 'आपके लिए कोई सहायक नहीं जुड़ा है।',
    helperLine: 'आपके सहायक {partner} हैं।',
    helperRemove: 'हटाएँ',
    helperRemoved: 'ठीक है। {partner} को अब आपके बारे में संदेश नहीं मिलेंगे।',
    partnerRemoved: 'आपको अब {patient} के बारे में संदेश नहीं मिलेंगे।',
    sharingNone: 'किसी क्लिनिक के पास आपका इतिहास नहीं है।',
    sharingOne: '{doctor} ({clinic}): {status}।',
    sharingYes: 'आपका इतिहास देख सकते हैं',
    sharingNo: 'आपका इतिहास नहीं देख सकते',
    sharingStop: 'साझा करना बंद करें',
    sharingStart: 'साझा करें',
    sharingMany: 'आपका इतिहास कौन देख सकता है:\n{list}\nएक चुनें।',
    languageOffer: 'क्या आप अपनी भाषा बदलना चाहते हैं?',
    identityAsk: '{doctor} ({clinic}) ने इस फ़ोन पर एक मरीज़ जोड़ा है: {name}। यह किसके लिए है?',
    identityNew: 'कोई नया व्यक्ति',
    identityFull: 'इस फ़ोन पर पहले से 3 लोग हैं। कृपया बताएँ यह किसके लिए है।',
    recordsWhich: 'किसके रिकॉर्ड?',
    nothingPending: 'अभी किसी जवाब का इंतज़ार नहीं है। विकल्पों के लिए MENU लिखें।',
    partnerThanks: 'धन्यवाद। जब {patient} जी दवा की पुष्टि नहीं करेंगे, तभी मैं आपको संदेश भेजूँगा।',
    partnerDeclined: 'ठीक है। आपको {patient} जी के बारे में संदेश नहीं मिलेंगे।',
  },
  te: {
    sentToDoctor: 'నేను దీన్ని {doctor} గారికి పంపాను.',
    directedSent: 'నేను దీన్ని {doctor} గారికి పంపాను. ఇది అత్యవసరమైతే, 108 కు కాల్ చేయండి.',
    closedNow: '{clinic} ఇప్పుడు మూసి ఉంది, {time} కు తెరుస్తారు. ఇది అత్యవసరమైతే, ఇప్పుడే 108 కు కాల్ చేయండి.',
    closedNowDay: '{clinic} ఇప్పుడు మూసి ఉంది, {day} నాడు {time} కు తెరుస్తారు. ఇది అత్యవసరమైతే, ఇప్పుడే 108 కు కాల్ చేయండి.',
    voiceReply: 'నేను ఇంకా వాయిస్ సందేశాలు వినలేను. దయచేసి బటన్ నొక్కండి లేదా టైప్ చేయండి.',
    mediaReply: 'నేను దీన్ని ఇంకా ఉపయోగించలేను. దయచేసి బటన్ నొక్కండి లేదా టైప్ చేయండి.',
    forwarded: 'ఫార్వర్డ్ చేసిన సందేశాలపై నేను ఏమీ చేయలేను. మీ సొంత సందేశం టైప్ చేయండి లేదా బటన్ నొక్కండి.',
    unknownNotice: 'ఇది Rem, క్లినిక్‌లు ఉపయోగించే రిమైండర్ సేవ. మా వద్ద మీ నంబర్ లేదు. మీ డాక్టర్ Rem ఉపయోగిస్తే, క్లినిక్ QR కోడ్‌ను స్కాన్ చేయండి లేదా క్లినిక్‌ను అడగండి. ఇది అత్యవసరమైతే, 108 కు కాల్ చేయండి.',
    joinInvalid: 'ఈ కోడ్ చెల్లదు లేదా గడువు ముగిసింది. దయచేసి క్లినిక్‌ను కొత్త కోడ్ అడగండి.',
    joinOtherNumber: 'ఈ కోడ్ వేరే ఫోన్ నంబర్ కోసం తయారైంది. దయచేసి క్లినిక్‌ను అడగండి.',
    chooseLanguage: 'మీ భాషను ఎంచుకోండి',
    languageButton: 'భాష',
    menuBody: 'నమస్కారం {name} గారు. మీకు ఏమి కావాలి?',
    menuButton: 'మెనూ',
    menu: { today: 'ఈరోజు మందులు', plan: 'నా ప్రణాళిక', messageDoctor: 'డాక్టర్‌కు సందేశం', records: 'నా రికార్డులు', sharing: 'నా చరిత్ర ఎవరికి', helper: 'నా సహాయకులు', language: 'భాష', stop: 'రిమైండర్లు ఆపండి', help: 'సహాయం, గోప్యత' },
    stopAsk: 'Rem రిమైండర్లన్నీ ఆపాలా? మీ మందులు మారవు.',
    stopYes: 'అవును, ఆపండి',
    stopKeep: 'కొనసాగించండి',
    stopped: 'ఇకపై మీకు Rem నుండి సందేశాలు రావు. మీ మందులు మారలేదు. మళ్లీ మొదలుపెట్టడానికి START అని పంపండి.',
    restarted: 'మళ్లీ స్వాగతం. మీ రిమైండర్లు మళ్లీ మొదలయ్యాయి: {list}.',
    restartedNothing: 'మళ్లీ స్వాగతం. ఇప్పుడు వేసుకోవాల్సిన మందులు లేవు.',
    wrongNumberAsk: 'ఇది తప్పు నంబరా?',
    wrongNumber: 'తప్పు నంబర్',
    itsMe: 'ఇది నేనే',
    wrongNumberDone: 'ధన్యవాదాలు. ఈ రోగి కోసం ఈ నంబర్‌కు ఇంకా సందేశాలు పంపను. క్లినిక్‌కు తెలియజేశాను.',
    itsMeDone: 'సరే, మీ ఎంపికను నమోదు చేశాను. మళ్లీ మొదలుపెట్టడానికి START అని పంపండి.',
    listenSent: 'అదే సందేశం వాయిస్ నోట్‌గా.',
    listenUnavailable: 'నేను ఇప్పుడు ఆడియో ప్లే చేయలేను. దయచేసి క్లినిక్‌ను దీన్ని చదివి వినిపించమని అడగండి.',
    whose: 'ఎవరి కోసం?',
    whichDoctor: 'ఏ డాక్టర్?',
    typeMessage: '{doctor} గారికి మీ సందేశం టైప్ చేయండి.',
    messageNone: 'మీకు డాక్టర్ ప్రణాళిక ఉన్నప్పుడు మాత్రమే నేను సందేశం పంపగలను. దయచేసి క్లినిక్‌ను సంప్రదించండి.',
    todayHeader: 'ఈరోజు, {date}',
    todayNone: 'ఈరోజు ఏ మందులూ లేవు.',
    todayAllDone: 'ఈరోజు మందులన్నీ అయిపోయాయి.',
    planNone: 'మీకు చురుకైన ప్రణాళిక లేదు.',
    helpText: 'Rem మీ డాక్టర్ తరఫున మందుల రిమైండర్లు పంపుతుంది. నా సందేశాలలోని బటన్లను నొక్కండి. మరిన్ని ఎంపికలకు MENU, ఆపడానికి STOP అని పంపండి. గోప్యత: {url}. మీ డేటా గురించి ప్రశ్నలు: {contact}. క్లినిక్: {clinic} {phone}. {hours}',
    helpDelete: 'మీ డేటా తొలగించడానికి పంపండి: delete my data',
    deleteAsk: '{name} కు సంబంధించిన Rem డేటా మొత్తం తొలగించాలా? మీ సందేశాలు, రిమైండర్లు, సంప్రదింపు వివరాలు తొలగించబడతాయి. మీ డాక్టర్ తమ ప్రిస్క్రిప్షన్ రికార్డు ఉంచుకోవచ్చు.',
    deleteYes: 'తొలగించు',
    deleteNo: 'రద్దు',
    deleteScheduled: 'మీ అభ్యర్థన నమోదైంది. మీ డేటా 48 గంటల్లో తొలగించబడుతుంది. ఆపాలంటే అప్పటిలోగా CANCEL అని పంపండి.',
    deleteCancelled: 'రద్దు చేశాను. ఏదీ తొలగించబడదు.',
    deleteNothing: 'రద్దు చేయడానికి తొలగింపు అభ్యర్థన లేదు.',
    languageChanged: 'సరే. ఇకపై నేను మీకు {language} లో సందేశాలు పంపుతాను.',
    nameAsk: 'మీ సరైన పేరు టైప్ చేయండి.',
    nameDone: 'ధన్యవాదాలు. మీ పేరు మార్చాను.',
    medicineWrong: 'మీ ప్రణాళికను {doctor} గారు మాత్రమే మార్చగలరు. డాక్టర్‌కు తెలియజేశాను.',
    courseEnded: 'ఇప్పుడు వేసుకోవాల్సిన మందులు లేవు. {doctor} గారి మీ ప్రణాళిక {date} న ముగిసింది.',
    courseEndedContact: '{doctor} గారి మీ ప్రణాళిక {date} న ముగిసింది. దయచేసి {clinic} ను {phone} లో సంప్రదించండి.',
    alreadyNoted: 'ఇది ఇప్పటికే నమోదైంది ✅',
    reminderClosed: 'ఈ రిమైండర్ ముగిసింది.',
    askTaken: 'మీరు {time} మందులు వేసుకున్నారా?',
    notYet: 'ఇంకా లేదు',
    noted: 'నమోదు చేశాను.',
    helperNone: 'మీకు సహాయకులు ఎవరూ లేరు.',
    helperLine: 'మీ సహాయకులు {partner}.',
    helperRemove: 'తొలగించు',
    helperRemoved: 'సరే. {partner} కు ఇకపై మీ గురించి సందేశాలు రావు.',
    partnerRemoved: 'ఇకపై మీకు {patient} గురించి సందేశాలు రావు.',
    sharingNone: 'ఏ క్లినిక్ వద్దా మీ చరిత్ర లేదు.',
    sharingOne: '{doctor} ({clinic}): {status}.',
    sharingYes: 'మీ చరిత్రను చూడగలరు',
    sharingNo: 'మీ చరిత్రను చూడలేరు',
    sharingStop: 'షేర్ ఆపండి',
    sharingStart: 'షేర్ చేయండి',
    sharingMany: 'మీ చరిత్రను ఎవరు చూడగలరు:\n{list}\nఒకదాన్ని ఎంచుకోండి.',
    languageOffer: 'మీ భాషను మార్చాలనుకుంటున్నారా?',
    identityAsk: '{doctor} ({clinic}) ఈ ఫోన్‌లో ఒక రోగిని చేర్చారు: {name}. ఇది ఎవరి కోసం?',
    identityNew: 'కొత్త వ్యక్తి',
    identityFull: 'ఈ ఫోన్‌లో ఇప్పటికే 3 మంది ఉన్నారు. ఇది ఎవరి కోసమో చెప్పండి.',
    recordsWhich: 'ఎవరి రికార్డులు?',
    nothingPending: 'ఇప్పుడు ఏ జవాబూ అవసరం లేదు. ఎంపికల కోసం MENU అని పంపండి.',
    partnerThanks: 'ధన్యవాదాలు. {patient} గారు మందు నిర్ధారించనప్పుడు మాత్రమే మీకు సందేశం పంపుతాను.',
    partnerDeclined: 'సరే. మీకు {patient} గారి గురించి సందేశాలు రావు.',
  },
  ta: {
    sentToDoctor: 'இதை {doctor} அவர்களுக்கு அனுப்பிவிட்டேன்.',
    directedSent: 'இதை {doctor} அவர்களுக்கு அனுப்பிவிட்டேன். இது அவசரம் என்றால் 108-ஐ அழைக்கவும்.',
    closedNow: '{clinic} இப்போது மூடப்பட்டுள்ளது, {time} மணிக்கு திறக்கும். இது அவசரம் என்றால் இப்போதே 108-ஐ அழைக்கவும்.',
    closedNowDay: '{clinic} இப்போது மூடப்பட்டுள்ளது, {day} அன்று {time} மணிக்கு திறக்கும். இது அவசரம் என்றால் இப்போதே 108-ஐ அழைக்கவும்.',
    voiceReply: 'என்னால் இன்னும் குரல் செய்திகளைக் கேட்க முடியாது. தயவுசெய்து ஒரு பொத்தானை அழுத்தவும் அல்லது தட்டச்சு செய்யவும்.',
    mediaReply: 'என்னால் இதை இன்னும் பயன்படுத்த முடியாது. தயவுசெய்து ஒரு பொத்தானை அழுத்தவும் அல்லது தட்டச்சு செய்யவும்.',
    forwarded: 'முன்னனுப்பிய செய்திகளின் மீது என்னால் செயல்பட முடியாது. உங்கள் சொந்தச் செய்தியை தட்டச்சு செய்யவும் அல்லது பொத்தானை அழுத்தவும்.',
    unknownNotice: 'இது Rem, கிளினிக்குகள் பயன்படுத்தும் நினைவூட்டல் சேவை. எங்களிடம் உங்கள் எண் இல்லை. உங்கள் மருத்துவர் Rem பயன்படுத்தினால், கிளினிக்கின் QR குறியீட்டை ஸ்கேன் செய்யவும் அல்லது கிளினிக்கிடம் கேட்கவும். இது அவசரம் என்றால் 108-ஐ அழைக்கவும்.',
    joinInvalid: 'இந்தக் குறியீடு செல்லாது அல்லது காலாவதியாகிவிட்டது. தயவுசெய்து கிளினிக்கிடம் புதிய குறியீடு கேட்கவும்.',
    joinOtherNumber: 'இந்தக் குறியீடு வேறு தொலைபேசி எண்ணுக்காக உருவாக்கப்பட்டது. தயவுசெய்து கிளினிக்கிடம் கேட்கவும்.',
    chooseLanguage: 'உங்கள் மொழியைத் தேர்ந்தெடுக்கவும்',
    languageButton: 'மொழி',
    menuBody: 'வணக்கம் {name} அவர்களே. உங்களுக்கு என்ன வேண்டும்?',
    menuButton: 'பட்டியல்',
    menu: { today: 'இன்றைய மருந்துகள்', plan: 'என் திட்டம்', messageDoctor: 'மருத்துவருக்குச் செய்தி', records: 'என் பதிவுகள்', sharing: 'யார் பார்க்கலாம்', helper: 'என் உதவியாளர்', language: 'மொழி', stop: 'நினைவூட்டல் நிறுத்து', help: 'உதவி, தனியுரிமை' },
    stopAsk: 'Rem நினைவூட்டல்கள் அனைத்தையும் நிறுத்தவா? உங்கள் மருந்துகள் மாறாது.',
    stopYes: 'ஆம், நிறுத்து',
    stopKeep: 'தொடரவும்',
    stopped: 'இனி உங்களுக்கு Rem செய்திகள் வராது. உங்கள் மருந்துகள் மாறவில்லை. மீண்டும் தொடங்க START என அனுப்பவும்.',
    restarted: 'மீண்டும் வருக. உங்கள் நினைவூட்டல்கள் மீண்டும் தொடங்கின: {list}.',
    restartedNothing: 'மீண்டும் வருக. இப்போது எடுக்க வேண்டிய மருந்துகள் இல்லை.',
    wrongNumberAsk: 'இது தவறான எண்ணா?',
    wrongNumber: 'தவறான எண்',
    itsMe: 'இது நான்தான்',
    wrongNumberDone: 'நன்றி. இந்த நோயாளிக்காக இந்த எண்ணுக்கு இனி செய்தி அனுப்ப மாட்டேன். கிளினிக்கிற்குத் தெரிவித்துவிட்டேன்.',
    itsMeDone: 'சரி, உங்கள் தேர்வைப் பதிவு செய்தேன். மீண்டும் தொடங்க START என அனுப்பவும்.',
    listenSent: 'அதே செய்தி குரல் பதிவாக.',
    listenUnavailable: 'என்னால் இப்போது ஆடியோ இயக்க முடியாது. தயவுசெய்து கிளினிக்கிடம் இதைப் படித்துக் காட்டச் சொல்லுங்கள்.',
    whose: 'யாருக்காக?',
    whichDoctor: 'எந்த மருத்துவர்?',
    typeMessage: '{doctor} அவர்களுக்கான உங்கள் செய்தியை தட்டச்சு செய்யவும்.',
    messageNone: 'உங்களுக்கு மருத்துவரின் திட்டம் இருக்கும்போது மட்டுமே என்னால் செய்தி அனுப்ப முடியும். தயவுசெய்து கிளினிக்கைத் தொடர்பு கொள்ளவும்.',
    todayHeader: 'இன்று, {date}',
    todayNone: 'இன்று எந்த மருந்தும் இல்லை.',
    todayAllDone: 'இன்றைய மருந்துகள் அனைத்தும் முடிந்தன.',
    planNone: 'உங்களுக்கு செயலில் உள்ள திட்டம் இல்லை.',
    helpText: 'Rem உங்கள் மருத்துவரின் சார்பில் மருந்து நினைவூட்டல்களை அனுப்புகிறது. என் செய்திகளில் உள்ள பொத்தான்களை அழுத்தவும். மேலும் விருப்பங்களுக்கு MENU, நிறுத்த STOP என அனுப்பவும். தனியுரிமை: {url}. உங்கள் தரவு பற்றிய கேள்விகள்: {contact}. கிளினிக்: {clinic} {phone}. {hours}',
    helpDelete: 'உங்கள் தரவை நீக்க அனுப்பவும்: delete my data',
    deleteAsk: '{name} அவர்களுக்கான Rem தரவு அனைத்தையும் நீக்கவா? உங்கள் செய்திகள், நினைவூட்டல்கள், தொடர்பு விவரங்கள் நீக்கப்படும். உங்கள் மருத்துவர் தங்கள் மருந்துச்சீட்டுப் பதிவை வைத்திருக்கலாம்.',
    deleteYes: 'நீக்கு',
    deleteNo: 'ரத்து',
    deleteScheduled: 'உங்கள் கோரிக்கை பதிவாகிவிட்டது. உங்கள் தரவு 48 மணி நேரத்தில் நீக்கப்படும். நிறுத்த அதற்குள் CANCEL என அனுப்பவும்.',
    deleteCancelled: 'ரத்து செய்யப்பட்டது. எதுவும் நீக்கப்படாது.',
    deleteNothing: 'ரத்து செய்ய நீக்கக் கோரிக்கை எதுவும் இல்லை.',
    languageChanged: 'சரி. இனி உங்களுக்கு {language} மொழியில் செய்திகள் அனுப்புவேன்.',
    nameAsk: 'உங்கள் சரியான பெயரை தட்டச்சு செய்யவும்.',
    nameDone: 'நன்றி. உங்கள் பெயரை மாற்றிவிட்டேன்.',
    medicineWrong: 'உங்கள் திட்டத்தை {doctor} அவர்கள் மட்டுமே மாற்ற முடியும். மருத்துவருக்குத் தெரிவித்துவிட்டேன்.',
    courseEnded: 'இப்போது எடுக்க வேண்டிய மருந்து இல்லை. {doctor} அவர்களின் உங்கள் திட்டம் {date} அன்று முடிந்தது.',
    courseEndedContact: '{doctor} அவர்களின் உங்கள் திட்டம் {date} அன்று முடிந்தது. தயவுசெய்து {clinic}-ஐ {phone} எண்ணில் தொடர்பு கொள்ளவும்.',
    alreadyNoted: 'இது ஏற்கனவே பதிவாகிவிட்டது ✅',
    reminderClosed: 'இந்த நினைவூட்டல் முடிந்துவிட்டது.',
    askTaken: '{time} மருந்துகளை எடுத்துக்கொண்டீர்களா?',
    notYet: 'இன்னும் இல்லை',
    noted: 'பதிவு செய்தேன்.',
    helperNone: 'உங்களுக்கு உதவியாளர் யாரும் இல்லை.',
    helperLine: 'உங்கள் உதவியாளர் {partner}.',
    helperRemove: 'நீக்கு',
    helperRemoved: 'சரி. {partner} அவர்களுக்கு இனி உங்களைப் பற்றிய செய்திகள் வராது.',
    partnerRemoved: 'இனி உங்களுக்கு {patient} பற்றிய செய்திகள் வராது.',
    sharingNone: 'எந்த கிளினிக்கிடமும் உங்கள் வரலாறு இல்லை.',
    sharingOne: '{doctor} ({clinic}): {status}.',
    sharingYes: 'உங்கள் வரலாற்றைப் பார்க்கலாம்',
    sharingNo: 'உங்கள் வரலாற்றைப் பார்க்க முடியாது',
    sharingStop: 'பகிர்வை நிறுத்து',
    sharingStart: 'பகிர்',
    sharingMany: 'உங்கள் வரலாற்றை யார் பார்க்கலாம்:\n{list}\nஒன்றைத் தேர்ந்தெடுக்கவும்.',
    languageOffer: 'உங்கள் மொழியை மாற்ற விரும்புகிறீர்களா?',
    identityAsk: '{doctor} ({clinic}) இந்த ஃபோனில் ஒரு நோயாளியைச் சேர்த்துள்ளார்: {name}. இது யாருக்காக?',
    identityNew: 'புதியவர்',
    identityFull: 'இந்த ஃபோனில் ஏற்கனவே 3 பேர் உள்ளனர். இது யாருக்காக என்று சொல்லவும்.',
    recordsWhich: 'யாருடைய பதிவுகள்?',
    nothingPending: 'இப்போது எந்தப் பதிலும் தேவையில்லை. விருப்பங்களுக்கு MENU என அனுப்பவும்.',
    partnerThanks: 'நன்றி. {patient} அவர்கள் மருந்தை உறுதி செய்யாதபோது மட்டுமே உங்களுக்குச் செய்தி அனுப்புவேன்.',
    partnerDeclined: 'சரி. உங்களுக்கு {patient} பற்றிய செய்திகள் வராது.',
  },
  kn: {
    sentToDoctor: 'ನಾನು ಇದನ್ನು {doctor} ಅವರಿಗೆ ಕಳುಹಿಸಿದ್ದೇನೆ.',
    directedSent: 'ನಾನು ಇದನ್ನು {doctor} ಅವರಿಗೆ ಕಳುಹಿಸಿದ್ದೇನೆ. ಇದು ತುರ್ತು ಆಗಿದ್ದರೆ 108 ಗೆ ಕರೆ ಮಾಡಿ.',
    closedNow: '{clinic} ಈಗ ಮುಚ್ಚಿದೆ, {time} ಕ್ಕೆ ತೆರೆಯುತ್ತದೆ. ಇದು ತುರ್ತು ಆಗಿದ್ದರೆ ಈಗಲೇ 108 ಗೆ ಕರೆ ಮಾಡಿ.',
    closedNowDay: '{clinic} ಈಗ ಮುಚ್ಚಿದೆ, {day} ಅಂದು {time} ಕ್ಕೆ ತೆರೆಯುತ್ತದೆ. ಇದು ತುರ್ತು ಆಗಿದ್ದರೆ ಈಗಲೇ 108 ಗೆ ಕರೆ ಮಾಡಿ.',
    voiceReply: 'ನಾನು ಇನ್ನೂ ಧ್ವನಿ ಸಂದೇಶಗಳನ್ನು ಕೇಳಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಬಟನ್ ಒತ್ತಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.',
    mediaReply: 'ನಾನು ಇದನ್ನು ಇನ್ನೂ ಬಳಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಬಟನ್ ಒತ್ತಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.',
    forwarded: 'ಫಾರ್ವರ್ಡ್ ಮಾಡಿದ ಸಂದೇಶಗಳ ಮೇಲೆ ನಾನು ಕ್ರಮ ಕೈಗೊಳ್ಳಲು ಸಾಧ್ಯವಿಲ್ಲ. ನಿಮ್ಮ ಸ್ವಂತ ಸಂದೇಶ ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಬಟನ್ ಒತ್ತಿ.',
    unknownNotice: 'ಇದು Rem, ಕ್ಲಿನಿಕ್‌ಗಳು ಬಳಸುವ ನೆನಪಿನ ಸೇವೆ. ನಮ್ಮ ಬಳಿ ನಿಮ್ಮ ಸಂಖ್ಯೆ ಇಲ್ಲ. ನಿಮ್ಮ ವೈದ್ಯರು Rem ಬಳಸಿದರೆ, ಕ್ಲಿನಿಕ್‌ನ QR ಕೋಡ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಅಥವಾ ಕ್ಲಿನಿಕ್ ಅನ್ನು ಕೇಳಿ. ಇದು ತುರ್ತು ಆಗಿದ್ದರೆ 108 ಗೆ ಕರೆ ಮಾಡಿ.',
    joinInvalid: 'ಈ ಕೋಡ್ ಸರಿಯಿಲ್ಲ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಕ್ಲಿನಿಕ್‌ನಿಂದ ಹೊಸ ಕೋಡ್ ಕೇಳಿ.',
    joinOtherNumber: 'ಈ ಕೋಡ್ ಬೇರೆ ಫೋನ್ ಸಂಖ್ಯೆಗಾಗಿ ಮಾಡಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಕ್ಲಿನಿಕ್ ಅನ್ನು ಕೇಳಿ.',
    chooseLanguage: 'ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆರಿಸಿ',
    languageButton: 'ಭಾಷೆ',
    menuBody: 'ನಮಸ್ಕಾರ {name} ಅವರೇ. ನಿಮಗೆ ಏನು ಬೇಕು?',
    menuButton: 'ಮೆನು',
    menu: { today: 'ಇಂದಿನ ಔಷಧಿಗಳು', plan: 'ನನ್ನ ಯೋಜನೆ', messageDoctor: 'ವೈದ್ಯರಿಗೆ ಸಂದೇಶ', records: 'ನನ್ನ ದಾಖಲೆಗಳು', sharing: 'ಯಾರು ನೋಡಬಹುದು', helper: 'ನನ್ನ ಸಹಾಯಕ', language: 'ಭಾಷೆ', stop: 'ನೆನಪು ನಿಲ್ಲಿಸಿ', help: 'ಸಹಾಯ, ಗೌಪ್ಯತೆ' },
    stopAsk: 'Rem ನ ಎಲ್ಲಾ ನೆನಪುಗಳನ್ನು ನಿಲ್ಲಿಸಬೇಕೇ? ನಿಮ್ಮ ಔಷಧಿಗಳು ಬದಲಾಗುವುದಿಲ್ಲ.',
    stopYes: 'ಹೌದು, ನಿಲ್ಲಿಸಿ',
    stopKeep: 'ಮುಂದುವರಿಸಿ',
    stopped: 'ಇನ್ನು ನಿಮಗೆ Rem ನಿಂದ ಸಂದೇಶಗಳು ಬರುವುದಿಲ್ಲ. ನಿಮ್ಮ ಔಷಧಿಗಳು ಬದಲಾಗಿಲ್ಲ. ಮತ್ತೆ ಆರಂಭಿಸಲು START ಎಂದು ಕಳುಹಿಸಿ.',
    restarted: 'ಮತ್ತೆ ಸ್ವಾಗತ. ನಿಮ್ಮ ನೆನಪಿನ ಸಂದೇಶಗಳು ಮತ್ತೆ ಆರಂಭವಾಗಿವೆ: {list}.',
    restartedNothing: 'ಮತ್ತೆ ಸ್ವಾಗತ. ಈಗ ತೆಗೆದುಕೊಳ್ಳಬೇಕಾದ ಔಷಧಿ ಇಲ್ಲ.',
    wrongNumberAsk: 'ಇದು ತಪ್ಪು ಸಂಖ್ಯೆಯೇ?',
    wrongNumber: 'ತಪ್ಪು ಸಂಖ್ಯೆ',
    itsMe: 'ಇದು ನಾನೇ',
    wrongNumberDone: 'ಧನ್ಯವಾದ. ಈ ರೋಗಿಗಾಗಿ ಈ ಸಂಖ್ಯೆಗೆ ಇನ್ನು ಸಂದೇಶ ಕಳುಹಿಸುವುದಿಲ್ಲ. ಕ್ಲಿನಿಕ್‌ಗೆ ತಿಳಿಸಿದ್ದೇನೆ.',
    itsMeDone: 'ಸರಿ, ನಿಮ್ಮ ಆಯ್ಕೆಯನ್ನು ದಾಖಲಿಸಿದ್ದೇನೆ. ಮತ್ತೆ ಆರಂಭಿಸಲು START ಎಂದು ಕಳುಹಿಸಿ.',
    listenSent: 'ಅದೇ ಸಂದೇಶ ಧ್ವನಿ ಟಿಪ್ಪಣಿಯಾಗಿ.',
    listenUnavailable: 'ನಾನು ಈಗ ಆಡಿಯೋ ಪ್ಲೇ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಕ್ಲಿನಿಕ್‌ಗೆ ಇದನ್ನು ಓದಿ ಹೇಳಲು ಕೇಳಿ.',
    whose: 'ಯಾರಿಗಾಗಿ?',
    whichDoctor: 'ಯಾವ ವೈದ್ಯರು?',
    typeMessage: '{doctor} ಅವರಿಗೆ ನಿಮ್ಮ ಸಂದೇಶ ಟೈಪ್ ಮಾಡಿ.',
    messageNone: 'ನಿಮಗೆ ವೈದ್ಯರ ಯೋಜನೆ ಇರುವಾಗ ಮಾತ್ರ ನಾನು ಸಂದೇಶ ಕಳುಹಿಸಬಲ್ಲೆ. ದಯವಿಟ್ಟು ಕ್ಲಿನಿಕ್ ಅನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    todayHeader: 'ಇಂದು, {date}',
    todayNone: 'ಇಂದು ಯಾವ ಔಷಧಿಯೂ ಇಲ್ಲ.',
    todayAllDone: 'ಇಂದಿನ ಎಲ್ಲಾ ಔಷಧಿಗಳು ಮುಗಿದಿವೆ.',
    planNone: 'ನಿಮಗೆ ಸಕ್ರಿಯ ಯೋಜನೆ ಇಲ್ಲ.',
    helpText: 'Rem ನಿಮ್ಮ ವೈದ್ಯರ ಪರವಾಗಿ ಔಷಧಿ ನೆನಪುಗಳನ್ನು ಕಳುಹಿಸುತ್ತದೆ. ನನ್ನ ಸಂದೇಶಗಳಲ್ಲಿರುವ ಬಟನ್‌ಗಳನ್ನು ಒತ್ತಿ. ಹೆಚ್ಚಿನ ಆಯ್ಕೆಗೆ MENU, ನಿಲ್ಲಿಸಲು STOP ಎಂದು ಕಳುಹಿಸಿ. ಗೌಪ್ಯತೆ: {url}. ನಿಮ್ಮ ಡೇಟಾ ಬಗ್ಗೆ ಪ್ರಶ್ನೆಗಳು: {contact}. ಕ್ಲಿನಿಕ್: {clinic} {phone}. {hours}',
    helpDelete: 'ನಿಮ್ಮ ಡೇಟಾ ಅಳಿಸಲು ಕಳುಹಿಸಿ: delete my data',
    deleteAsk: '{name} ಅವರ ಎಲ್ಲಾ Rem ಡೇಟಾ ಅಳಿಸಬೇಕೇ? ನಿಮ್ಮ ಸಂದೇಶಗಳು, ನೆನಪುಗಳು ಮತ್ತು ಸಂಪರ್ಕ ವಿವರಗಳು ಅಳಿಸಲ್ಪಡುತ್ತವೆ. ನಿಮ್ಮ ವೈದ್ಯರು ತಮ್ಮ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ದಾಖಲೆ ಇಟ್ಟುಕೊಳ್ಳಬಹುದು.',
    deleteYes: 'ಅಳಿಸಿ',
    deleteNo: 'ರದ್ದು',
    deleteScheduled: 'ನಿಮ್ಮ ವಿನಂತಿ ದಾಖಲಾಗಿದೆ. ನಿಮ್ಮ ಡೇಟಾ 48 ಗಂಟೆಗಳಲ್ಲಿ ಅಳಿಸಲ್ಪಡುತ್ತದೆ. ನಿಲ್ಲಿಸಲು ಅದರೊಳಗೆ CANCEL ಎಂದು ಕಳುಹಿಸಿ.',
    deleteCancelled: 'ರದ್ದು ಮಾಡಲಾಗಿದೆ. ಏನೂ ಅಳಿಸಲ್ಪಡುವುದಿಲ್ಲ.',
    deleteNothing: 'ರದ್ದು ಮಾಡಲು ಯಾವ ಅಳಿಸುವ ವಿನಂತಿಯೂ ಇಲ್ಲ.',
    languageChanged: 'ಸರಿ. ಇನ್ನು ನಿಮಗೆ {language} ಭಾಷೆಯಲ್ಲಿ ಸಂದೇಶ ಕಳುಹಿಸುತ್ತೇನೆ.',
    nameAsk: 'ನಿಮ್ಮ ಸರಿಯಾದ ಹೆಸರನ್ನು ಟೈಪ್ ಮಾಡಿ.',
    nameDone: 'ಧನ್ಯವಾದ. ನಿಮ್ಮ ಹೆಸರನ್ನು ಬದಲಾಯಿಸಿದ್ದೇನೆ.',
    medicineWrong: 'ನಿಮ್ಮ ಯೋಜನೆಯನ್ನು {doctor} ಅವರು ಮಾತ್ರ ಬದಲಾಯಿಸಬಹುದು. ವೈದ್ಯರಿಗೆ ತಿಳಿಸಿದ್ದೇನೆ.',
    courseEnded: 'ಈಗ ತೆಗೆದುಕೊಳ್ಳಬೇಕಾದ ಔಷಧಿ ಇಲ್ಲ. {doctor} ಅವರ ನಿಮ್ಮ ಯೋಜನೆ {date} ರಂದು ಮುಗಿದಿದೆ.',
    courseEndedContact: '{doctor} ಅವರ ನಿಮ್ಮ ಯೋಜನೆ {date} ರಂದು ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು {clinic} ಅನ್ನು {phone} ನಲ್ಲಿ ಸಂಪರ್ಕಿಸಿ.',
    alreadyNoted: 'ಇದು ಈಗಾಗಲೇ ದಾಖಲಾಗಿದೆ ✅',
    reminderClosed: 'ಈ ನೆನಪು ಮುಗಿದಿದೆ.',
    askTaken: 'ನೀವು {time} ರ ಔಷಧಿಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ?',
    notYet: 'ಇನ್ನೂ ಇಲ್ಲ',
    noted: 'ದಾಖಲಿಸಿದ್ದೇನೆ.',
    helperNone: 'ನಿಮಗೆ ಯಾವ ಸಹಾಯಕರೂ ಇಲ್ಲ.',
    helperLine: 'ನಿಮ್ಮ ಸಹಾಯಕ {partner}.',
    helperRemove: 'ತೆಗೆಯಿರಿ',
    helperRemoved: 'ಸರಿ. {partner} ಅವರಿಗೆ ಇನ್ನು ನಿಮ್ಮ ಬಗ್ಗೆ ಸಂದೇಶಗಳು ಬರುವುದಿಲ್ಲ.',
    partnerRemoved: 'ಇನ್ನು ನಿಮಗೆ {patient} ಬಗ್ಗೆ ಸಂದೇಶಗಳು ಬರುವುದಿಲ್ಲ.',
    sharingNone: 'ಯಾವ ಕ್ಲಿನಿಕ್ ಬಳಿಯೂ ನಿಮ್ಮ ಇತಿಹಾಸ ಇಲ್ಲ.',
    sharingOne: '{doctor} ({clinic}): {status}.',
    sharingYes: 'ನಿಮ್ಮ ಇತಿಹಾಸ ನೋಡಬಹುದು',
    sharingNo: 'ನಿಮ್ಮ ಇತಿಹಾಸ ನೋಡಲಾಗದು',
    sharingStop: 'ಹಂಚಿಕೆ ನಿಲ್ಲಿಸಿ',
    sharingStart: 'ಹಂಚಿಕೊಳ್ಳಿ',
    sharingMany: 'ನಿಮ್ಮ ಇತಿಹಾಸ ಯಾರು ನೋಡಬಹುದು:\n{list}\nಒಂದನ್ನು ಆರಿಸಿ.',
    languageOffer: 'ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಬದಲಾಯಿಸಲು ಬಯಸುವಿರಾ?',
    identityAsk: '{doctor} ({clinic}) ಈ ಫೋನ್‌ನಲ್ಲಿ ಒಬ್ಬ ರೋಗಿಯನ್ನು ಸೇರಿಸಿದ್ದಾರೆ: {name}. ಇದು ಯಾರಿಗಾಗಿ?',
    identityNew: 'ಹೊಸಬರು',
    identityFull: 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಈಗಾಗಲೇ 3 ಜನರಿದ್ದಾರೆ. ಇದು ಯಾರಿಗಾಗಿ ಎಂದು ಹೇಳಿ.',
    recordsWhich: 'ಯಾರ ದಾಖಲೆಗಳು?',
    nothingPending: 'ಈಗ ಯಾವ ಉತ್ತರವೂ ಬೇಕಿಲ್ಲ. ಆಯ್ಕೆಗಳಿಗೆ MENU ಎಂದು ಕಳುಹಿಸಿ.',
    partnerThanks: 'ಧನ್ಯವಾದ. {patient} ಅವರು ಔಷಧಿ ದೃಢೀಕರಿಸದಿದ್ದಾಗ ಮಾತ್ರ ನಿಮಗೆ ಸಂದೇಶ ಕಳುಹಿಸುತ್ತೇನೆ.',
    partnerDeclined: 'ಸರಿ. ನಿಮಗೆ {patient} ಬಗ್ಗೆ ಸಂದೇಶಗಳು ಬರುವುದಿಲ್ಲ.',
  },
};
