# Rem — work plan

> **Status (2026-11-22):** Part A (Phase 1 hardening) and Part B (Phase 2) are implemented; 209 tests pass; both type-checks are clean.
> Still open: native-script speech support (A5 #5, needs a transliteration table for the 50 medicines), loud-noise detection and LLM `commands` (A5 #12),
> server-side LLM parsing (B9), and the owner-run checks in B10 (real Meta account, approved templates, voice test in Chrome/Android).

# Original plan

Read `docs/SPEC.md` first. State at hand-off (2026-11-22): Phase 1 builds, `npx tsc -b --noEmit` clean, `npx vitest run` = 121 passing
(`src/lib/parser.test.ts`, `src/engine.test.ts`, `src/regression/dictation.test.ts`). Dev server: `npx vite --port 5173 --host 127.0.0.1`.

Rules for every task: keep all existing tests green; add the listed tests in the same change; never add AI co-author lines to commits;
no git repo exists yet — don't create one unless asked.

---

## Part A — Finish Phase 1 hardening (do before any Phase 2 work)

Already done this session: parser rewrite (unexplained numbers → yellow, spoken times, 1-0-1, weekly/SOS blocked, combo brands red,
per-dose-time grouping, dose plausibility), corrections ("no, make it 10", ordinals, "change duration of X to"), duplicate
re-dictation replaces, recipients read back with last 4 digits, partner-after-send needs spoken confirm, dictionary guard + `$`-safe
replace, strict "taken" detection, emergency/self-harm/overdose detection, translations rewritten (durations, local times, units,
respectful forms).

### A1. Wire the new bot intents into replies — `src/reminders.ts`
- `self_harm` → reply `T.selfHarm` (+ `T.emergency`), flag kind `emergency`.
- `unclear` (patient and partner) → also `flagQuestion` (every free-text reply the bot can't act on reaches the doctor).
- `records`, `stop`, `start` → Phase 1: reply `unclear` text is fine; Phase 2 handles them.
- IDOR: when `doseEventId` is given, only accept events where `e.patientId === patientId`.
- Patient `yes` intent → taken only if exactly one active reminder group, else `unclear`.
Tests (engine.test.ts):
- "I want to kill myself" → last two messages are `selfHarm` + `emergency` in Telugu; 1 emergency flag.
- "pain in chest" / "ఛాతీలో నొప్పి" / "saans lene me takleef" / "took whole strip" → emergency line + flag.
- "khana kha liya", "late ho gaya", "never took it", "taken tomorrow", "I forgot" → dose stays pending.
- "dawai kha li", "I have taken it", "వేసుకున్నాను", "👍" → taken.
- partner "not taken", "she has not taken", "இல்ல", "ledhu" → `no`; "ஆமாம்", "హా", "yes" → `yes`.
- "hmm" → unclear reply AND a flag exists.
- Button with a doseEventId of another patient → no status change.

### A2. LLM path hardening — `src/lib/llm.ts`, `src/engine.ts:parseChunk`
- `heard` must be ≥3 chars after `key()` and match whole words in the transcript.
- Every number in an LLM item (dose, durationValue, quantity) must appear in the transcript digits (after `normalize`), else add that field to `uncertain`.
- Routine names come from `heard`, not `name`. Drop LLM `notes` unless the words appear in the transcript.
- If the LLM returns fewer items than the rule parser for the same chunk → use the rule result.
Tests: mock `llmParse` input via a pure function `validateLlmOutput(raw, transcript, normalized)` (extract it) — invented item dropped;
dose 50 when transcript says 5 → uncertain; `heard: "."` rejected.

### A3. Engine leftovers
- `teachWord` returns false on bad input → `src/components/Dictionary.tsx` must show "Can't teach numbers or short/common words."
- Duration > 365 days from `changeCmd` → also mark `uncertain: duration`.
- localStorage save failure (`src/state.ts` persist catch) → `setUi({ toast: 'Could not save on this device — storage full?' })`.
- `.gitignore`: add `.env.*` and `server/data/`.
Tests: teach "5"→"50" rejected; teach "a"→"Aspirin" rejected; "change Amlodipine to 999 days" → yellow.

### A4. UX/accessibility (from review) — `src/components/*`
- Footer: when cards need input show "N cards need input — Show" button that scrolls to the first non-green card.
- Yellow card: line "Heard unclearly — is 5 mg right?" + **Yes, keep** button → new engine action `acceptField(itemId, field)` (removes from `uncertain`; logs doctor confirmation). Repeat button aria-label "Say the dose again".
- Onboarding: `role="dialog" aria-modal aria-labelledby`, autofocus name, trap focus, background `inert`.
- Tap targets ≥ 44px (remove ✕, Repeat, phone tabs, 👍, in-bubble buttons 15px text); idle mic `bg-emerald-600`.
- aria-labels: phone composer "Reply", red-card name input "Correct medicine name".
- Phone status labels use `T[lang].confirmed/missed/noVoice` (`PhoneFrame.tsx`).
- Mobile top bar on one row (collapse +15/+2h into the Simulate menu below `sm`).
Check: rerun the Playwright script `scratchpad/smoke.mjs` + `scen.mjs` (or recreate: onboarding → Ramesh flow → all Simulate items), no page errors, no horizontal overflow at 390px.

### A5. Spec-conformance findings (reviewer report, all verified against current code)
Each item: fix + the repro as a test in `src/engine.test.ts`. Blockers first.

1. **BLOCKER – open question swallows new dictation** (`engine.ts` ~l.179 `answerPending`). Only answer the pending question if the text parses as that answer *and* contains no medicine/routine anchor; otherwise treat it as dictation (the question stays open). Repros: "Metformin after dinner for 30 days" → done → ("dose?") → "Pantoprazole 40 before breakfast for 14 days" must add Pantoprazole and leave Metformin's dose missing; same for duration question + new "Telmisartan…" line; `time_target` question + new medicine line. "okay send"/"ho gaya"/"that's it" must not be eaten as an answer (YES_RE must not match "okay send").
2. **BLOCKER – a new session mutates the live confirmed patient.** Work on a *draft* copy of patient fields (language, companion) in the session; write to the stored patient only on confirm. Cancel discards the draft and any patient record created only for this session. Repro: confirm Ramesh (Telugu, companion Lakshmi) → "new patient Ramesh Kumar, 9876543210, reminders in Hindi" → "companion mode off" → cancel → +15 min: reminder still Telugu and Lakshmi still asked.
3. **MAJOR – second visit for same patient** must retire the previous visit's pending DoseEvents for items with the same medicine name (mark `status:'missed'`-less: add status-neutral `superseded` by deleting pending events). Repro: confirm Amlodipine 5, confirm Amlodipine 10, Next dose → exactly one reminder (10 mg).
4. **MAJOR – low-confidence answer clears yellow.** Pass `confidence` into `answerPending`; if 0 < conf < 0.7 for a dose/duration/time answer, apply it but keep the field `uncertain` and re-ask ("I didn't catch…"). Repro: 0.5 dictation → done → "fifty" at 0.3 stays yellow.
5. **MAJOR – misheard name with no number vanishes.** In `findAnchors`, a non-stopword token ≥5 letters at a segment start (first token, or after a duration/slot word) whose `matchMedicine` result is `options` (risky pair or close) becomes an ambiguous anchor even with no number; never silently merge/drop a chunk that has an unrecognised leading word: reply "I didn't understand '<word>'. Please repeat or type it." Repro: "Metformin 500…" then "Metaprolol at night for 30 days" → "Did you mean Metoprolol or Metformin?". Native-script input (hi/te/ta/kn profiles): add native-script medicine aliases for the 50 generics (transliteration table `src/data/medicine-aliases.ts`), native "done/confirm/new patient/cancel" command words in `plain()` matching (हो गया, बस, पुष्टि, नया मरीज़, రద్దు…), and test "मेटफॉर्मिन 500 सुबह खाने के बाद 30 दिन" → Metformin 500, 08:00, after, 30 days. Until done, onboarding must warn that non-English profiles are limited.
6. **MAJOR – partner language default.** Store `companion.language = undefined` until set; resolve as `companion.language ?? patient.language` at send time. Repro: patient language asked after companion on → partner follows it.
7. **MAJOR – Remind later delays partner.** Track `partnerAskedAt` separately: partner is asked once `now ≥ scheduledTime + 15 min` regardless of snoozes; "later" only moves the *patient's* `nextAt`. Repro: dose 8:30, Remind later at 8:30 and 8:35 → partner asked at 8:45.
8. **MAJOR – routine with no time is green but never reminded.** Routine with no schedule → yellow "no time given — reminders won't be sent" with a Yes-keep button; read-back says "Walk 30 minutes, no reminder." Also treat "daily/roz" as no time, not as ignorable.
9. **MINOR – two changes in one correction** ("change Amlodipine to 20 for 60 days", "…to 10 mg at 9 PM"): parse duration, clock and dose independently; apply all; say each; target match must stop at the first value token.
10. **MINOR – "new patient" while a prescription is open**: ask "Discard the current prescription for X? Say yes or cancel." Cancel/never-confirmed session removes the unreferenced patient record.
11. **MINOR – refresh right after confirm loses the send**: flush persistence synchronously on `confirm()` and on `pagehide`/`beforeunload` (`state.ts`).
12. **MINOR**: "confirm" while a question is open → re-ask the question ("I can't send yet…") not "Say done first"; add loud-noise detection (peak confidence < 0.4 on two consecutive finals → noisy banner); use LLM `commands`; in History tab hide the self-grant checkbox unless Demo mode (rule 4) and default sharing to *pending patient consent* in Live mode (Part B3).

### A6. Phase 1 exit gate (all must pass)
1. `tsc` clean, all vitest green.
2. Browser run of Ramesh Steps 1–8 + all 15 Simulate items, zero page errors.
3. Owner tests by voice in Chrome (desktop + Android via USB port forwarding, README).
4. `npm audit`: only the known dev-time `effect` advisory (prisma CLI). Do **not** run `npm audit fix --force`.

---

## Part B — Phase 2 (real app). Start only after A6.

### Already in place (written, not yet typechecked — `tsconfig.json` only includes `src`; add a `server/tsconfig.json`)
- `server/prisma/schema.prisma` + migration `20261122114815_init` applied to `server/data/rem.db`; client generated in `server/generated`.
- `prisma.config.ts` (root), `server/config.ts` (zod env; prod refuses to start without DATA_KEY/HASH_KEY/DOCTOR_PHONES/WHATSAPP_APP_SECRET/WHATSAPP_VERIFY_TOKEN; TZ Asia/Kolkata),
  `server/crypto.ts` (AES-256-GCM encrypt/decrypt, HMAC lookup hash, OTP, phone normalise), `server/db.ts` (Prisma 7 + better-sqlite3 adapter),
  `server/whatsapp.ts` (Cloud API: text, buttons ≤3 / title ≤20, templates with quick-reply payloads, OTP auth template, media upload, audio, document, webhook parser; mock mode when no token),
  `server/strings.ts` (consent / opt-out / records / voice-reply strings, 5 languages), `server/fonts/*.ttf` (Noto, OFL) for PDFs.
- Dependencies installed: express 5, @prisma/client 7.10.1, @prisma/adapter-better-sqlite3, better-sqlite3, node-cron, pdfkit, helmet, express-rate-limit, tsx, supertest.

### B1. Shared logic
- Move pure `buildEvents` from `src/reminders.ts` to `src/lib/schedule.ts` (takes items, visitDate, now; returns event drafts). Client and server both import it.
- Server imports `src/lib/{i18n,bot,item,schedule}.ts` directly (tsx). No React imports allowed in those files.

### B2. Auth — `server/auth.ts`
- `POST /api/auth/otp/request {phone}`: normalise; if `DOCTOR_PHONES` set and phone not in it → 403 (same response time). Rate limit 3/10 min per phone hash and 10/hour per IP. Store `codeHash = sha256(code+phoneHash)`, expires 5 min. Deliver: `console` channel logs code (dev only); `whatsapp` channel uses `sendOtpTemplate`.
- `POST /api/auth/otp/verify {phone, code}`: max 5 attempts per code, constant-time compare, single use. Create Doctor on first login. Session token = 32 random bytes; store sha256 in `AuthSession` (14-day expiry); cookie `rem_session` httpOnly, SameSite=Lax, Secure in prod.
- Middleware `requireDoctor`; `POST /api/auth/logout`; `GET /api/me`; `PATCH /api/me` (name, clinic, languageProfile, personalDictionary — zod, dictionary entries pass `teachableWord`).
Tests (supertest): wrong code ×5 → locked; expired code rejected; reused code rejected; allowlist enforced; cookie flags; logout kills session.

### B3. Visits & plan — `server/routes.ts`, `server/plan.ts`
- `POST /api/visits {patient:{name,phone,language,companion?}, items, transcript}`: zod-validate items strictly; recompute `syncItem` + `itemStatus` server-side and **reject unless every item is green** (rule 2/3 enforced on the server too). Find patient by `lookupHash(phone)`; if found with a different name → 409 `{needsConfirm:true}` (client asks the doctor). Encrypt phone/transcript. Create Visit + DoseEvents.
- Consent: patient `consent==='pending'` → send consent (template `consent`, buttons `consent:<patientId>:yes|no`), keep `planSent=false`; reminders skip patients without consent `given`. On consent yes → `SharingGrant(patient, visit.doctor)`, send held plans (greeting, numbered plan, voice note), partner intro (template `partner_intro`). On no/STOP → `declined`, flag doctor.
- Messages: inside 24h window (`lastInboundAt`) → free-form/buttons; else templates. Every outbound stored in `Message` with waMessageId + status.
Tests: yellow item → 422; plan not sent before consent; consent yes sends plan in patient language; STOP stops all; 24h window chooses template vs buttons.

### B4. Scheduler — `server/scheduler.ts`
- node-cron every minute (and once on boot): same rules as Phase 1 `tick` (first reminder at time, repeat every 15 min, partner check from the 2nd reminder, missed at +120 min + doctor flag), divided by `REMINDER_SPEED`. Idempotent: update rows with `WHERE status='pending' AND remindersSent = n` so two ticks can't double-send.
Tests: fake clock — repeats at +15/+30; partner asked at +15 only if companionOn; missed at +120 with one flag; consent-pending patient gets nothing; restart mid-cycle does not resend.

### B5. Webhook — `server/webhook.ts`
- `GET /webhook/whatsapp`: `hub.verify_token` check (constant time) → echo challenge.
- `POST /webhook/whatsapp`: raw body; verify `X-Hub-Signature-256` with `WHATSAPP_APP_SECRET` (reject otherwise); always 200 fast; process async.
- Dedupe by inbound message id. Map `from` → patient (phoneHash) or partner (companionPhoneHash; if several patients, the one with a partner-asked pending event).
- Button payloads `dose:<eventId>:taken|later|yes|no` — accept only if event.patientId matches the sender's patient and event still pending; stale taps get `nothingDue`.
- Text → `classifyPatient/Partner` (shared), same replies as Phase 1. `records` → B7. `share with Dr X` → grant only to a doctor named in the message who has a Visit with this patient; `stop sharing` → remove grants. Audio → `S.audioReply`.
- Status callbacks update `Message.status`; `failed` → doctor flag.
- Inbound texts stored encrypted (`textEncrypted`).
Tests: bad signature 401; duplicate id processed once; forged dose button for another patient ignored; partner Yes stops both; "share with Dr Sharma" grants only that doctor.

### B6. Voice notes — `server/tts.ts`
- If `GOOGLE_TTS_API_KEY`: synthesize plan text (`languageCode` te-IN/hi-IN/ta-IN/kn-IN/en-IN, `OGG_OPUS`) → `sendAudio`. Else skip and log once. Never block the plan on TTS failure.
Test: mocked fetch → audio sent after text; failure → plan still sent.

### B7. Records PDF — `server/records.ts`
- pdfkit + Noto font for the patient's script; visits (date, doctor, items via `planLine`), adherence taken/scheduled. Sent with `sendDocument`. Only the patient (by phone) can request; partner cannot.
Test: PDF buffer starts with `%PDF`, contains no other patient's data; partner "send my records" refused.

### B8. Doctor API + dashboard
- `GET /api/patients` (own visits or sharing grant), `GET /api/patients/:id/history` (403 without grant — rule 4), `GET /api/dashboard` (today's missed, open flags, adherence per patient), `POST /api/flags/:id/resolve` (own flags only), `GET /api/patients/:id/messages`.
- Frontend: login screen (phone → OTP); "Live" mode: Confirm posts to `/api/visits`; Dashboard tab; phone simulator shows server messages when `WHATSAPP_MODE` is mock (`POST /api/dev/inbound` dev-only endpoint feeds the same webhook handler). Remove the History "patient shares" checkbox in Live mode.
- Vite proxy `/api` and `/webhook` → `http://127.0.0.1:8787`.
Tests: doctor A can't read doctor B's patient without a grant; resolve other doctor's flag → 404.

### B9. Server hardening
helmet, CORS to `APP_ORIGIN` only, JSON body limit 100 kb, zod on every input, generic 500s (no stack), no PII in logs (`maskPhone`), rate limits on auth and webhook. LLM call moves server-side (`POST /api/parse`, key never in the bundle); remove `dangerouslyAllowBrowser`.

### B10. Phase 2 done (owner-run, needs Meta account)
Create the WhatsApp app + number, set env from `.env.example`, submit templates from `docs/WHATSAPP_TEMPLATES.md` (to write: consent, dose_reminder, partner_check, partner_intro, followup, otp — each in en/hi/te/ta/kn), expose webhook via HTTPS (e.g. cloudflared), then: real phone gets consent → plan → reminder; tapping Taken updates the dashboard.

### Scripts to add (package.json)
`"server": "tsx watch server/index.ts"`, `"server:test": "vitest run server"`, `"db:migrate": "prisma migrate dev"`, and include `server/**/*.test.ts` in `vite.config.ts` test.include.
