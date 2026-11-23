# Build prompt: Rem — voice-first prescription reminders (as given by the owner)

Rem ("remember") is a voice-first web app for doctors in India. The doctor speaks the prescription once; the app turns it into a clear plan and WhatsApp reminders for the patient, in the patient's own language. Build in phases; finish and test each before the next. No AI co-author lines in commits.

## 1. Product rules (never break)
1. The app only records what the doctor says. It never adds, changes or suggests medical advice, doses or medicines.
2. Nothing reaches the patient until the doctor confirms the read-back.
3. Never fill in an unclear value with a guess. Ask, or mark it for the doctor.
4. The patient decides who can see their history.
5. Every message to the patient or partner is in the language set for them.

## 2. Users
- Doctors at small clinics/OPDs in India; speak English, Hindi, Telugu, Tamil, Kannada, often mixed ("Metformin 500, subah khaane ke baad"), Indian accents, noisy rooms, 2–5 min per patient.
- Patients, often elderly, long-term conditions; many read only their own language, some cannot read.
- Accountability partners: family member/friend/guardian, only for serious conditions.

## 3. Phase 1 — Working prototype (no backend, no real WhatsApp)
Tech: React + Vite + TS, Tailwind. Web Speech API (continuous, interimResults, lang from doctor profile en-IN/hi-IN/te-IN/ta-IN/kn-IN, default en-IN). speechSynthesis for replies; if no voice, show text + "Voice not available on this device". Parsing via LLM (configurable provider, key in .env) returning JSON per section 5, plus rule-based fallback parser (regex for name, dose, frequency, times, food relation, duration + word map). localStorage. Chrome desktop + Android.

Layout: Left doctor panel (name + language profile; large round mic grey idle/red pulsing; live transcript with interim grey, final black, English meaning under non-English words; prescription cards; Confirm and Cancel). Right simulated WhatsApp phone with Patient and Partner tabs, green bubbles, timestamps, tappable reply buttons. Top bar: demo clock, Next dose button, Demo mode toggle (repeat every 15 s instead of 15 min), Simulate menu.

Cards: name, dose, time chips ("8:00 AM after breakfast"), duration, status colour. Green all clear; Yellow low-confidence field underlined with "Repeat" mic icon; Red unknown medicine or missing required field. Confirm disabled while any card yellow/red.

Default times: morning/after breakfast 8:00 AM · before breakfast 7:30 AM · afternoon/after lunch 1:30 PM · evening 6:00 PM · night/after dinner 8:30 PM · bedtime 10:00 PM. Doctor can change by voice ("make it 9 PM").

Voice flow:
1. "New patient Ramesh Kumar, 9876543210, reminders in Telugu." → card + says "New patient Ramesh Kumar. Reminders in Telugu. Go ahead with the prescription." If phone/language missing ask only that ("What is Ramesh's phone number?").
2. Dictation: "Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5, once at night, 30 days. Walk 30 minutes every evening." Cards appear while speaking. Routines get own cards. "Come back in 2 weeks with a sugar report" → follow-up card with reminder 1 day before.
3. "done" (also "bas", "ho gaya", "that's it") → fixed-template read-back: "I heard 2 medicines and 1 routine. Metformin 500 milligram, after breakfast and after dinner, 3 months. Amlodipine 5 milligram, at night, 30 days. Walk 30 minutes every evening. Say confirm, or tell me what to change."
4. Corrections: "change Amlodipine to 10", "remove Amlodipine", "add Pantoprazole 40 before breakfast for 14 days", "make Metformin night dose 9 PM", "repeat", "cancel". Update only the affected card, flash it, say what changed ("Amlodipine changed to 10 milligram."). "confirm" (also "theek hai", "okay send") or tap Confirm.
5. "Companion mode on, partner Lakshmi, 9123456780." → "Companion mode on. Lakshmi will be asked to confirm each dose." Partner language defaults to patient's; "Lakshmi in Hindi" changes it.
6. Plan sent: Patient tab gets greeting from doctor, full plan as numbered list in Telugu, voice-note bubble with play button reading the plan in Telugu. Partner tab gets a short role message.
7. Next dose → "8:30 PM: Metformin 500 mg, 1 tablet after dinner" (in Telugu) with Taken / Remind later. Patient can type or voice-reply: "taken", "done", "ho gaya", "le liya", "అయిపోయింది", "వేసుకున్నాను", "எடுத்துக்கொண்டேன்", "ತೆಗೆದುಕೊಂಡೆ", 👍. No reply: repeat every 15 min (15 s demo). Remind later: repeat once after 15 min. After 2 h unconfirmed → missed, shown on doctor panel.
8. Companion on and no confirmation in 15 min → Partner tab "Has Ramesh taken Metformin 500 mg (8:30 PM)? Yes / No." Yes → taken (confirmedBy partner), stop reminders to both. No → keep 15-min reminders to both. Either confirming stops reminders.
9. History tab: past visits per patient (date, items, adherence taken/scheduled), only if patient's sharing allows this doctor.

## 4. When things go wrong
| Situation | App does |
|---|---|
| Noise/low confidence (<0.7, or LLM uncertain) | Mark field yellow, say "I didn't catch the dose for Amlodipine. Please repeat." Listen only for that field. If Chrome confidence 0, use LLM uncertain flags. |
| Very loud or no speech 8 s | "Too noisy, move closer to the mic or type below." Keep captured. |
| Sound-alike medicines | Fuzzy match (edit distance + phonetic). Top two close → "Did you mean Metformin or Metoprolol?" with buttons. Risky pairs always ask: Metformin/Metoprolol, Cetirizine/Levocetirizine, Losartan/Telmisartan, Omeprazole/Rabeprazole, Prednisolone/Pantoprazole. |
| Unknown medicine | Red card "Not in list, please spell or type it." Typed name saved to personal dictionary. |
| Missing dose/time/duration | Ask only missing field: "For how many days should Ramesh take Amlodipine?" |
| Contradiction ("twice a day" with one time) | "Twice a day: morning and night?" |
| Mixed languages | Word map; transcript as spoken with English meaning underneath. |
| Accents | First use: pick language and accent profile. Teach a word once (say it + type spelling) → personal dictionary. Read-back stays mandatory. |
| Numbers misheard | Doses read back as digits and words: "500, five hundred milligram". |
| Mic blocked/unsupported | Text box running the same flow. |
| Unclear patient reply | "Please tap Taken or Remind later" in patient's language. |
| Patient medical question | Never advise. "Please ask Dr. Sharma. I have told the doctor." + flag on doctor panel. Emergency words ("chest pain", "can't breathe", "unconscious") also "If this is an emergency, call 108 now." |
| Partner never answers | Keep 15-min reminders both until 2 h, then missed + flag. |

## 5. Data model
Doctor { id, name, clinic, languageProfile, personalDictionary: {heard, correct}[] }
Patient { id, name, phone, language, companion?: { name, phone, language }, sharing: { allowedDoctorIds } }
Visit { id, patientId, doctorId, date, transcript, items: Item[], confirmedAt }
Item { id, type: medicine|routine|followup, name, dose?, unit?, quantity?, times[], food: before|after|any, durationDays?, notes?, confidence, flags[] }
DoseEvent { id, itemId, scheduledTime, status: pending|taken|missed, confirmedBy?: patient|partner, remindersSent }
Message { id, to: patient|partner, language, text, audio?, buttons?, sentAt }
LLM output: { items, uncertain: {itemIndex, field, reason}[], commands }. Zod-validate; on failure use rules.

## 6. Word map (starter)
subah=morning · dopahar=afternoon · shaam=evening · raat=night · sone se pehle=bedtime · khaane ke baad=after food · khaane se pehle=before food · khaali pet=empty stomach · roz/rozana=daily · din mein do baar=twice a day · ek/do/teen=1/2/3 · goli=tablet · hafta=week · mahina=month · paidal chalna=walk · cheeni nahi=no sugar. Plus Telugu, Tamil, Kannada equivalents.

## 7. Simulate menu
Noisy room, Sound-alike medicine, Unknown medicine, Missing duration, Contradiction, Hinglish dictation, Patient asks a question, Patient never replies, Partner says No.

## 8. Medicine list (50) + brands
Metformin, Glimepiride, Gliclazide, Sitagliptin, Vildagliptin, Insulin glargine, Amlodipine, Telmisartan, Losartan, Olmesartan, Atenolol, Metoprolol, Ramipril, Hydrochlorothiazide, Chlorthalidone, Furosemide, Spironolactone, Atorvastatin, Rosuvastatin, Aspirin, Clopidogrel, Warfarin, Levothyroxine, Pantoprazole, Omeprazole, Rabeprazole, Domperidone, Ondansetron, Paracetamol, Ibuprofen, Diclofenac, Aceclofenac, Cetirizine, Levocetirizine, Montelukast, Salbutamol, Budesonide, Amoxicillin, Amoxicillin-Clavulanate, Azithromycin, Ciprofloxacin, Doxycycline, Metronidazole, Cefixime, Prednisolone, Vitamin D3, Calcium carbonate, Folic acid, Ferrous sulphate, Methylcobalamin. Brands map to generics (Thyronorm→Levothyroxine, Dolo→Paracetamol, Pan 40→Pantoprazole), generic shown on card.

## 9. Phase 1 done when
Ramesh Steps 1–8 work end to end by voice in Chrome; every section 4 row triggerable from Simulate; works with no API key; every patient/partner message in chosen language; refresh keeps data.

## 10. Phase 2 — Real app
- Backend: Node + Express + TypeScript, SQLite with Prisma (Postgres-ready), same data model.
- Auth: doctor login with phone OTP; patients need no account.
- WhatsApp Business Cloud API: pre-approved templates for reminders (outside 24 h window), interactive reply buttons Taken/Remind later/Yes/No, webhook for replies.
- Scheduler: job queue (BullMQ+Redis, or node-cron single server) for reminders, 15-min repeats, partner checks, missed marking.
- Speech: keep browser speech, option for server STT supporting Indian languages/code-mixing. TTS voice notes in patient language, sent as WhatsApp audio.
- Privacy: consent message on first contact; patient can reply "share with Dr. X" / "stop sharing"; doctors see history only with consent. Phone numbers and transcripts encrypted.
- Doctor dashboard: patients list, today's missed doses, flagged patient messages, adherence per patient.
- Patient record: "send my records" → full history PDF on WhatsApp.
Phase 2 done when a real phone receives plan + reminders on WhatsApp, a button reply updates dose status, and the dashboard shows it.

## 11. Later (do not build unless asked)
Refill reminders; photo uploads; IVR; clinic accounts.
