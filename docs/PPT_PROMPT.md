# Prompt for Runable: Rem submission deck for the Wispr Flow hackathon

## Before you paste (for you, not for Runable)

1. **Wispr Flow status.** Rem has a Wispr Flow speech adapter (`server/stt/wispr.ts`), but it has only been tested against a stand-in server. Your app currently runs on **Sarvam** (`STT_PROVIDER=sarvam`). For a Wispr Flow hackathon, get a Wispr API key, set `STT_PROVIDER=wispr` and `WISPR_API_KEY=...`, and record the demo on Wispr. Then keep the prompt as it is.
   If you submit without that, change the line marked **EDIT ME** on slide 6 to say the demo runs on a different engine. Judges may check the demo against what the deck says.
2. Fill in the `[...]` items in "Submission details" below.
3. If the hackathon published judging criteria or a required format (page limit, sections), paste them at the end of the prompt under "Hackathon requirements".

Copy everything below the line into Runable.

---

Make a 12-slide presentation (16:9), exported as a PDF, for the **Wispr Flow hackathon**. The project is **Rem**, a voice-first prescription app for doctors in India. The readers are hackathon judges. They should quickly see the problem, why voice is the right answer, how the project uses Wispr Flow, that it is safe, and that it really works.

## Rules for you (the deck maker)

- Use only the facts in this brief. Do not invent statistics, users, results, partners, awards or quotes.
- If a slide needs a market statistic, put a clearly marked placeholder such as "[add sourced figure]".
- The PDF is read without a presenter, so each slide must make sense on its own: a clear headline that states the point, then at most 5 short bullets (at most 14 words each). No speaker notes.
- Never say Rem gives medical advice, diagnoses or suggests medicines. It never does.
- Do not use the logos of Wispr, WhatsApp, Meta, Google or Sarvam. Naming them in text is fine.
- Where a slide says "screenshot", leave a clean phone or laptop frame labelled "Screenshot: <name>" so I can drop in the real image.

## Design

- Clean, calm, clinical. Lots of white space.
- Main colour: deep green (#2F7A5A); dark text on white; one soft accent (pale mint).
- Modern sans-serif font (Inter or similar). Big headlines.
- Simple icons and flow diagrams. No stock photos.
- Small footer on every slide: "Rem · Wispr Flow hackathon" and the slide number.

## Submission details

- Team name: [team name]
- Team members: [names and roles]
- Demo video: [link]
- Code repository: [link]
- Live demo (if any): [link]

## Slide by slide

**Slide 1 — Title**
- Rem
- "The doctor speaks once. The patient remembers every day."
- Voice-first prescriptions for doctors in India, built for the Wispr Flow hackathon.
- Team name and members.

**Slide 2 — The problem**
- Indian OPD doctors see many patients, a few minutes each.
- Prescriptions are handwritten and rushed; typing into software is slower than paper.
- Patients forget doses or stop early, especially for long-term conditions.
- Instructions are in English; many patients read Hindi, Telugu, Tamil or Kannada.
- After the patient leaves, the doctor knows nothing.
- Placeholder: "[add sourced figure on medicine non-adherence in India]".

**Slide 3 — Why voice**
- Doctors already say the prescription out loud to the patient.
- Voice adds no typing and keeps eyes on the patient.
- Indian doctors mix languages ("Paracetamol 650, 1-0-1, khane ke baad, 5 din").
- Indian dosing is spoken in shorthand: 1-0-1, OD, BD, TDS, SOS, "x 5 days".
- So the speech layer has to be fast, accurate on drug names, and safe.

**Slide 4 — What Rem does**
- The doctor talks normally during the consultation; Rem listens silently.
- When the mic stops, Rem fills the prescription: issue, medicines, timing, foods, follow-up.
- Every line is a proposal the doctor accepts, edits or ignores.
- The doctor checks a read-back and confirms. Nothing is sent before that.
- The patient then gets the plan and reminders on WhatsApp, in their own language.

**Slide 5 — How it works (flow diagram, 6 steps)**
1. Speak: the doctor's mic records short clips during the consult.
2. Transcribe: each clip goes from Rem's server to Wispr Flow (the API key never reaches the browser).
3. Understand: Rem's parser turns the words into medicine cards (name, dose, when, food, days). Unclear values are marked and asked, never guessed.
4. Organise: the conversation and an optional photo of the handwritten prescription become one set of proposed lines.
5. Confirm: the doctor reviews the read-back and taps Confirm.
6. Remind: the patient agrees on WhatsApp, then gets the plan and timed reminders with a "Taken" button. Missed doses and questions come back to the doctor.

**Slide 6 — How we use Wispr Flow**
- Server-side Wispr Flow adapter: 16 kHz WAV clips sent over the REST API with a bearer key kept on the server.
- Dictionary context: the doctor's own words (drug and brand names) are sent with every clip to improve drug-name accuracy.
- Automatic language detection: no language is forced, so the doctor can speak English, Hindi or a mix.
- Silent listening mode: Rem never talks over the consultation; overheard speech never triggers a command.
- Pluggable speech layer: Wispr Flow, Sarvam or Chrome speech behind one interface.
- **EDIT ME:** "Demo recorded with Wispr Flow." (Change this if the demo used another engine.)

**Slide 7 — The doctor app (screenshot)**
- Screenshot: New prescription screen.
- Prescribed by, patient, date; sections for issue, medicines and when to take them, reminders, foods to eat or avoid.
- "Fill from conversation" fills the form from what was said.
- "Add prescription photo" reads a handwritten prescription alongside the conversation (photo never saved).
- Dashed lines are proposals; only accepted lines are saved or sent.

**Slide 8 — The patient side: WhatsApp (screenshot)**
- Screenshot: WhatsApp chat in Telugu or Hindi.
- Consent first: "I agree / No / Listen".
- Plan and grouped reminders in the patient's language (English, Hindi, Telugu, Tamil, Kannada).
- Patient can ask the doctor a question, get records as a PDF, or type STOP. No app, no account.
- Emergency words (for example chest pain) always get the 108 ambulance line first.

**Slide 9 — Safety: voice you can trust in medicine**
Five rules, enforced in code:
1. Rem only records what the doctor says. It never adds advice, doses or medicines.
2. Nothing reaches the patient until the doctor confirms the read-back.
3. Rem never guesses an unclear value. It asks, or marks it.
4. The patient decides who can see their history.
5. Every message to the patient is in their language.
Small line under the list: AI notes are dropped unless their words appear in what was said or written; look-alike drug pairs are always asked.

**Slide 10 — Built and tested**
- Working app: doctor app, front-desk login, admin console, WhatsApp bot, reminder worker.
- Stack: React 19 + TypeScript, Node.js + Express 5, PostgreSQL + Prisma.
- Speech: Wispr Flow adapter; parser for Indian dosing and Hindi/Telugu/Tamil/Kannada number and time words.
- Privacy: patient data encrypted (AES-256-GCM); each clinic sees only its own patients.
- Over 1,000 automated tests, including an access check of every route by role.

**Slide 11 — What's next**
- Measure drug-name accuracy and speed on 40+ real recorded dictations, aiming for 95% or better.
- Lower latency: Wispr warm-up when the mic turns on, then WebSocket streaming.
- More Indian languages and native-script speech.
- Pilot: 2 doctors, up to 200 patients, 8 weeks; goal of zero wrong medicines delivered.
- WhatsApp business verification for real patient messages.

**Slide 12 — Thank you**
- "Rem: the doctor speaks once, the patient remembers every day."
- Demo video, code repository and live demo links (from Submission details).
- Team name and contact.

## Hackathon requirements

[Paste the hackathon's judging criteria or required sections here, if any. Follow them over this brief where they differ.]
