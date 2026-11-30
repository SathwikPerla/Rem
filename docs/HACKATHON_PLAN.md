# Rem: Wispr Flow hackathon plan (voice first)

Written 2026-11-28 after an end-to-end audit. Execute top to bottom. **Do not start a task until the one above it passes its "Done when" check.**
Product rules in `log.txt` section 2 still apply (record only what the doctor says, nothing reaches the patient before confirm, never guess).

## 0. Where things stand (verified, not assumed)

| Area | State | Evidence |
|---|---|---|
| Typecheck, lint | Clean | `npm run typecheck`, `npm run lint` exit 0 |
| Tests | 1033 / 1040 pass. 7 fail: 5 time-of-day (lifecycle), 1 `.env` HOST leak (trust), 1 `dist/` present (authz) | `npx vitest run` |
| Wispr path, browser → server → STT | **Was broken, now fixed and proven** with real Chrome + fake mic + mock Wispr | see 0.1 |
| Chrome built-in speech path | Cannot be tested automatically (Chrome's speech engine ignores a fake mic). Silent-loop bug fixed | see 0.1 |
| Parser on Wispr-style text | Good: "650 mg, 1-0-1, after food, 5 days." → green card. "twice daily" asks "morning and night?" by design (rule 3) | probe script |
| Real Wispr API | **Never called.** No `WISPR_API_KEY` yet. Adapter matches the docs (REST `POST /api`, Bearer key, base64 16 kHz WAV) | docs read 2026-11-28 |

### 0.1 Bugs found and fixed in this audit (uncommitted, in the working tree)
1. `src/lib/wispr.ts` openSegment/closeSegment: the recorder's last `dataavailable` fires after `stop()`, by which time `this.chunks` was the next segment's array. **Every utterance's audio went into the wrong clip; Wispr got 1.5 s of silence.** Fix: each recorder owns its chunk array.
2. `src/lib/wispr.ts` resume(): a new `Vad` re-measured the noise floor while the doctor was talking (after Rem's read-back), so the threshold sat above speech: **deaf for the rest of the session.** Fix: keep the Vad on resume; floor is now rolling (last ~3 s of quiet frames).
3. `src/lib/speech.ts`: in a browser with no working speech service (VS Code's browser, Brave, Chrome for Testing) the recognizer hears sound (`speechstart`) but never returns words, errors or ends, so the app showed "Listening…" forever. Now: a 7 s watchdog after `speechstart` shows "Your voice reaches the mic, but no words come back. Use Google Chrome…" (verified in Chrome for Testing); `network` errors stop and say so; 3 `no-speech` in a row say "Not hearing any speech…". Mic test shows these too.

### 0.2 Verified flow (Playwright, real Chrome)
Voice consult via Wispr path (mock Wispr): 3 utterances → 3 clips → transcript → cards. Typed consult as a messy doctor: misspelt "Amlodipin" → "heard amlodipin" shown; SOS listed, not reminded; "twice daily" asked at read-back ("morning and night?"), answered "yes"; read-back is correct and spoken; Confirm stays disabled until consent is ticked; after confirm the plan is held until the patient agrees on WhatsApp.
Open findings from that run (add to P1):
- Server logs `request_failed` Prisma P2002 (unique constraint) once per consult; route unknown because the error log has no path. Add `path` to that log line, then fix the route. `/api/visits/preview` and two parallel `POST /api/patients` were ruled out.
- Read-back sheet for a new patient shows "Could not check what this plan replaces" (the sheet's preview call fails; a direct call to `/api/visits/preview` works).
- Rem asks the "twice a day: morning and night?" question only after "done", not when the medicine is dictated. An early "yes" is ignored. Consider asking right away in voice mode.
- OTP limits (10 per hour per IP, a few per 10 min per phone) block repeated demo logins: for the demo, log in once before going on stage.

### 0.3 Listening mode (added 2026-11-28 on the owner's request)
- Live Rx voice: Rem is silent; every utterance goes to the transcript saved with the visit (`handleHeard` in `src/engine.ts`).
- Overheard speech never commands or answers: no voice cancel/done/confirm/yes. Doctor uses buttons, the type box, "Say again" or "Answer by voice".
- Each medicine mention is judged by the words around it (`mentionVerdict`, `packages/core/src/lib/details.ts`), so unpunctuated Chrome speech works. History, questions and "don't take" are listed as "mentioned, not added" with an Add button; allergens are never offered. Overheard speech that changes a finished card marks it CHECK ("was 5 mg"). Cards freeze while the read-back is open. The phrase lists are rule-based and will miss some wordings: grow them from real consultations.
- Patient details (age, weight, height, conditions, allergies) are filled from speech, editable, saved encrypted (`ClinicPatient.detailsEnc`, migration `20261202000000_patient_details`), shown next visit when the patient is opened. Display only: no drug/allergy warnings (rule 1; ask the owner before adding any).
- Read-back is read on screen ("Read aloud" button is optional); sending needs the Confirm button.
- Practice mode (`/practice`) is unchanged and still talks.
- Limits: no speaker labels, so a patient sentence phrased like an instruction can become a card (the read-back is the guard). Extraction patterns are English/Hinglish only; native-script speech is not covered. A patient named by voice (not opened from the list) does not show earlier details, only adds to them. Patient must be told they are recorded (privacy wording needs the lawyer).

### 0.4 Consultation notes with Gemini (added 2026-11-28 on the owner's request)
- Turn on: `.env` `LLM_PROVIDER=gemini`, `LLM_API_KEY=...` (optional `LLM_MODEL=gemini-4-hydrogen`, the default). Restart the API.
- When listening stops (or "Organise notes" / "Done · read back"), the transcript goes once to the Gemini Interactions API (`server/consult.ts`, `store: false`, patient name and phone numbers removed). `POST /api/summarize`, owner only.
- Rule 1 in code (`packages/core/src/lib/consult.ts`): a note is dropped unless its quote is in the transcript, its words all come from that quote, and any "no" or relative is kept. Translated notes are therefore dropped too: Hindi in, Hindi out. No diagnosis or advice field exists.
- Doctor accepts or ignores each line; only accepted lines are saved (`Visit.notesEnc`, migration `20261203000000_visit_notes`), shown on the patient's **Health** tab, scrubbed at 90 days with the transcript and on erasure. Medicines Gemini notices are only offered under "mentioned, not added".
- Prompt: `server/consultPrompt.ts` (states the validator's contract; its examples are tested against the validator). Groups include tests and habits; no diagnosis or advice group.
- Test set: 8 made-up consultations in `server/consultCases/cases.ts`; score the real model with `npx tsx server/scripts/eval-notes.ts` (found / wrong / kept / time).
- Verified against a local stand-in only. The first key tried (2026-11-29) was refused by Google (`API_KEY_INVALID`). **First task with a working key: run the eval script, then tune the prompt (and compare `thinking_level` low and medium) from its output.**

**Blockers before any real patient (owner):**
1. Gemini API terms: "You may not use the Services in clinical practice, to provide medical advice, or in any manner that is overseen by or requires clearance or approval from a medical device regulatory agency." (ai.google.dev/gemini-api/terms). Demo only. Check Vertex AI terms or choose another provider before a pilot.
2. Free-tier data may be read by people and used to improve Google products. Made-up patients only.
3. Name removal covers the patient's and helper's names as entered; other names spoken in the room are still sent.

Not built: a consultation without any prescription is not saved; no trends or charts; the 90-day scrub may be too short for a patient record (owner and lawyer to decide).

### 0.5 Prescription photo + one combined summary (added 2026-11-29 on the owner's request)
The doctor adds photos or a PDF of the handwritten prescription on New prescription ("Add prescription photo", up to 4; phone photos are shrunk to 2000 px JPEG in the browser). The transcript and the photos go to Gemini in one call (`POST /api/summarize`, `photos` + patient `language`; body limit 16 MB on that route only). Photos are never stored.
- New groups: `problem` (only as the doctor named it, e.g. "Dx"), `avoid` and `advice` (what to do and when). Accepted `avoid`/`advice` lines are sent to the patient after the medicine lines (`adviceLines` in packages/core consult.ts, used by both server/plan.ts and the read-back preview), in the patient's language: Gemini returns `patientText`, which the doctor sees beside each line and in the read-back before Confirm.
- Each line carries `source`: `voice` (quote checked against the transcript, as before) or `photo` (quote = what was read; held to the words of that reading; dropped if no photo was sent). The panel shows "Heard" / "From photo".
- Medicines on the photo are never added by themselves: they are offered ("on your prescription photo, not added") and the app's own parser reads the written line when the doctor taps Add. The parser already reads 1-1-1, 0-0-1, OD/BD/TDS, SOS and "x 5 days".
- Rule 1 holds: the prompt forbids anything not said or written; Rem never adds advice. Rule 2 holds: nothing is saved or sent before the doctor accepts the line and confirms the read-back.
- Verified: unit + route tests (server/consultPhoto.test.ts); real Gemini (gemini-2.5-flash) on a made-up handwritten-style prescription + Hinglish transcript: problem, complaints, allergy, avoid/advice (Hindi/Telugu patientText), CBC, review and both medicines, nothing invented, ~5 s; Playwright in Chrome through upload → notes → Add → accept → read-back → WhatsApp preview (Telugu).
- Not verified: real phone-camera photos of real handwriting; translation quality (needs a native speaker); `gemini-4-hydrogen` (free tier: 20 requests/day, was used up); voice and photo saying the same thing show as two lines (the doctor ignores one).
- Privacy: a photo can show the patient's name and cannot be stripped like the transcript. Demo data only (Gemini terms forbid clinical use).

## 1. P0: voice must be demo-proof (nothing else matters until this passes)

**1.1 Owner: get the Wispr key.** Put in `.env`: `STT_PROVIDER=wispr`, `WISPR_API_KEY=...`. Restart API.
Done when: `/api/me` shows speech `wispr`, and one live Mic test transcribes.

**1.2 Regression tests for the 3 fixes** (`src/lib/wispr.test.ts`, `src/lib/speech.test.ts` new):
fake MediaRecorder whose final `dataavailable` fires after `stop()` → the uploaded blob holds that recorder's data;
Vad: floor taken over speech recovers after quiet frames; resume() keeps the floor;
fake SpeechRecognition: 3 instant `onend` → `onError(SPEECH_NETWORK_ERROR)`; `network` error → stops, no restart.
Done when: tests fail on the old code (check with `git stash`) and pass on the new.

**1.3 Live Wispr eval harness (the "dataset").** Script in `scripts/voice-eval/` (keep out of `src/`):
- Generate clips with macOS `say` (voices Rishi/Aman/Tara en_IN, Lekha hi_IN), 48 kHz WAV, plus 10+ real recordings from the team (laptop mic, phone, noisy room).
- Ground truth JSON per clip: expected cards (name, dose, unit, times, food, duration).
- Run each clip through real Chrome with `--use-file-for-fake-audio-capture` (pattern in this audit: Playwright `channel: 'chrome'`, login once, `storageState` reuse because OTP is limited to a few per 10 min per phone) against the real Wispr key.
- Report: drug-name accuracy, field accuracy, card colour, end-of-speech → card latency (p50/p95).
Done when: ≥ 40 clips, report printed, baseline saved to `docs/voice-eval.md`.

**1.4 Accuracy levers (measure each with 1.3, keep only what helps):**
- `dictionary_context`: send the medicine list (names + brands from `packages/core/src/data/medicines.ts`) plus the doctor's personal dictionary, not just the latter (today: 0 words sent). Respect a sane cap.
- `language`: today `en-IN` forces `["en"]`; Indian doctors code-mix. Try `["en","hi"]` (and the clinic's languages). Keep whichever scores better on the Hinglish clips.
- `context.app.type: "other"` + `textbox_contents.before_text` = the prescription so far (helps continuation and names).
- Parser corpus: add every Wispr output that produced a wrong/red card to `src/regression/dictation.test.ts` and fix the parser, never by guessing values (rule 3).
Done when: drug-name accuracy ≥ 95 % and no wrong green card (a wrong green card is a safety bug: stop and fix).

**1.5 Silent listening mode: DONE (2026-11-28).** Live Rx never speaks while listening, so there is nothing to barge in on. See 0.3.
Left to do: run the 1.3 eval with real two-person consultations (doctor + patient) and add every wrong card to `src/listening.test.ts`.

**1.6 Latency (Wispr's judges will feel this).**
1. Call Wispr warm-up (`GET {base}/warmup_dash`) when the mic turns on (server route, key stays server side).
2. Replace MediaRecorder + webm decode with an AudioWorklet that keeps 16 kHz PCM in a ring buffer: no decode step, and a 300 ms pre-roll so the first syllable is never cut (today a segment restarts every 1.5 s and can clip it).
3. Pause before sending: 1300 ms → try 700 to 900 ms on the eval set (too short splits "650… mg").
4. Stretch: Wispr WebSocket streaming through a server proxy (`/api/transcribe/ws`: browser → server → `wss://platform-api.wisprflow.ai/api/v1/dash/ws`), audio appended while the doctor speaks, `commit` on pause. Key never in the browser.
5. Show the measured number in the UI ("heard in 0.6 s").
Done when: p50 end-of-speech → card < 1.5 s on REST (< 1 s with WebSocket), measured by 1.3.

## 2. P1: the demo story works end to end
- 2.1 Fix the 7 failing tests: lifecycle tests use a fixed fake clock (not wall time); trust test must not read `.env` HOST; authz test must ignore `dist/`.
- 2.2 A visible patient phone in live mode (today only Practice mode has one): `/demo/phone?patient=...` showing the mock outbox in the patient's language and letting the presenter tap "Taken" / send a reply (uses existing dev routes, dev only).
- 2.3 Demo script (`docs/DEMO.md`): login → mic test → dictate 3 medicines by voice → Rem asks one question, doctor answers by voice → read-back on screen → tap "Confirm & send" (voice confirm is off while listening) → patient phone shows Telugu plan → reminder fires (REMINDER_SPEED=60) → patient taps Taken → doctor dashboard updates.
- 2.4 Small fixes: seed languages vs PILOT_LANGUAGES (clinic save fails); `.env.example` empty `OPS_METRICS_TOKEN=` crashes seed; "Too noisy" shown when it is actually silent → "Didn't hear anything".
Done when: the demo script runs twice in a row with no manual workaround, voice only.

## 3. P2: cleanup (only after 1 and 2)
- Untrack `server/generated/` (73,412 lines = 61 % of the repo; Dockerfile and CI already run `prisma generate`). Add it to `.gitignore` and a `postinstall: prisma generate`.
- Remove the 14 one-line re-export shims (`src/lib/*.ts`, `src/types.ts`, `src/data/*`, `src/engine-guards.ts`) by importing from `packages/core` directly.
- `src/app/screens/MicTest.tsx` is a 7-line wrapper of `src/rx/MicTest.tsx`: fold it.
- Move `docs/planning/` to `docs/archive/`; replace the outdated `currentTask.md` with a pointer to this file.
- Keep but do not touch for the hackathon: admin console, retention/erasure, web push, PDF records, Docker/gcloud deploy. They work in tests and are out of demo scope.

## 4. Not worth it for the hackathon
- Training or fine-tuning an ASR model: the hackathon is about Wispr Flow, and Wispr can't be fine-tuned by us. The levers are context (dictionary, language, before_text), audio quality (pre-roll, barge-in) and the post-STT parser, all measured by 1.3.
- An LLM parser is optional (`LLM_PROVIDER`, validated by `llmValidate`). Only add it if 1.3 shows Hinglish failures the rule parser can't fix; it adds latency.
