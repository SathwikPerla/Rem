# WhatsApp templates (generated: `npm run templates`)

Submit each template below in **WhatsApp Manager → Message templates**, once per language. Names are `rem_<name>`.
Category: **Utility** (OTP: **Authentication**). Variable `{{1}}` is the message text built by Rem in the patient's language, so the wording is always the approved Rem template text, never free AI text.

Meta does not allow a variable at the very start or end of the body, so every body is `Rem · {{1}} · Rem`. If Meta asks for changes, edit them there and keep the **names, languages and button texts** identical, because Rem sends by name.

| Template | When it is used | Buttons (quick replies) |
|---|---|---|
| `rem_consent` | first contact, outside the 24-hour window | agree / no |
| `rem_plan` | plan sent when the 24-hour window is closed (long plans are split into several messages) | none |
| `rem_dose_reminder` | every dose reminder and 15-minute repeat | Taken / Remind later |
| `rem_partner_check` | "Has Ramesh taken …?" | Yes / No |
| `rem_partner_intro` | tells the partner their role | none |
| `rem_followup` | follow-up reminder 1 day before | none |
| `rem_notice` | short replies if the window has closed | none |
| `rem_otp` | doctor login code (**Authentication** template, "copy code" button, language en) | copy code |

Sample body for review: `Rem · <example text> · Rem`.

## Button texts per language (max 20 characters, checked by the tests)

| Language | code | Taken | Remind later | Yes | No | consent: agree | consent: no |
|---|---|---|---|---|---|---|---|
| English | `en` | Taken | Remind later | Yes | No | I agree | No |
| Hindi | `hi` | ले लिया | बाद में याद दिलाएँ | हाँ | नहीं | मैं सहमत हूँ | नहीं |
| Telugu | `te` | వేసుకున్నాను | తర్వాత గుర్తు చేయండి | అవును | లేదు | అంగీకరిస్తున్నాను | వద్దు |
| Tamil | `ta` | எடுத்துக்கொண்டேன் | பிறகு நினைவூட்டவும் | ஆம் | இல்லை | ஒப்புக்கொள்கிறேன் | வேண்டாம் |
| Kannada | `kn` | ತೆಗೆದುಕೊಂಡೆ | ನಂತರ ನೆನಪಿಸಿ | ಹೌದು | ಇಲ್ಲ | ಒಪ್ಪುತ್ತೇನೆ | ಬೇಡ |

## Example sample texts to paste into the "sample" field

**English (`en`)**
- dose_reminder: `Rem · 8:30 PM: Metformin 500 mg, 1 tablet after dinner · Rem`
- partner_check: `Rem · Has Ramesh taken Metformin 500 (8:30)? · Rem`
- consent: `Rem · Dr. Sharma (Sharma Clinic) uses Rem to send your medicine plan and reminders on WhatsApp. Tap "I agree" to receive them. This also lets Dr. Sharma see your medicine history. Reply STOP at any time to stop. · Rem`

**Hindi (`hi`)**
- dose_reminder: `Rem · ले लिया · Rem`
- partner_check: `Rem · क्या Ramesh जी ने Metformin 500 (8:30) ले ली है? · Rem`
- consent: `Rem · Dr. Sharma (Sharma Clinic) आपकी दवा की योजना और याद दिलाने वाले संदेश WhatsApp पर भेजने के लिए Rem का उपयोग करते हैं। इन्हें पाने के लिए "मैं सहमत हूँ" दबाएं। इससे Dr. Sharma आपकी दवाइयों का इतिहास भी देख सकेंगे। कभी भी रोकने के लिए STOP लिखें। · Rem`

**Telugu (`te`)**
- dose_reminder: `Rem · వేసుకున్నాను · Rem`
- partner_check: `Rem · Ramesh గారు Metformin 500 (8:30) వేసుకున్నారా? · Rem`
- consent: `Rem · Dr. Sharma (Sharma Clinic) మీ మందుల ప్రణాళిక మరియు గుర్తింపు సందేశాలను WhatsApp లో పంపడానికి Rem ను ఉపయోగిస్తారు. వాటిని పొందడానికి "నేను అంగీకరిస్తున్నాను" నొక్కండి. దీనివల్ల Dr. Sharma మీ మందుల చరిత్రను కూడా చూడగలరు. ఎప్పుడైనా ఆపడానికి STOP అని పంపండి. · Rem`

**Tamil (`ta`)**
- dose_reminder: `Rem · எடுத்துக்கொண்டேன் · Rem`
- partner_check: `Rem · Ramesh Metformin 500 (8:30) எடுத்துக்கொண்டாரா? · Rem`
- consent: `Rem · Dr. Sharma (Sharma Clinic) உங்கள் மருந்துத் திட்டத்தையும் நினைவூட்டல்களையும் WhatsApp-ல் அனுப்ப Rem-ஐப் பயன்படுத்துகிறார். அவற்றைப் பெற "நான் ஒப்புக்கொள்கிறேன்" அழுத்தவும். இதன் மூலம் Dr. Sharma உங்கள் மருந்து வரலாற்றையும் பார்க்கலாம். எப்போது வேண்டுமானாலும் நிறுத்த STOP என அனுப்பவும். · Rem`

**Kannada (`kn`)**
- dose_reminder: `Rem · ತೆಗೆದುಕೊಂಡೆ · Rem`
- partner_check: `Rem · Ramesh ಅವರು Metformin 500 (8:30) ತೆಗೆದುಕೊಂಡರೇ? · Rem`
- consent: `Rem · Dr. Sharma (Sharma Clinic) ನಿಮ್ಮ ಔಷಧಿ ಯೋಜನೆ ಮತ್ತು ನೆನಪಿನ ಸಂದೇಶಗಳನ್ನು WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಲು Rem ಅನ್ನು ಬಳಸುತ್ತಾರೆ. ಅವುಗಳನ್ನು ಪಡೆಯಲು "ನಾನು ಒಪ್ಪುತ್ತೇನೆ" ಒತ್ತಿ. ಇದರಿಂದ Dr. Sharma ನಿಮ್ಮ ಔಷಧಿ ಇತಿಹಾಸವನ್ನೂ ನೋಡಬಹುದು. ಯಾವಾಗ ಬೇಕಾದರೂ ನಿಲ್ಲಿಸಲು STOP ಎಂದು ಕಳುಹಿಸಿ. · Rem`

