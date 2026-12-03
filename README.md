# Rem

Voice-first prescription reminders. The doctor speaks once; Rem reads it back; only after the doctor confirms does the patient get the plan and WhatsApp-style reminders in their own language. The app has a server, a worker and a PostgreSQL database; one Docker command runs all of it locally.

## Try it

**Live link (recommended): https://rem-iugo.onrender.com** has the AI features set up, so you do not need a key. It is on free hosting, so the first load can take about a minute. Use made-up patients only.

**On your own computer:** see below. **No API keys are included in this repository** (we never commit them to GitHub), so on a local copy the AI form filling ("Fill from conversation", including reading a prescription photo) and server speech-to-text do not work unless you [add your own keys](#add-your-own-api-keys-optional).

## Run it locally (one command)

Needs only [Docker Desktop](https://www.docker.com/products/docker-desktop/), running. No `.env` file, API key, Node or database setup.

```bash
git clone https://github.com/SathwikPerla/Rem.git
cd Rem
docker compose up -d
```

The first run downloads and builds everything, which takes a few minutes. Then open **http://localhost:8080** in Chrome (if the page does not load yet, wait a few seconds and refresh).

**Log in:** enter **9000000001** (the demo doctor) and ask for the code. The code is **123456**, and it also appears on the login screen. Any other 10-digit mobile number signs up as a new doctor with an empty clinic; **9000000002** is the front desk.

This starts Postgres, applies the database migrations, adds a demo clinic with made-up patients, and runs the app and its worker. Rem sends nothing to any phone by itself (mock messaging).

### Add your own API keys (optional)

Why some features do not work on a local copy: they call paid or account-based services (Google Gemini, Sarvam AI), and our keys are not in this repository. The app still runs: dictation uses Chrome's built-in speech, and you can always type the medicines.

To switch the AI features on, create a file named `.env` in the `Rem` folder with your own keys:

```bash
# AI form filling and prescription photo (key from https://aistudio.google.com/apikey)
LLM_PROVIDER=gemini
LLM_MODEL=gemini-3.5-flash-lite
LLM_API_KEY=your-gemini-key

# Server speech-to-text for Indian languages (key from https://dashboard.sarvam.ai)
STT_PROVIDER=sarvam
SARVAM_STT_MODE=translit
SARVAM_API_KEY=your-sarvam-key
```

Then run `docker compose up -d` again. Either block can be used on its own. What you say or upload is sent to that provider, so use made-up patients only.

- Stop: `docker compose down` (add `-v` to also delete the data).
- Port 8080 already in use: `REM_API_PORT=8090 docker compose up -d`, then open http://localhost:8090.
- Something not loading: `docker compose ps -a` and `docker compose logs api migrate`.
- Open it as `localhost`, not `127.0.0.1`.

## Develop the browser prototype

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

### Speech engines

By default the mic uses Chrome's built-in speech (above). To dictate with **Wispr Flow** instead, set in `.env`: `STT_PROVIDER=wispr` and `WISPR_API_KEY=...` (optional `WISPR_API_URL`), then restart the API. The server tells the app which engine is on (`/api/me`); the key never reaches the browser.

- Live Rx records each utterance with `MediaRecorder`, ends it on a pause (or when you tap the mic), converts it to a 16 kHz WAV in the browser and posts it to `POST /api/transcribe` (owner only; front desk gets 403; no key gives 503 `stt_not_configured`). The text goes through the same pipeline as Chrome speech, so read-back, cards, "confirm" / "confirm and send" and undo are unchanged. A "Transcribing…" state shows while it works, a small "Speech by Wispr Flow" label is shown, and on an error the app falls back to Chrome speech (or typing) with a short message. The mic test works in both modes.
- Patients' WhatsApp voice notes (known patients only) are transcribed too: an emergency still gets the 108 reply first and a P0 flag, anything else a fixed "sent to your doctor" reply and a P1 flag labelled "Voice note · transcribed by Wispr Flow · may contain errors". A voice note is never a command. Any failure keeps the old "I can't listen to voice messages yet… 108" reply and a "please call" flag. In dev, the simulated phone (live mode, mock WhatsApp) has a **Record voice note** button.
- Smoke test with a real key: `say -o /tmp/clip.aiff "Metformin 500 milligram after breakfast for 30 days"; afconvert -f WAVE -d LEI16@16000 -c 1 /tmp/clip.aiff /tmp/clip.wav`, then post `{ "audio": "<base64 of clip.wav>" }` to `/api/transcribe` with an owner session.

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
| `packages/core/src/lib/parser.ts` | Rule-based parser (no API key needed). Pure TypeScript shared by the app and the server (`@rem/core`); the old `src/lib/*` and `src/data/*` paths re-export it |
| `packages/core/src/lib/fuzzy.ts` | Medicine matching: edit distance + phonetic, risky sound-alike pairs |
| `packages/core/src/lib/normalize.ts`, `packages/core/src/data/wordmap.ts` | Hindi/Telugu/Tamil/Kannada word map, number words |
| `src/lib/llm.ts` | Optional LLM parser, validated with Zod and re-checked against the transcript |
| `src/reminders.ts` | Dose schedule, simulated clock, repeats, partner check, missed doses, patient/partner replies |
| `packages/core/src/lib/i18n.ts` | Every patient/partner message, in 5 languages (fixed templates, no machine translation) |
| `packages/core/src/lib/bot.ts` | Classifies patient replies (taken / later / question / emergency) |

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

## Docker

See [Run it locally](#run-it-locally-one-command) at the top. `REM_SEED=false docker compose up -d` skips the demo clinic. If you have a `.env`, its API keys (Gemini, Sarvam, Twilio, ...) are used; the database, host and port settings in `docker-compose.yml` always win.

## Run it (mock WhatsApp: no Meta account needed)

```bash
npm install
# PostgreSQL 18 is needed. The defaults match docker-compose.yml (user rem, password rem):
docker compose -f docker-compose.yml -f docker-compose.db-port.yml up -d db   # Postgres on localhost:5433 (use port 5433 in DATABASE_URL / TEST_DATABASE_URL), or use your own (see .env.example)
cp .env.example .env
npm run db:create                  # creates the rem_dev database if it is missing
npm run db:deploy                  # applies the migrations
npm run db:seed                    # optional: a demo clinic, an owner (9000000001), a front-desk user and two synthetic patients
npm run server                     # API on http://0.0.0.0:8787  (set REMINDER_SPEED=60 for fast reminders, ENABLE_DEV_ROUTES=true for the Simulate helpers)
npm run worker                     # the worker: sends the outbox, processes the webhook inbox, reminders, consent follow-ups, erasure, retention. The API never sends a message itself, so run both
npm run dev                        # web app on http://127.0.0.1:5173 (proxies /api and /webhook)
```

**Who can log in.** Doctors sign up themselves: a doctor enters their mobile number, proves it with the login code, and the first login creates their own clinic with them as OWNER. There is no admin console and no approval step. An owner invites a front-desk login from the app (`POST /api/clinic/invites`); the invitee proves their own phone with a login code and accepts with the invite token (a phone with a pending invite is sent to the invite link rather than given a clinic of its own). For development, run `npm run db:seed` and log in as 9000000001 (owner) or 9000000002 (front desk), or log in with any number. The server refuses to start in production with `ENABLE_DEV_ROUTES` set.

1. Open the app, click **Live (server)**, enter a mobile number, **Send code**. In development the 6-digit code is printed in the server log.
2. Do the Ramesh flow. **Confirm & send** now goes to the server.
3. The patient gets a **consent request** first (nothing else is sent). In the phone on the right, tap the Telugu "I agree" button: the plan arrives. In mock mode the phone acts as the patient's and partner's WhatsApp.
4. **Run scheduler now** fires due reminders. Replies, button taps, partner checks, missed doses and flagged messages all show on the **Dashboard**.
5. Tests for everything: `npm test` (parser, flows, API, security, the authorization matrix). `npm run lint` and `npm run typecheck` must be clean too.

## Going live with real WhatsApp

1. Meta for Developers → create an app with WhatsApp → add a phone number. Put `WHATSAPP_TOKEN` (permanent system-user token), `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, and a `WHATSAPP_VERIFY_TOKEN` of your choice in `.env`.
2. Make the server reachable over HTTPS (for example `cloudflared tunnel --url http://127.0.0.1:8787`). In the WhatsApp app settings set the webhook to `https://<host>/webhook/whatsapp`, with your verify token, and subscribe to **messages**.
3. Submit the templates in [docs/WHATSAPP_TEMPLATES.md](docs/WHATSAPP_TEMPLATES.md) (regenerate with `npm run templates`; `PILOT_LANGUAGES`, default `en,hi`, chooses the languages). Templates are needed for the consent request and for reminders outside the 24-hour window. Until they are approved, only patients who just messaged you can be reached.
4. Set `DATA_KEY`, `HASH_KEY`, `OTP_CHANNEL=whatsapp`, `NODE_ENV=production`. The server refuses to start in production without the keys, the app secret and the verify token. The first doctor simply logs in: their clinic is created on the first login.
5. Optional: `GOOGLE_TTS_API_KEY` for voice notes in the patient's language.

**Phase 2 is done when** a real phone receives the consent request, then the plan and reminders on WhatsApp, a button tap updates the dose, and the dashboard shows it. Steps 1–4 need your Meta account, so that final check is yours to run.

## How it works

| File | Job |
|---|---|
| `server/http/*.ts` | The API. Route files never import the raw `db` (an ESLint rule): each route names its action with `guard('action')` and reads data through `repo(ctx)`. `POST /api/visits` rebuilds every card on the server and refuses anything not green (rules 2 and 3 are enforced twice) |
| `server/policy.ts` | `can(ctx, action, resource)`: the one place that decides who may do what (owner, front desk, other clinic, patient sharing) |
| `server/tenant.ts` | `repo(ctx)`: a Prisma client extension that injects `clinicId` into every query on tenant models |
| `server/audit.ts` | Append-only AuditLog writes (ids only, no patient data) |
| `server/log.ts` | The only logger. Redacts phone numbers, names and message text |
| `server/retention.ts` | The one controlled way to delete from the append-only tables, plus the retention and erasure helpers |
| `server/plan.ts` | Consent request, then greeting + numbered plan (never cut off: long plans are split), voice note, partner intro |
| `server/worker.ts` | The worker process (`npm run worker`): node-cron jobs with an overlap guard; queues claimed with `FOR UPDATE SKIP LOCKED` |
| `server/outbox.ts`, `server/inbox.ts` | Every outbound message is a row before it is sent (idempotency key, backoff on 429/5xx, 6 s spacing per person, per-sender rate limit, never for emergency replies); the webhook stores each event, answers 200, and the worker processes it |
| `server/scheduler.ts` | Reminders, 15-minute repeats, partner check, missed after 2 hours. Safe to run twice or after a restart (it queues; the outbox sends) |
| `packages/core/src/templates.ts` | The WhatsApp templates in code, per language, with the validator that fails the build instead of clipping. `npm run templates` writes the Meta submission sheet |
| `packages/core/src/lib/safety.ts` | The emergency / overdose / self-harm classifier and its labelled corpus (`safety.corpus.ts`, scored in the tests) |
| `server/bot/`, `server/inbound.ts` | The patient bot: safety first for every sender, JOIN codes, consent, who-is-this-for, menu, intents, delete my data |
| `server/inbound.ts`, `server/http/webhook.ts` | WhatsApp replies. Signature checked, duplicates ignored, every button tied to the sender's own number |
| `server/records.ts` | "send my records": the patient's own history as a PDF in their language |
| `server/session.ts`, `server/accounts.ts` | Phone + one-time code login (5 tries, 5-minute codes, httpOnly session cookie), memberships, invites |
| `server/crypto.ts` | AES-256-GCM (`v1.` prefix) for patient and partner names, plans, read-backs, transcripts, messages and flags; keyed hashes for phone lookup |

Roles: the clinic **owner** (the doctor) sees everything about their own clinic's patients. A **front-desk** login can add and find patients and run Today's list, and sees only identity (name, last 4 digits, language, consent chips): never medicines, adherence, messages or flags, enforced on the server. No clinic ever sees another clinic's patients, plans or names.

Privacy: a doctor sees a patient's history only after the patient agrees on WhatsApp ("I agree"); the patient can reply **stop sharing**, **share with Dr X**, **STOP**, or **send my records** at any time. Patient replies are readable by a doctor only with that consent. Partners get nothing but the patient's name and the medicine to confirm.

## Known limits (Phase 2)

- WhatsApp templates must be approved by Meta, and wording may need small edits there.
- Voice replies from patients are not understood yet; the bot asks them to tap a button or type.
- The doctor's personal dictionary and the Alerts/History tabs of Demo mode are browser-local; in Live mode the Dashboard replaces them.
- One worker process runs the scheduler, outbox and inbox. The database is PostgreSQL; `npm test` creates and resets a separate `rem_test` database (default `postgresql://rem:rem@localhost:5432/rem_test`; set `TEST_DATABASE_URL` in `.env` or the shell to use another; its name must contain "test").
- The LLM key (browser) is still visible in the page when set. Leave it unset in production; server-side parsing is not built yet.
- Native-script speech profiles (hi/te/ta/kn-IN): commands and medicine names must be typed (see Phase 1 notes).
