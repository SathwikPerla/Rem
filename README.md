# Rem

Voice-first prescription reminders. The doctor speaks once; Rem reads it back; only after the doctor confirms does the patient get the plan and WhatsApp-style reminders in their own language. No backend: everything is in the browser (localStorage).

## Run

```bash
npm install
npm run dev        # open the printed URL in Chrome (desktop or Android)
npm test           # 30 automated tests: parser, the full Ramesh flow, every error case
```

Optional LLM parser: copy `.env.example` to `.env` and set `VITE_LLM_PROVIDER=anthropic` and `VITE_LLM_API_KEY=...` (default model `claude-opus-5-5`, change with `VITE_LLM_MODEL`). With no key, the built-in rule-based parser is used. The key ships to the browser, so use a throwaway key for demos only (Phase 2 moves this to the server).

## Try the Ramesh demo by voice

1. Tap the mic. Say: “New patient Ramesh Kumar, 9876543210, reminders in Telugu.”
2. Say: “Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5, once at night, 30 days. Walk 30 minutes every evening.”
3. Say “done” → listen to the read-back.
4. Corrections: “change Amlodipine to 10”, “make Metformin night dose 9 PM”, “add Pantoprazole 40 before breakfast for 14 days”, “remove Pantoprazole”, “repeat”.
5. “Companion mode on, partner Lakshmi, 9123456780.” (optional: “Lakshmi in Hindi”)
6. “Confirm” (or “theek hai”, “okay send”). The phone on the right gets the plan.
7. Press **Next dose**. Tap Taken / Remind later, or type/speak a reply (“ho gaya”, “వేసుకున్నాను”, 👍).
8. Leave it unanswered: with **Demo mode** on, while a dose is waiting for a reply the clock runs 60× faster (repeat every 15 s, partner asked after 15 s, missed after 2 min). The rest of the time the clock runs normally. Or use **+15 min** / **+2 h**.

Everything you can say, you can also type in the box under the transcript (same flow when the mic is blocked).

Use the **English, Indian accent (en-IN)** speech profile for Phase 1. It handles Hinglish best, and the commands ("done", "confirm", "new patient") and drug names are matched in Latin script. With a Hindi/Telugu/Tamil/Kannada profile, Chrome returns native script, so those commands won't be recognised.

Chrome often reports speech confidence below 0.7 for accented speech. When it does, Rem marks the dose yellow and, for sound-alike pairs, asks "Metformin or Metoprolol?". That is the spec's noise rule working, not a bug.

## Test on an Android phone

Chrome only allows the mic on `https://` or `localhost`, so use USB port forwarding:

1. On the phone: Settings → About phone → tap Build number 7 times → Developer options → turn on USB debugging. Connect it by USB.
2. On the computer: run `npm run dev`, open `chrome://inspect/#devices` in desktop Chrome, click **Port forwarding**, add `5173` → `localhost:5173`, tick **Enable port forwarding**.
3. On the phone, open Chrome at `http://localhost:5173` and allow the microphone.

## Simulate menu

One click runs a scripted case. It covers the 9 from the spec plus the remaining rows of section 4: Noisy room, Sound-alike medicine, Unknown medicine, Missing duration, Missing dose or time, Numbers misheard, Contradiction, Accent (teach a word), Mic blocked, Hinglish dictation, Patient asks a question, Unclear patient reply, Patient never replies, Partner says No, Partner never answers. A blue hint says what to do next.

## Where things are

| File | What it does |
|---|---|
| `src/engine.ts` | Doctor side: one entry point for mic/typed/simulated text → commands, answers to questions, dictation, read-back, confirm |
| `src/lib/parser.ts` | Rule-based parser (no API key needed) |
| `src/lib/fuzzy.ts` | Medicine matching: edit distance + phonetic, risky sound-alike pairs |
| `src/lib/normalize.ts`, `src/data/wordmap.ts` | Hindi/Telugu/Tamil/Kannada word map, number words |
| `src/lib/llm.ts` | Optional LLM parser, validated with Zod and re-checked against the transcript |
| `src/reminders.ts` | Dose schedule, simulated clock, repeats, partner check, missed doses, patient/partner replies |
| `src/lib/i18n.ts` | Every patient/partner message, in 5 languages (fixed templates, no machine translation) |
| `src/lib/bot.ts` | Classifies patient replies (taken / later / question / emergency) |

## Known limits (Phase 1)

- Translations were written by hand for the prototype; have a native speaker review Hindi, Telugu, Tamil and Kannada before real patients see them.
- Spoken replies need a voice for that language on the device. Desktop Chrome usually has Hindi and English but often not Telugu, Tamil or Kannada; Rem then shows the text with “Voice not available on this device”.
- The rule parser expects time words after the medicine they belong to (“Amlodipine 5 at night”). A phrase like “roz shaam paidal chalna” (time words before “walk”) can attach the time to the previous medicine. The read-back makes this visible before anything is sent.
- The doctor-side voice (questions, read-back) is English.
- Follow-up notes ("sugar report") and free-text routines ("Avoid oily food") are the doctor's own words and appear as spoken inside translated messages.
- A spoken answer to "Not in list, please spell or type it" is accepted only as spelled letters or a known name; otherwise type it on the red card.
- The LLM path has not been tested against a live key.

## Choices made where the spec was silent or conflicting

- The read-back says doses as digits and words ("Metformin 500, five hundred milligram") per section 4, which differs slightly from the Step 3 example wording.
- The bottom button reads "Done · read back" until the read-back has happened, then becomes "Confirm & send" (disabled while any card is yellow/red).
- History sharing is on by default for the doctor who registers the patient; the patient can reply "stop sharing" (or "share with doctor") on WhatsApp, or use the toggle in the History tab to simulate it.
- Default times added: before lunch 1:00 PM, before dinner 8:00 PM, follow-up reminder 9:00 AM the day before; routines without a duration remind for 14 days.


---

# Phase 2: the real app

Same screen, with a **Demo (browser)** / **Live (server)** switch in the top bar. Live mode adds a backend, doctor login, real WhatsApp, a scheduler and a dashboard. Demo mode is unchanged and needs no server.

## Run it (mock WhatsApp: no Meta account needed)

```bash
npm install
npx prisma migrate deploy          # creates server/data/rem.db
npm run server                     # API on http://127.0.0.1:8787  (set REMINDER_SPEED=60 for fast reminders)
npm run dev                        # web app on http://127.0.0.1:5173 (proxies /api and /webhook)
```

1. Open the app, click **Live (server)**, enter a mobile number, **Send code**. In development the 6-digit code is printed in the server log.
2. Do the Ramesh flow. **Confirm & send** now goes to the server.
3. The patient gets a **consent request** first (nothing else is sent). In the phone on the right, tap the Telugu "I agree" button: the plan arrives. In mock mode the phone acts as the patient's and partner's WhatsApp.
4. **Run scheduler now** fires due reminders. Replies, button taps, partner checks, missed doses and flagged messages all show on the **Dashboard**.
5. Tests for everything server-side: `npm test` (209 tests: parser, flows, API, security).

## Going live with real WhatsApp

1. Meta for Developers → create an app with WhatsApp → add a phone number. Put `WHATSAPP_TOKEN` (permanent system-user token), `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, and a `WHATSAPP_VERIFY_TOKEN` of your choice in `.env`.
2. Make the server reachable over HTTPS (for example `cloudflared tunnel --url http://127.0.0.1:8787`). In the WhatsApp app settings set the webhook to `https://<host>/webhook/whatsapp`, with your verify token, and subscribe to **messages**.
3. Submit the templates in [docs/WHATSAPP_TEMPLATES.md](docs/WHATSAPP_TEMPLATES.md) (regenerate with `npm run templates`). Templates are needed for the consent request and for reminders outside the 24-hour window. Until they are approved, only patients who just messaged you can be reached.
4. Set `DATA_KEY`, `HASH_KEY`, `DOCTOR_PHONES`, `OTP_CHANNEL=whatsapp`, `NODE_ENV=production`. The server refuses to start in production without the keys, the doctor allow-list, the app secret and verify token.
5. Optional: `GOOGLE_TTS_API_KEY` for voice notes in the patient's language.

**Phase 2 is done when** a real phone receives the consent request, then the plan and reminders on WhatsApp, a button tap updates the dose, and the dashboard shows it. Steps 1–4 need your Meta account, so that final check is yours to run.

## How it works

| File | Job |
|---|---|
| `server/routes.ts` | Doctor API. `POST /api/visits` rebuilds every card on the server and refuses anything not green (rules 2 and 3 are enforced twice) |
| `server/plan.ts` | Consent request, then greeting + numbered plan (never cut off: long plans are split), voice note, partner intro |
| `server/scheduler.ts` | Reminders, 15-minute repeats, partner check, missed after 2 hours. Safe to run twice or after a restart |
| `server/inbound.ts`, `server/webhook.ts` | WhatsApp replies. Signature checked, duplicates ignored, every button tied to the sender's own number |
| `server/records.ts` | "send my records": the patient's own history as a PDF in their language |
| `server/auth.ts` | Phone + one-time code login, 5 tries, 5-minute codes, httpOnly session cookie |
| `server/crypto.ts` | AES-256-GCM for phone numbers, transcripts, patient messages and flags; keyed hashes for lookup |

Privacy: a doctor sees a patient's history only after the patient agrees on WhatsApp ("I agree"); the patient can reply **stop sharing**, **share with Dr X**, **STOP**, or **send my records** at any time. Patient replies are readable by a doctor only with that consent. Partners get nothing but the patient's name and the medicine to confirm.

## Known limits (Phase 2)

- WhatsApp templates must be approved by Meta, and wording may need small edits there.
- Voice replies from patients are not understood yet; the bot asks them to tap a button or type.
- The doctor's personal dictionary and the Alerts/History tabs of Demo mode are browser-local; in Live mode the Dashboard replaces them.
- One server process with SQLite (the single-server option). To scale out, switch the Prisma provider to PostgreSQL and run the scheduler on one instance.
- The LLM key (browser) is still visible in the page when set. Leave it unset in production; server-side parsing is not built yet.
- Native-script speech profiles (hi/te/ta/kn-IN): commands and medicine names must be typed (see Phase 1 notes).
