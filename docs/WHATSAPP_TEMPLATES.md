# WhatsApp templates (generated: `npm run templates`, do not edit by hand)

The text below is generated from `packages/core/src/templates.ts`, which is also what the server sends. Edit that file, run `npm run templates`, and submit the result.
Pilot languages in this sheet: **en, hi** (setting `PILOT_LANGUAGES`). A language that is not listed here is never sent outside the 24-hour window.

**How to submit** (WhatsApp Manager > Message templates, once per template and language). The name is `rem_<name>`. Category as shown.
Fill each variable with its sample. Buttons are **quick replies**, in the order shown (the authentication template uses a copy-code button).
**Before submitting, set `PRIVACY_URL` to the real privacy page and run `npm run templates` again: the link in the consent text below is a placeholder.** Wording changes (including the privacy link) mean a new Meta review. Native-speaker and lawyer review is done on the source file, not in Meta.

**Rules every template here passes** (checked by the tests, and by this command, which fails instead of clipping anything):
fixed text with small variables; no variable at the start or end of a body (authentication templates are fixed by Meta); no two variables next to each other;
no line breaks in variables (medicines are joined with " · "); body at most 1024 characters; at most 3 buttons; a button title at most 20 characters and never an emoji.

| Template | When it is used |
|---|---|
| `consent_request` | First message to a patient, and the one nudge at 24 hours. The consent text is frozen (PRODUCT_PLAN 5.6). No medicines in it: safe if the number is wrong |
| `plan_ready` | A confirmed plan, when the 24-hour window is closed. "View plan" opens the window and the full plan follows |
| `dose_reminder` | A dose reminder and its repeat |
| `routine_reminder` | One reminder for a routine (a walk, a diet) with a Done button. An addition to the plan's seven templates: needs the owner's sign-off |
| `partner_invite` | Asks an accountability partner to agree. Sent only after the patient approves the partner |
| `partner_check` | "Has Ramesh taken ...?" to an agreed partner |
| `followup_reminder` | The day before a follow-up visit, 09:00 |
| `plan_update` | The doctor changed or stopped something. The exact change follows inside the window |
| `doctor_alert` | English, to the doctor: an urgent patient message is waiting. No patient data |
| `otp` | English, authentication: the doctor's login code |

## `rem_consent_request` (utility)

**English (`en`)**
```
Dr {{1}} ({{2}}) wants to send medicine reminders for {{3}} to this number using Rem. If you agree, Dr {{4}} will see whether the medicines were taken and what you reply here. Anyone using this phone will see these messages. Send STOP any time. Privacy: https://example.invalid/privacy
```
- Samples: {{1}} = Sharma · {{2}} = Sharma Clinic · {{3}} = Ramesh · {{4}} = Sharma
- Buttons: [I agree] [No] [Listen]

**Hindi (`hi`)**
```
डॉ. {{1}} ({{2}}) Rem के ज़रिए इस नंबर पर {{3}} के लिए दवा के रिमाइंडर भेजना चाहते हैं। अगर आप सहमत हैं, तो डॉ. {{4}} देख सकेंगे कि दवाइयाँ ली गईं या नहीं और आप यहाँ क्या जवाब देते हैं। इस फ़ोन का उपयोग करने वाला कोई भी ये संदेश देख सकेगा। कभी भी रोकने के लिए STOP भेजें। गोपनीयता: https://example.invalid/privacy
```
- Samples: {{1}} = Sharma · {{2}} = Sharma Clinic · {{3}} = Ramesh · {{4}} = Sharma
- Buttons: [मैं सहमत हूँ] [नहीं] [सुनें]

## `rem_plan_ready` (utility)

**English (`en`)**
```
After your visit, Dr {{1}} ({{2}}) has a medicine plan ready for {{3}}. Tap View plan to read it here on WhatsApp.
```
- Samples: {{1}} = Sharma · {{2}} = Sharma Clinic · {{3}} = Ramesh
- Buttons: [View plan]

**Hindi (`hi`)**
```
आपकी जाँच के बाद डॉ. {{1}} ({{2}}) ने {{3}} के लिए दवा की योजना तैयार की है। इसे यहाँ WhatsApp पर पढ़ने के लिए योजना देखें दबाएँ।
```
- Samples: {{1}} = Sharma · {{2}} = Sharma Clinic · {{3}} = Ramesh
- Buttons: [योजना देखें]

## `rem_dose_reminder` (utility)

**English (`en`)**
```
Medicine time, {{1}} ({{2}}). Please take: {{3}}. After taking, tap Taken.
```
- Samples: {{1}} = Ramesh · {{2}} = 8:30 PM · {{3}} = Metformin 500 mg, 1 tablet · Amlodipine 5 mg, 1 tablet
- Buttons: [Taken] [Remind later]

**Hindi (`hi`)**
```
दवा का समय, {{1}} जी ({{2}})। कृपया लें: {{3}}। लेने के बाद "ले लिया" दबाएँ।
```
- Samples: {{1}} = Ramesh · {{2}} = रात 8:30 · {{3}} = Metformin 500 mg, 1 tablet · Amlodipine 5 mg, 1 tablet
- Buttons: [ले लिया] [बाद में याद दिलाएँ]

## `rem_routine_reminder` (utility)

**English (`en`)**
```
Rem reminder, {{1}} ({{2}}): {{3}}. After you have done it, tap Done.
```
- Samples: {{1}} = Ramesh · {{2}} = 8:30 PM · {{3}} = Walk 30 minutes
- Buttons: [Done]

**Hindi (`hi`)**
```
Rem की याद दिलाना, {{1}} जी ({{2}}): {{3}}। कर लेने के बाद "हो गया" दबाएँ।
```
- Samples: {{1}} = Ramesh · {{2}} = रात 8:30 · {{3}} = Walk 30 minutes
- Buttons: [हो गया]

## `rem_partner_invite` (utility)

**English (`en`)**
```
Hello, this is Rem. {{1}}, a patient of Dr {{2}}, has asked Rem to message you if they do not confirm a dose. You will only see the medicine name and time. Tap I agree to help, or No.
```
- Samples: {{1}} = Ramesh · {{2}} = Sharma
- Buttons: [I agree] [No]

**Hindi (`hi`)**
```
नमस्ते, यह Rem है। {{1}} जी, जो डॉ. {{2}} के मरीज़ हैं, ने कहा है कि अगर वे दवा की पुष्टि न करें तो Rem आपको संदेश भेजे। आपको केवल दवा का नाम और समय दिखेगा। मदद के लिए "मैं सहमत हूँ" दबाएँ, या "नहीं"।
```
- Samples: {{1}} = Ramesh · {{2}} = Sharma
- Buttons: [मैं सहमत हूँ] [नहीं]

## `rem_partner_check` (utility)

**English (`en`)**
```
Rem check: has {{1}} taken the {{2}} medicines ({{3}})? Please tap an answer.
```
- Samples: {{1}} = Ramesh · {{2}} = 8:30 PM · {{3}} = Metformin 500 mg, 1 tablet · Amlodipine 5 mg, 1 tablet
- Buttons: [Yes, taken] [Not yet]

**Hindi (`hi`)**
```
Rem की जाँच: क्या {{1}} जी ने {{2}} की दवाइयाँ ({{3}}) ले ली हैं? कृपया एक जवाब दबाएँ।
```
- Samples: {{1}} = Ramesh · {{2}} = रात 8:30 · {{3}} = Metformin 500 mg, 1 tablet · Amlodipine 5 mg, 1 tablet
- Buttons: [हाँ, ले ली] [अभी नहीं]

## `rem_followup_reminder` (utility)

**English (`en`)**
```
Reminder from Rem: your visit to Dr {{1}} ({{2}}) is tomorrow.
```
- Samples: {{1}} = Sharma · {{2}} = Sharma Clinic
- Buttons: none

**Hindi (`hi`)**
```
Rem की ओर से याद दिलाना: कल आपकी डॉ. {{1}} ({{2}}) के पास जाँच है।
```
- Samples: {{1}} = Sharma · {{2}} = Sharma Clinic
- Buttons: none

## `rem_plan_update` (utility)

**English (`en`)**
```
Dr {{1}} ({{2}}) has made a change to your medicine reminders. Please read it before changing how you take any medicine.
```
- Samples: {{1}} = Sharma · {{2}} = Sharma Clinic
- Buttons: [View]

**Hindi (`hi`)**
```
डॉ. {{1}} ({{2}}) ने आपके दवा रिमाइंडर में बदलाव किया है। कोई भी दवा लेने का तरीका बदलने से पहले इसे पढ़ लें।
```
- Samples: {{1}} = Sharma · {{2}} = Sharma Clinic
- Buttons: [देखें]

## `rem_doctor_alert` (utility)

**English (`en`)**
```
Rem: an urgent patient message is waiting at {{1}}. Open Rem.
```
- Samples: {{1}} = Sharma Clinic
- Buttons: none

## `rem_otp` (authentication)

**English (`en`)**
```
{{1}} is your Rem verification code. For your security, do not share this code.
```
- Samples: {{1}} = 482915
- Buttons: [Copy code]
