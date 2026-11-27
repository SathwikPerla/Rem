# 03 — Architecture plan (Software Architect)

Scope: the technical plan for turning today's repo (React prototype + Express/Prisma/SQLite server, 209 tests) into four surfaces: the doctor mobile app, the doctor website, the patient WhatsApp bot and the super admin console. It reuses the existing code. It is a plan only: nothing in the repo was changed.

Release tags: **MVP** = needed for the first paid pilot (~5 doctors, ~500 patients). **V1** = within ~3 months after. **Later** = after that.
Every price is an **estimate to re-check** before budgeting. USD→INR is assumed at ₹85.

---

## 0. Decisions at a glance

| # | Question | Decision | Release |
|---|---|---|---|
| 1 | Doctor mobile app | **One React app** (`apps/doctor`). It ships as a responsive website, as an installable PWA, and in V1 as a **Capacitor** wrapper (Android first, then iOS). Dictation does **not** rely on the browser's Web Speech API: audio is captured with `getUserMedia` (works in Chrome, Android WebView and WKWebView) and streamed to server STT. | PWA: MVP · Android: V1 · iOS: V1 |
| 2 | Speech + parsing | **Server-side streaming STT** behind a provider adapter. Start with **Sarvam** (India-hosted, built for code-mixed Indian speech), with **Google Cloud STT V2** as the fallback. The final choice depends on a word-error-rate bake-off on our own corpus. The Web Speech API stays only as a fallback in Chrome and for Demo mode. **LLM parsing moves to the server** (`POST /v1/parse`). The existing transcript-backed validation runs there, and the server re-validates again on confirm. | MVP |
| 3 | Website + admin | The doctor website and the mobile app are the **same app**. The **super admin console is a separate app** on its own subdomain, with its own login, behind Google IAP. Monorepo: npm workspaces with `apps/doctor`, `apps/admin`, `packages/core`, `packages/dictation`, `packages/contracts`, `server/`. | MVP |
| 4 | WhatsApp | MVP: **one shared, verified Rem number**. Every template names the clinic and the doctor. The code supports many senders from day one. V1: an optional **clinic-owned number** for clinics that want their own name shown, added through Embedded Signup with Rem as a Tech Provider. No BSP. | MVP / V1 |
| 5 | Tenancy | The **Clinic is the tenant**. The patient's **WhatsApp identity is global** (`Contact`) and links to a tenant-scoped `ClinicPatient`. Sharing grants are **per clinic**, and consent is **per clinic and per purpose**, stored as versioned, append-only records. | MVP |
| 6 | Authorization | One **policy layer** (`can(ctx, action, resource)`) plus a **tenant-scoped Prisma client**: route files cannot import the raw `db`. Postgres row-level security (RLS) backs this up in V1. Super admins have **no PHI path** except time-boxed, audited break-glass. Admin login: Google Workspace SSO through **IAP**, hardware key or passkey enforced, plus WebAuthn step-up for sensitive actions. | MVP (RLS V1) |
| 7 | Scheduler | **pg-boss on Postgres** (no Redis). An **outbox** table for every outgoing message and an **inbox** table for webhooks. A sweeper holding a leader lock keeps today's idempotent conditional-update logic. Reminders are **grouped per patient per time slot**, with capped repeats and quiet hours. All dose times are computed per patient time zone. | MVP |
| 8 | Infrastructure | **Google Cloud, Mumbai (asia-south1)**: Cloud Run (api plus worker), Cloud SQL Postgres with HA and point-in-time restore, Cloud Storage, Cloud KMS envelope encryption (replaces the raw `DATA_KEY`), Secret Manager, Cloud Logging and Monitoring with logs kept in India. Backup copies go to Delhi (asia-south2). GitHub Actions deploys through Workload Identity Federation. | MVP |
| 9 | Compliance | DPDP mapping (§9). Append-only, hash-chained `AuditLog`. Retention jobs. Erasure means deleting from the live database, letting backups age out within 35 days, and replaying tombstones after any restore. **No LLM-written text ever reaches a patient.** | MVP |
| 10 | API | `/api/v1` grouped routes. Web keeps the httpOnly cookie session. Mobile uses **opaque bearer tokens** in the same `AuthSession` table, so a token can be revoked instantly. Shared zod contracts. Dev routes are compiled out of production. | MVP |
| 11 | Migration | No real patient data exists yet, so we **re-baseline the migrations on Postgres** instead of migrating data. Extract `packages/core` first, then tenancy, then the messaging pipeline. Every step keeps the 209 tests green. | MVP |
| 12 | Roadmap | MVP ≈ **26 developer-weeks** (range 22–32), about 13–15 calendar weeks with 2 full-stack developers. V1 ≈ 25 developer-weeks. On the critical path: **Meta verification → template redesign → template approval**. | — |

---

## 0.1 What reading the code turned up (fix before the pilot)

These are facts from the current code that change the plan. Each one is referenced again in the relevant section below.

| # | Finding (file) | Why it matters | Fix (release) |
|---|---|---|---|
| F1 | Every template body is `Rem · {{1}} · Rem`, with the whole message as one variable (`docs/WHATSAPP_TEMPLATES.md`, `messaging.ts` → `sendTemplate(..., [out.text])`). The Hindi, Telugu, Tamil and Kannada `dose_reminder` "samples" are actually the *Taken button label*, not a reminder. | Meta is very likely to **reject** templates that are almost entirely a variable, or reclassify them. If they are approved and later abused, the shared number is at risk. This blocks everything. | Redesign as typed templates with real fixed text and named parameters, per language (§4.3). For a long plan, send a short "your plan is ready" template with a **View plan** button, then send the full plan inside the 24-hour window. **MVP, first engineering task** |
| F2 | Meta pricing changed on **1 Oct 2026**: utility templates sent inside the 24-hour window are now charged, and free-form ("service") messages are charged after the first 1,000 per number per month. | The code assumes that sending inside the window is free. It isn't any more, so every message costs about ₹0.12–0.15 (estimate). | Cost model (§14) and repeat policy (§7). **MVP** |
| F3 | There is one reminder per **medicine** per time, repeated every 15 min until the 2-hour "missed" mark, plus a partner check every 15 min (`scheduler.ts`). | A non-responding patient on 3 medicines can get more than 20 messages for one morning. That costs money, annoys patients, and gets the number blocked, which damages the quality rating for every clinic. | Group reminders per patient per time slot, capping repeats with a configurable policy. **MVP** (the policy numbers are a product decision; see §7.4) |
| F4 | The webhook has a per-IP rate limit of 600/min (`webhook.ts`), and processing is fire-and-forget after the 200 response. | At scale, delivery-status callbacks alone exceed 600/min at 8 AM. If Meta's retries are throttled, Meta may disable the webhook. A crash after the 200 loses inbound replies. | Remove the per-IP limit (rely on the signature check and Cloud Armor). Persist each event in a `WebhookEvent` inbox, then return 200, then process it in a worker. **MVP** |
| F5 | Consent is global on `Patient`. If a second doctor creates a visit for an already-consented patient, the plan is sent at once **and a SharingGrant is created automatically** (`routes.ts` POST /visits). | This conflicts with rule 4 once there are several clinics: a new clinic would get history access without the patient choosing it. | Consent and grants per clinic. The first plan from a new clinic sends a clinic-specific consent request. **MVP** |
| F6 | `Patient.name`, `Visit.items` (the medicines) and outbound `Message.text` are stored **in plaintext**. Only phones, transcripts, inbound texts and flags are encrypted. | Medicines plus a name are health data. | Encrypt them with envelope keys (§8.2). Patient search decrypts in memory, which is fine at clinic scale. **MVP** |
| F7 | `DATA_KEY` is a raw 32-byte key in env, with a dev key used as fallback. | If the key is lost, all data is unreadable. If it leaks, everything can be decrypted. It cannot be rotated. | KMS-wrapped data keys. A `v2.<keyId>` ciphertext prefix (the current `v1.` prefix already allows versioning). **MVP** |
| F8 | The LLM key sits in the browser (`VITE_LLM_API_KEY`, `dangerouslyAllowBrowser: true`). | The key is exposed, and the parse runs on the client, where it can't be governed. | `POST /v1/parse` on the server. **MVP** |
| F9 | The scheduler takes 500 due events and sends them one at a time inline. node-cron allows overlapping ticks. Time zone comes from `process.env.TZ` and `setHours`. | Reminders arrive minutes late at the morning peak, there is no retry and no rate-limit handling, and it breaks for patients or partners outside India. | Outbox + pg-boss worker. Leader lock. Time-zone-aware schedule in `packages/core`. **MVP** |
| F10 | The 24-hour window (`lastInboundAt`) is stored on the patient. | The window is per (person, sender number). Multiple senders break this. | `WhatsAppThread(contactId, senderId)`. **MVP** (schema), used fully in V1 |
| F11 | Login is allow-listed through the `DOCTOR_PHONES` env variable. There are no roles. | Every new doctor needs a redeploy, and there is no clinic or staff structure. | Clinic, Membership and Invite records, managed by super admins and clinic owners. **MVP** |
| F12 | The server binds to `127.0.0.1`, and dev routes are gated only by `NODE_ENV`. | Doesn't work in a container. Dev routes are one environment variable away from being exposed. | Bind `0.0.0.0` behind the load balancer. Dev routes need `ENABLE_DEV_ROUTES=true` and are excluded from the production bundle, with a CI test asserting 404. **MVP** |
| F13 | Chrome's Web Speech API sends audio (patient names, medicines) to Google's consumer speech service, which has no data processing agreement (DPA) with Rem. It doesn't exist in Android WebView, and iOS Safari support is partial. | The dictation path can't be wrapped as an app and has no processor contract. | Server STT under a DPA (§2). **MVP** |

---

## 1. Doctor mobile app technology

**Decision: one React codebase, `apps/doctor`, shipped three ways.**
1. **Responsive website**: the "doctor website" at `app.<domain>`. **MVP**
2. **Installable PWA**: Android Chrome and desktop, plus web push for alerts. This is the "app" for the pilot. **MVP**
3. **Capacitor wrapper**: Play Store Android app (**V1**, about 3 developer-weeks), then the App Store iOS app (**V1**, about 2 developer-weeks).

**Why:**
- The whole doctor experience (engine, cards, read-back, dashboard) already exists as React and TypeScript. Capacitor reuses 100% of it, while React Native would mean rewriting every screen and keeping two UIs.
- The blocker people expect for a wrapped app is speech, and it goes away because we **stop depending on `webkitSpeechRecognition`**. I checked: Web Speech recognition is missing from Android WebView, and on iOS the API object exists but is unreliable. So instead the app captures audio with `getUserMedia` plus an AudioWorklet. That works in Chrome, in Android WebView once the app holds `RECORD_AUDIO` (Capacitor's bridge grants the WebView permission request), and in WKWebView on iOS 14.3 and later. The audio streams to our server STT (§2). The same capture code runs in all three shells.
- Native features the app needs are small and covered by plugins: FCM/APNs push, secure token storage (Keystore/Keychain), native text-to-speech for the read-back (`speechSynthesis` is unreliable in WebViews), biometric app lock, and keeping the screen awake during dictation.

**Rejected (one line each):**
- *PWA only*: iOS push and mic behaviour are weaker, there is no Play Store presence (doctors expect an app), and secure storage is weaker. It is fine for the pilot, not as the end state.
- *React Native/Expo*: rewrites roughly 1,500 lines of React UI and splits web from mobile, for a gain (native feel) that a dictation-and-cards UI doesn't need.
- *Fully native (Kotlin/Swift)*: two more codebases. A small team can't afford it.
- *Capacitor with the native speech plugins (Android SpeechRecognizer / iOS SFSpeechRecognizer)*: Indic and code-mixed quality differs per device and per OS version, there is no custom vocabulary, and the path differs from the website. Kept only as an offline fallback idea (**Later**).

**How the existing engine and parser are reused:**

| Today | Becomes | Changes |
|---|---|---|
| `src/lib/{parser,fuzzy,normalize,numbers,item,schedule,i18n,bot,llmSchema,llmValidate}.ts`, `src/data/*`, `src/types.ts`, `src/engine-guards.ts` | `packages/core`: pure TypeScript, no DOM, used by **both** the server and the apps | Moved with `git mv`. The server's `tsconfig` include list becomes a package import. `schedule.ts` becomes time-zone-aware. |
| `src/engine.ts`, `core.ts`, `state.ts`, `reminders.ts`, `scenarios.ts`, `mic.ts`, `lib/speech.ts` | `packages/dictation`: the dictation state machine, plus the speech adapters and the demo simulator | `engine.ts` stays as it is. Its existing `io` hooks (`speak`, `interrupt`, `live`) gain `io.parse` (server LLM) and a `SpeechSource` interface (`WebSpeechSource` = today's `Listener`, `StreamingSttSource` = new). `state.ts` gets a storage adapter (localStorage on web, Capacitor Preferences in the app). |
| `src/components/*`, `App.tsx`, `live.ts`, `api.ts` | `apps/doctor` | Live mode becomes the default. Demo mode (the simulated phone) stays as a `/demo` route for onboarding and sales. |

---

## 2. Speech recognition and parsing

### 2.1 Speech-to-text

**Decision: server-side streaming STT is the primary path from MVP.**

```
[doctor app] mic → AudioWorklet (16 kHz PCM, client-side VAD + noise level)
      → WSS /v1/stt/stream (short-lived token) → server relay → STT provider (streaming)
      ← interim/final text + confidence ← ...
      → existing handleDoctorText(text, confidence)   // engine unchanged
```

- **Provider adapter** (`server/stt/{sarvam,google}.ts`) behind one `SttProvider` interface: `start(lang, hints)`, `push(frame)`, `onInterim`, `onFinal(text, confidence)`, `end()`.
- **Launch provider: Sarvam** real-time STT (WebSocket). Why: it is built for Indian code-mixed speech, it is hosted in India (good for DPDP), and it is the cheapest (about ₹30 per hour of audio, billed per second; re-check). It can return code-mixed or romanized output, which suits our Latin-script parser. Note: Sarvam renamed its models recently (the default moved from `saarika` to `saaras:v3`, and there is a `-realtime` variant). **Check model names when building.**
- **Fallback: Google Cloud Speech-to-Text V2** (Chirp family). It has wide Indic coverage and phrase hints (speech adaptation) for medicine names. Roughly $0.016/min for standard recognition (re-check). **Check whether Chirp is offered in asia-south1.** If it isn't, data leaves India for the fallback path only, and that must be disclosed.
- **Bake-off gate (MVP, week 2–3):** run both providers on our corpus (§13.6), 200 or more utterances in 5 languages, code-mixed, recorded in noisy rooms. Measure word and character error rate, medicine-name accuracy after the fuzzy match, field exact-match after parsing, and "invented values = 0". The winner becomes the default per language profile. Both stay wired up for failover.
- **Rejected:** *AI4Bharat/Bhashini self-hosted*: needs GPU hosting and ML operations, and quality on our domain is unknown. Revisit **Later** if STT cost dominates. *Whisper-class / OpenAI transcription*: weaker on Telugu and Kannada code-mixed speech, and processed outside India. *Deepgram*: Indic coverage is narrow (mainly Hindi). *Web Speech as primary*: see F13. *On-device native*: see §1.
- **Output script:** request romanized or code-mixed output where the provider supports it. The existing word map (`src/data/wordmap.ts`) and Latin-script commands ("done", "confirm") then work for Hindi, Telugu, Tamil and Kannada doctors. This may close backlog item A (native-script speech) **without** a transliteration table. If a provider returns native script, `normalize` gains a transliteration step (offline tables, **V1**).
- **Confidence:** pass the provider's segment confidence into `handleDoctorText`. Today's rule (confidence below 0.7 marks the dose yellow and asks about risky sound-alike pairs) is kept, and the threshold is **recalibrated per provider** on the corpus.
- **Cost control:** a client-side **voice activity detector** (VAD) streams speech frames only, and the mic auto-stops after about 20 s of silence or when the visit is confirmed or cancelled. Without this, today's continuous-listening UX would bill STT for a whole clinic day (about ₹4.7k per doctor per month at Sarvam rates, more on Google). **MVP**
- **Noise:** the AudioWorklet computes RMS and signal-to-noise ratio and shows the existing `NOISY_BANNER`. Backlog item B becomes almost free. **MVP**
- **Audio is not stored** in production. The corpus comes from consented test dictations with synthetic patients ("practice mode", **V1**).
- **Fallback chain:** primary STT, then secondary STT, then Web Speech (Chrome only), then typing (the typed box already exists). **MVP**
- **Patient voice replies** (WhatsApp audio): download the media, transcribe it in the patient's language with the same adapter, classify it with the existing `classifyPatient` rules, and delete the audio. **V1**

### 2.2 Parsing (rule 3 stays enforced in three layers)

**Decision:** the rule parser runs **on the device** for every chunk, because it is instant and works offline. The LLM runs **on the server only**, at `POST /v1/parse`, and is called in two cases:
- (a) the rule parser leaves a segment unknown or ambiguous, or leaves unparsed words;
- (b) once on "done", as a cross-check of the whole transcript.

It is never called per interim chunk. This keeps LLM cost to about 1.3 calls per visit.

1. **Layer 1, LLM output validation on the server.** Move `src/lib/llm.ts` to `server/parse.ts`, keep the existing `SYSTEM` prompt rules, use `client.messages.parse` with `zodOutputFormat(LlmOutput)`, and remove `dangerouslyAllowBrowser`. The same pure `validateLlmOutput` from `packages/core` drops any item not named in the transcript, and marks as uncertain any number not spoken, any routine name not taken from `heard`, and any note whose words weren't spoken. The response carries `source: 'llm'` provenance per field.
2. **Layer 2, the engine.** No change: the yellow/red flags, risky sound-alike pairs that are always asked, and "LLM output is used only if it has at least as many items as the rule result".
3. **Layer 3, the server on confirm.** `POST /visits` rebuilds every card with `syncItem`/`itemStatus` and refuses anything that isn't green (422). This already exists. Add: the payload carries the `medicineListVersion`, so the server validates against the same list the client matched with.

Other rules:
- **PHI minimization:** before calling the LLM, strip 10-digit phone numbers and the patient-header command ("new patient ..."). The parse needs only the dictation segment.
- **Timeout of 8 s**, down from the current 20 s, because the doctor is waiting. On timeout or error, return `null` and the rules result stands.
- **Per-clinic daily cap** on parse calls (cost guard).
- **Model:** keep the code's current default (`claude-opus-5-5`, `effort: low`). The cost table (§14) shows what a cheaper tier would save. Switching models is the owner's decision, made only after the corpus evaluation shows parity on the "invented values = 0" metric.
- **Data residency:** the LLM call is the one PHI-adjacent processor outside India in the main flow (it receives medicine dictation text). Check the provider's regional or `inference_geo` options and cloud-marketplace regions at build time, and list it in the DPA/sub-processor list.
- **Invariant (rule 1 and Meta's AI policy): no LLM ever writes text that reaches a patient or partner.** Every patient-facing string comes from fixed, reviewed templates in `packages/core/i18n`. If an LLM is later used to classify patient replies, it may only return an enum intent. This also keeps Rem a "business-specific bot" under Meta's ban on general-purpose AI chatbots (in force since 15 Jan 2026).

---

## 3. Doctor website, super admin console, monorepo

**Decision:** the doctor website is the same `apps/doctor` app as the mobile app (role-aware routes for owner and doctor, and staff in V1). The **super admin console is a separate app**, `apps/admin`, at `admin.<domain>`, with a separate backend router and later a separate deployment.

**Why separate the admin:**
- It needs a different security posture: IAP, hardware-key login, short sessions, and possibly IP restriction later.
- No cookies are shared with the doctor app.
- No PHI components are bundled into it.
- Its CSP and attack surface can be locked down independently.
- Separating it later is costly. Separating it now costs about 2 developer-days.

**Rejected:** *one frontend with role routing for admin*: admin and doctor sessions would share an origin and bundle, so one cross-site-scripting bug would expose both. *Separate repos*: they would duplicate the contracts and core.

**Monorepo layout (npm workspaces; the repo already uses npm, so no Turborepo until builds get slow):**

```
rem/
  apps/
    doctor/            React 19 + Vite + Tailwind (today's src/ UI). Web, PWA, and Capacitor (android/, ios/ added in V1)
    admin/             React + Vite. Super admin console, no PHI views except the break-glass viewer
  packages/
    core/              pure TS: types, parser, fuzzy, normalize, numbers, item, schedule (time-zone-aware), i18n + templates, bot, llmSchema, llmValidate, medicine snapshot types
    dictation/         engine.ts, state (storage adapter), SpeechSource adapters, demo simulator (reminders.ts, scenarios.ts)
    contracts/         zod request/response schemas shared by server and apps; typed fetch client
  server/              Express 5 API + worker entrypoints (kept as server/ to limit churn)
    src/http/          routes: v1 doctor, v1 admin, webhook, dev
    src/policy/        can(), tenant-scoped repo, audit
    src/messaging/     outbox, WhatsApp client (multi-sender), templates registry
    src/jobs/          pg-boss queues: sweeper, send, inbound, retention, usage
    src/stt/ src/llm/  provider adapters
    prisma/            schema + migrations (Postgres)
  infra/               Terraform (GCP project, Cloud Run, Cloud SQL, KMS, IAP, LB, Armor)
  docs/
```

Entrypoints: `server/src/api.ts` (HTTP and WebSocket), `server/src/worker.ts` (jobs, no public ingress), and in V1 `server/src/admin-api.ts` (a separate deployment with a restricted DB role and no KMS decrypt permission).

---

## 4. WhatsApp setup

### 4.1 Decision

- **MVP: one shared Rem number.** One verified Meta Business portfolio and one WhatsApp Business Account, with a display name like "Rem Health Reminders" (Meta must approve the display name). A **second number is registered and kept warm as a standby**.
- **V1: optional clinic-owned number** through **Embedded Signup with Rem as a Tech Provider**. It is aimed at larger clinics that want their own name shown, probably as a premium plan. Check Meta's "coexistence" option, which would let a clinic keep using its WhatsApp Business app on the same number.
- **Code from MVP** is multi-sender: a `WhatsAppSender` table, `Clinic.whatsappSenderId`, a per-(contact, sender) window, and webhook routing by `metadata.phone_number_id`.

| Factor | Shared Rem number (MVP) | Number per clinic (V1 option) |
|---|---|---|
| Patient trust | The sender shows as "Rem". The clinic and doctor name are in every message. Trust is helped by the **QR "say hi" join flow** (§4.4) and by the doctor telling the patient at the visit | The clinic's own name is shown, which builds the most trust |
| Templates | ~10 templates × 5 languages, approved **once** | Submitted to **every** clinic's account. They can be automated through the Graph API, but each one can be rejected or paused separately |
| Quality and limits | Limits are per business portfolio (since 7 Oct 2025). Starts at 250, reaches 2K after verification, then 10K → 100K → unlimited as quality and volume grow. **Shared risk:** one clinic's patients blocking the number lowers it for everyone | Isolated per clinic. But an unverified clinic portfolio is capped at **250 unique users per day**, below what a 500-patient clinic needs |
| Cost | Same per-message price. 1,000 free service messages per month for the number | Same price, with 1,000 free service messages per month per clinic number (a small gain). The clinic must add a payment method in Meta (friction) |
| Multi-doctor / one patient | One conversation thread. Buttons carry reminder-group IDs, so they route exactly. Free text is ambiguous, so the bot asks "Which doctor is this about?" with up to 3 buttons | Separate threads, which is clear. But STOP applies to one clinic only, and the patient manages several Rem-like chats |
| Operations | Rem's verification only. Fastest path to the pilot | Rem needs Tech Provider status (business verification, app review for the advanced WhatsApp permissions), plus a signup flow and per-clinic onboarding support |

**Rejected:** *BSP (Gupshup, AiSensy, Wati, Interakt)*: they add a per-message markup and another PHI processor, and we already integrate the Cloud API directly. Keep a BSP only as a fallback if Rem's own Meta verification stalls.

### 4.2 Owner actions (from currentTask.md, updated)
1. Start Meta Business verification **now**. Choose **INR billing**: India-based businesses must move to INR by 31 Dec 2026, and Meta stops delivering for non-INR accounts of eligible businesses from 1 Jan 2027.
2. Have the consent and privacy wording legally reviewed, and the translations checked by native speakers, **before** submitting templates (each change means another Meta review).
3. Set up two-step verification on the number (Cloud API requires it).

### 4.3 Template redesign (fixes F1) — MVP, first engineering task

- Templates become typed objects in `packages/core/templates/*.ts`: `{name, category, language, body, params: [{key, example, maxLen}], buttons}`. Each `body` has **real fixed text** in the patient's language. Parameters are short values only: patient first name, clinic display name, doctor name, time, a medicine line (at most about 60 chars), or a count.
- Templates needed (all utility, except OTP): `consent_request` (buttons: agree / no), `plan_ready` (button: View plan), `dose_reminder` (time slot, up to 3 medicines plus "+N more"; buttons: Taken all / Remind later), `dose_reminder_repeat`, `partner_intro`, `partner_check` (Yes / No), `followup_reminder`, `consent_new_clinic`, `notice_generic` (fixed safe text), `doctor_alert` (sent to the **doctor's** own WhatsApp; no PHI), `security_notice` (pre-approved for breach notification, so we don't wait for approval during an incident), and `otp` (authentication category).
- **Long plans:** send the `plan_ready` template. When the patient taps "View plan", the 24-hour window opens and the full numbered plan is sent as free-form messages, using the existing `planChunks` logic. This replaces stuffing the whole plan into `{{1}}`.
- CI validates every template in every language: no variable at the start or end, no adjacent variables, parameter count, body ≤1024 characters, button title ≤20 code points (an existing test), parameters without newlines or more than 4 consecutive spaces, and a correct sample per parameter.
- **Source of truth is the code**, reviewed by native speakers in pull requests. The admin console shows each template's status and triggers submission through the Graph API. Status comes from the `message_template_status_update` and `template_category_update` webhooks.
- **Rejected:** templates editable in the database by admins. Unreviewed medical wording could reach patients, and template text must stay in sync with Meta anyway.

### 4.4 Supporting decisions
- **QR join flow (MVP, small):** after confirming, the doctor app shows a QR code that opens `wa.me/<rem>?text=JOIN <code>`. The patient sends it, which proves the number is theirs (no wrong-number sends), lets the patient see the clinic name first, and opens the window for free entry. If the patient doesn't scan, the consent template is used.
- **STOP** on the shared number stops **all** Rem messages to that contact, matching WhatsApp opt-out expectations. Every affected clinic gets a flag. START asks again per clinic.
- **Quality monitoring:** subscribe to `phone_number_quality_update` and `account_update`. Alert when quality turns yellow or red, when the messaging tier changes, or when a template is paused. **MVP**
- **Rate limits:** per-sender token bucket (default 80 messages/second; Meta raises it automatically for eligible numbers) and per-recipient spacing of at least 6 s, because of the pair rate limit.

---

## 5. Multi-tenancy and data model

### 5.1 Shape
- **Clinic** is the tenant. A doctor who signs up alone is the OWNER of a one-doctor clinic. A user can belong to several clinics (consulting at two places) and picks the active clinic per session.
- **Contact** is the global WhatsApp person (patient or partner), keyed by `phoneHash`. It is global because WhatsApp identity, STOP and the 24-hour window are per phone number, and because rule 4 sharing can cross clinics.
- **ClinicPatient** is the patient as one clinic knows them: name, language, partner, quiet hours. **All clinical data hangs off ClinicPatient and carries `clinicId`.**
- **Legal note for review:** the clinic is the **data fiduciary** for its records, and Rem is its **processor**. Rem is arguably a fiduciary for the cross-clinic Contact and sharing registry and for the WhatsApp relationship on the shared number. This must go to the DPDP lawyer (owner item 12).

### 5.2 SharingGrant scope — recommendation: per clinic
- **Per clinic, not per doctor.** Clinics have covering doctors and leave, and a per-doctor grant breaks when the doctor is away. Patients know the clinic. "Share with Dr X" resolves to Dr X's clinic(s), confirmed with a button.
- Two scopes:
  - `CLINIC_RECORDS`: the clinic sees its own visits, adherence and the patient's replies. Granted by the clinic consent button.
  - `FULL_HISTORY`: the clinic also sees other clinics' prescriptions for this patient. Granted only by an explicit patient action.
- **Change from today, for the Feature Critic:** today one "I agree" lets the doctor see the full cross-doctor history. We recommend separating the two scopes, with the consent text saying exactly which one applies.
- A clinic's clinical roles can always see the visits **that clinic created**: it is their medical record, and they wrote it. Patient free-text replies need messaging consent. Records from another clinic need `FULL_HISTORY`.

### 5.3 Prisma-style schema sketch (changes and additions)

`// MVP`, `// V1` and `// Later` mark each model. Fields ending in `Enc` are envelope-encrypted strings. Enums are Prisma enums on Postgres, replacing today's string columns.

```prisma
// ───────────── Platform & tenancy ─────────────
model Clinic {                                   // MVP
  id               String        @id @default(cuid())
  name             String
  displayName      String        // shown to patients in templates (≤ 30 chars)
  city             String?
  timezone         String        @default("Asia/Kolkata")
  status           ClinicStatus  @default(PENDING)   // PENDING | ACTIVE | SUSPENDED | OFFBOARDING | CLOSED
  whatsappSenderId String?       // null = shared Rem number
  settings         Json          @default("{}")      // reminder-policy overrides within platform limits
  createdAt        DateTime      @default(now())
  memberships      Membership[]
  patients         ClinicPatient[]
}

model User {                                     // MVP — replaces Doctor as the login identity
  id                 String   @id @default(cuid())
  phoneHash          String   @unique
  phoneEnc           String
  name               String
  email              String?                     // V1
  registrationNo     String?                     // medical council number (V1: verification)
  languageProfile    String   @default("en-IN")
  personalDictionary Json     @default("[]")     // MVP keeps today's JSON; V1 → DictionaryEntry
  status             UserStatus @default(ACTIVE)
  createdAt          DateTime @default(now())
  memberships        Membership[]
}

model Membership {                               // MVP
  id        String     @id @default(cuid())
  userId    String
  clinicId  String
  role      ClinicRole               // OWNER | DOCTOR | STAFF (STAFF = V1)
  status    MemberStatus             // INVITED | ACTIVE | REMOVED
  createdAt DateTime   @default(now())
  removedAt DateTime?
  @@unique([userId, clinicId])
}

model Invite {                                   // MVP (replaces DOCTOR_PHONES)
  id          String   @id @default(cuid())
  clinicId    String?                  // null = "create your clinic" invite from super admin
  role        ClinicRole
  phoneHash   String
  tokenHash   String   @unique
  invitedBy   String                   // userId or platformAdminId
  expiresAt   DateTime
  acceptedAt  DateTime?
}

model PlatformAdmin {                            // MVP — separate table; cannot log into the doctor app
  id          String       @id @default(cuid())
  email       String       @unique     // Google Workspace identity (via IAP)
  name        String
  role        PlatformRole             // SUPER_ADMIN | SUPPORT | FINANCE (FINANCE = V1)
  webauthn    Json         @default("[]")
  status      AdminStatus  @default(ACTIVE)
  lastLoginAt DateTime?
}

model AuthSession {                              // MVP — extends today's table
  id         String      @id           // sha256(token)
  userId     String
  clinicId   String?                   // active clinic
  kind       SessionKind               // WEB | MOBILE
  deviceId   String?
  expiresAt  DateTime
  lastSeenAt DateTime    @default(now())
  revokedAt  DateTime?
  createdAt  DateTime    @default(now())
}
// OtpCode: unchanged (MVP). Add a purge job (24 h).

// ───────────── People on WhatsApp ─────────────
model Contact {                                  // MVP — global WhatsApp identity (patient or partner)
  id          String    @id @default(cuid())
  phoneHash   String    @unique
  phoneEnc    String
  optedOutAt  DateTime?                 // STOP on the shared number
  erasedAt    DateTime?
  createdAt   DateTime  @default(now())
}

model WhatsAppThread {                           // MVP — 24-hour window per (contact, sender)
  contactId     String
  senderId      String
  lastInboundAt DateTime
  @@id([contactId, senderId])
}

model ClinicPatient {                            // MVP — tenant-scoped patient
  id               String        @id @default(cuid())
  clinicId         String
  contactId        String
  nameEnc          String
  language         Lang                          // rule 5
  timezone         String        @default("Asia/Kolkata")
  messagingConsent ConsentState  @default(PENDING)  // cache of latest ConsentRecord: PENDING | GIVEN | DECLINED | WITHDRAWN
  partnerOn        Boolean       @default(false)
  partnerContactId String?
  partnerNameEnc   String?
  partnerLanguage  Lang?                         // null = follow patient (today's rule)
  quietStart       String        @default("22:00")
  quietEnd         String        @default("07:00")
  createdAt        DateTime      @default(now())
  archivedAt       DateTime?
  @@unique([clinicId, contactId])
}

model SharingGrant {                             // MVP — rule 4, per clinic
  id              String     @id @default(cuid())
  contactId       String                          // the patient
  granteeClinicId String
  scope           GrantScope                      // CLINIC_RECORDS | FULL_HISTORY
  source          GrantSource                     // CONSENT_BUTTON | SHARE_COMMAND | ...
  createdAt       DateTime   @default(now())
  revokedAt       DateTime?
  @@index([contactId, granteeClinicId])
}

model ConsentText {                              // MVP — versioned legal text
  id            String   @id @default(cuid())
  key           String                          // messaging_consent | sharing_full_history | partner_role
  version       Int
  language      Lang
  body          String
  templateName  String?
  effectiveFrom DateTime
  retiredAt     DateTime?
  @@unique([key, version, language])
}

model ConsentRecord {                            // MVP — append-only
  id            String         @id @default(cuid())
  contactId     String
  clinicId      String?
  purpose       ConsentPurpose                  // MESSAGING | SHARING | PARTNER_ROLE | RECORDING (V1)
  action        ConsentAction                   // GIVEN | DECLINED | WITHDRAWN
  consentTextId String
  language      Lang
  channel       ConsentChannel                  // WHATSAPP_BUTTON | WHATSAPP_TEXT | QR_JOIN | ASSISTED_IN_CLINIC (V1)
  waMessageId   String?
  at            DateTime       @default(now())
}

// ───────────── Clinical (re-scoped by clinic) ─────────────
model Visit {                                    // MVP
  id                  String      @id @default(cuid())
  clinicId            String
  clinicPatientId     String
  doctorUserId        String
  transcriptEnc       String
  itemsEnc            String                    // was plaintext Json (F6)
  medicineListVersion Int
  parser              Json                      // {rules: ver, llm: model|null, stt: provider|null}
  status              VisitStatus               // ACTIVE | STOPPED | SUPERSEDED | COMPLETED
  idempotencyKey      String?     @unique
  confirmedAt         DateTime    @default(now())
  planSentAt          DateTime?
}

model ReminderGroup {                            // MVP — one message cycle per patient per time slot (F3)
  id              String      @id @default(cuid())
  clinicId        String
  clinicPatientId String
  scheduledAt     DateTime                      // UTC; computed in patient timezone
  status          GroupStatus                   // PENDING | TAKEN | PARTIAL | MISSED | CANCELLED
  remindersSent   Int         @default(0)
  nextActionAt    DateTime                      // min(next reminder, partner check, missed-at)
  partnerNextAt   DateTime?
  confirmedBy     Side?
  @@index([status, nextActionAt])
}

model DoseEvent {                                // MVP — per item, for adherence; belongs to a group
  id          String    @id @default(cuid())
  clinicId    String
  visitId     String
  groupId     String?
  itemId      String
  scheduledAt DateTime
  status      DoseStatus                        // PENDING | TAKEN | MISSED | CANCELLED
  tracked     Boolean   @default(true)
  entry       Json                              // slot/time/food/qty only — no medicine name
}

model FollowUp {                                 // V1 — today follow-ups are items with untracked DoseEvents
  id              String         @id @default(cuid())
  clinicId        String
  clinicPatientId String
  visitId         String
  dueDate         DateTime
  noteEnc         String?
  status          FollowUpStatus                // DUE | DONE | MISSED | RESCHEDULED
  reminderSentAt  DateTime?
}
// Appointment (booking slots, calendar) — Later

model Flag {                                     // MVP — re-scoped
  id              String     @id @default(cuid())
  clinicId        String
  clinicPatientId String
  kind            FlagKind                      // MISSED | QUESTION | EMERGENCY | DELIVERY_FAILED | OPT_OUT | DATA_REQUEST
  textEnc         String
  assignedUserId  String?
  at              DateTime   @default(now())
  acknowledgedAt  DateTime?
  resolvedAt      DateTime?
  resolvedBy      String?
  @@index([clinicId, resolvedAt])
}

// ───────────── Messaging ─────────────
model WhatsAppSender {                           // MVP (1 shared row + standby); V1 per clinic
  id             String   @id @default(cuid())
  phoneNumberId  String   @unique
  wabaId         String
  displayName    String
  tokenSecretRef String                         // Secret Manager reference, never the token
  qualityRating  String?
  messagingTier  String?
  isShared       Boolean  @default(true)
  status         SenderStatus
}

model MessageTemplate {                          // MVP — registry mirrored from code + Meta status
  id             String         @id @default(cuid())
  wabaId         String
  name           String
  language       Lang
  category       TemplateCategory             // UTILITY | AUTHENTICATION | MARKETING
  version        Int
  body           String
  params         Json
  buttons        Json
  metaTemplateId String?
  status         TemplateStatus               // DRAFT | PENDING | APPROVED | REJECTED | PAUSED | DISABLED
  rejectionReason String?
  updatedAt      DateTime       @updatedAt
  @@unique([wabaId, name, language])
}

model Message {                                  // MVP — outbox + log (extends today's Message)
  id              String        @id @default(cuid())
  clinicId        String?
  contactId       String
  clinicPatientId String?
  senderId        String
  direction       Direction                    // OUT | IN
  side            Side                         // PATIENT | PARTNER | DOCTOR
  kind            MsgKind                      // TEMPLATE | TEXT | INTERACTIVE | AUDIO | DOCUMENT
  templateName    String?
  language        Lang
  bodyEnc         String                       // encrypted both directions (F6)
  buttons         Json?
  class           MsgClass                     // DOSE_FIRST | DOSE_REPEAT | PARTNER_CHECK | PLAN | CONSENT | INFO | ALERT
  status          MsgStatus                    // QUEUED | SENDING | SENT | DELIVERED | READ | FAILED | EXPIRED | SKIPPED
  idempotencyKey  String        @unique        // e.g. group:<id>:r<n>
  attempts        Int           @default(0)
  notBefore       DateTime      @default(now())
  expiresAt       DateTime?                    // dose reminders expire (don't send 40 min late)
  waMessageId     String?       @unique
  errorCode       String?
  pricingCategory String?                      // from status webhook → UsageRecord
  billable        Boolean?
  reminderGroupId String?
  createdAt       DateTime      @default(now())
  sentAt          DateTime?
  @@index([status, notBefore])
}

model WebhookEvent {                             // MVP — inbox (F4)
  id          String    @id @default(cuid())
  source      WebhookSource                    // WHATSAPP | RAZORPAY (V1)
  externalId  String?   @unique                // wa message id / status id+status
  payloadEnc  String
  receivedAt  DateTime  @default(now())
  processedAt DateTime?
  attempts    Int       @default(0)
  error       String?
}

model DeviceToken {                              // MVP for WEB push; V1 for ANDROID/IOS (FCM/APNs)
  id         String    @id @default(cuid())
  userId     String
  sessionId  String
  platform   DevicePlatform                    // WEB | ANDROID | IOS
  token      String
  createdAt  DateTime  @default(now())
  lastSeenAt DateTime  @default(now())
  revokedAt  DateTime?
}

model Notification {                             // MVP (emergency alerts + escalation); V1 full inbox
  id         String   @id @default(cuid())
  userId     String
  clinicId   String
  kind       NotifKind                         // EMERGENCY_FLAG | QUESTION | DELIVERY_FAILED | ...
  flagId     String?
  channel    NotifChannel                      // PUSH | WHATSAPP | EMAIL
  status     NotifStatus
  escalateAt DateTime?
  createdAt  DateTime @default(now())
  sentAt     DateTime?
}

// ───────────── Content ─────────────
model MedicineMaster {                           // V1 (MVP: src/data/medicines.ts in code, expanded with the pilot list)
  id             String   @id @default(cuid())
  generic        String   @unique
  defaultUnit    String
  maxSingleDose  Float?                         // "please confirm" threshold only — never advice
  riskyPartners  String[]
  status         MasterStatus
  listVersion    Int                            // snapshot version served to clients
}
model BrandAlias {                               // V1
  id          String  @id @default(cuid())
  medicineId  String
  alias       String                            // normalized key
  display     String
  needsNumber Boolean @default(false)           // e.g. "Pan" needs "40"
  script      String  @default("latin")         // latin | deva | telu | taml | knda (native-script aliases)
}
model DictionaryProposal {                       // V1 — doctors' taught words proposed to the global list
  id                  String  @id @default(cuid())
  clinicId            String
  proposedByUserId    String
  heard               String
  suggestedMedicineId String?
  occurrences         Int     @default(1)
  status              ProposalStatus           // PENDING | APPROVED | REJECTED
  reviewedByAdminId   String?
  reviewedAt          DateTime?
}
model DictionaryEntry { }                        // V1 — per-doctor dictionary moved out of User JSON
model TranslationString { }                      // Later — doctor-app UI strings via a TMS. Patient-facing text stays in code (§4.3)

// ───────────── Billing & usage ─────────────
model Plan {                                     // V1 (MVP: one row "PILOT", manual invoices)
  id               String  @id @default(cuid())
  code             String  @unique
  priceInrMonthly  Int
  includedPatients Int
  includedMessages Int
  sttMinutes       Int
  features         Json
}
model Subscription {                             // V1 (MVP: row created by admin, status PILOT)
  id                     String  @id @default(cuid())
  clinicId               String  @unique
  planId                 String
  status                 SubStatus             // PILOT | TRIAL | ACTIVE | PAST_DUE | CANCELLED
  currentPeriodEnd       DateTime
  razorpaySubscriptionId String?
}
model UsageRecord {                              // MVP — metering from day one
  id                String   @id @default(cuid())
  clinicId          String
  day               DateTime @db.Date
  metric            UsageMetric                // WA_UTILITY | WA_SERVICE | WA_AUTH | STT_SECONDS | LLM_IN_TOKENS | LLM_OUT_TOKENS | TTS_CHARS | ACTIVE_PATIENTS | VISITS
  quantity          BigInt
  costEstimatePaise BigInt
  @@unique([clinicId, day, metric])
}
// Invoice — V1

// ───────────── Compliance ─────────────
model AuditLog {                                 // MVP — append-only, hash-chained, no PHI values
  id          BigInt    @id @default(autoincrement())
  at          DateTime  @default(now())
  actorType   ActorType                         // USER | ADMIN | SYSTEM | CONTACT
  actorId     String?
  clinicId    String?
  action      String                            // e.g. patient.history.read, visit.create, grant.revoke, breakglass.read
  targetType  String?
  targetId    String?
  breakGlassId String?
  requestId   String?
  ipHash      String?
  metadata    Json      @default("{}")          // ids/counters only
  prevHash    String
  hash        String
  @@index([clinicId, at])
}

model BreakGlassGrant {                          // MVP
  id               String    @id @default(cuid())
  adminId          String
  clinicId         String
  contactId        String?                      // narrow to one patient where possible
  reason           String
  ticketRef        String
  approvalKind     ApprovalKind                 // CLINIC_OWNER | SECOND_ADMIN | EMERGENCY_SELF
  approvedBy       String?
  requestedAt      DateTime  @default(now())
  approvedAt       DateTime?
  expiresAt        DateTime?                    // ≤ 60 min after approval
  revokedAt        DateTime?
  clinicNotifiedAt DateTime?
}

model DataRequest {                              // MVP intake + manual processing; V1 automated
  id             String        @id @default(cuid())
  contactId      String
  clinicId       String?
  kind           DataRequestKind              // ACCESS | CORRECTION | ERASURE | WITHDRAW_CONSENT | GRIEVANCE | NOMINATION (Later)
  channel        String
  status         DataRequestStatus            // RECEIVED | VERIFIED | IN_PROGRESS | COMPLETED | REJECTED | LEGAL_HOLD
  receivedAt     DateTime      @default(now())
  dueAt          DateTime
  completedAt    DateTime?
  resolutionNote String?                       // no PHI
  handledBy      String?
}

model ErasureTombstone {                         // MVP — replayed after any backup restore
  id            String   @id @default(cuid())
  contactIdHash String   @unique
  erasedAt      DateTime
}

model FeatureFlag {                              // MVP
  id       String  @id @default(cuid())
  key      String
  clinicId String?
  enabled  Boolean
  @@unique([key, clinicId])
}
// DataKey (per-patient data encryption keys for crypto-shredding) — Later
```

---

## 6. Authorization

**Request context.** Auth middleware builds `req.ctx = { actor: {type: 'USER', id}, clinicId, role, sessionId, requestId }` from the cookie or bearer token. The clinic is the session's active clinic, and the membership is re-checked on every request (cached for 60 s).

**One enforcement point, not per-route checks:**
1. `server/src/policy/policy.ts` holds a declarative table: `can(ctx, action, resource?) → allow | deny(reason)`. Examples:
   - `visit.create`: OWNER or DOCTOR.
   - `patient.history.read`: OWNER or DOCTOR, and either `record.clinicId === ctx.clinicId` or an active `SharingGrant(scope = FULL_HISTORY, grantee = ctx.clinicId)`.
   - `patient.messages.readText`: messaging consent GIVEN.
   - `clinic.members.manage`: OWNER.
   - `flag.read`: STAFF may see only DELIVERY_FAILED and OPT_OUT flags (**V1**).
2. `repo(ctx)`: a Prisma `$extends` client that **injects `clinicId`** into every `where` and `create` on tenant models, and throws if a tenant model is touched without a context. An ESLint `no-restricted-imports` rule forbids importing the raw `db` in `src/http/**`.
3. `systemRepo(reason)`: used only by the worker, the webhook processor and the sweeper, which must cross tenants (an inbound message is resolved by phone). PHI-affecting writes are audited with `actorType = SYSTEM`.
4. **Postgres RLS backstop (V1):** `clinic_id = current_setting('app.clinic_id')`, set with `SET LOCAL` inside the request transaction by the same extension. The system role has `BYPASSRLS`. The admin role has neither RLS bypass nor PHI columns.
5. **Authorization matrix tests (MVP):** a generated, table-driven test runs every route × role × same/other clinic × grant/no-grant and asserts allow or deny. A new route fails CI until it is added to the matrix.

**Keeping super admins away from PHI:**
- Platform admins are a **separate table and login**. They cannot hold a Membership or use the doctor app. Accepting an invite needs the invitee's own phone OTP.
- The admin API reads only **metadata views** (`v_clinic_summary`, `v_usage_daily`, `v_delivery_stats`, `v_template_status`) that contain no PHI columns. PHI columns are encrypted anyway, and the admin path has no decrypt capability. In **V1** the admin API becomes a separate Cloud Run service whose service account lacks `cloudkms.cryptoKeyVersions.useToDecrypt` on the PHI key, and whose DB role can only select from the views. Separation is then enforced by cryptography and database permissions, not only by code.
- **Break-glass (MVP):**
  1. The admin requests access with a reason and ticket reference, narrowed to one clinic and ideally one patient.
  2. Approval paths:
     - **Clinic-owner approval in the doctor app** (the default; a support case usually starts from the clinic).
     - **Second super admin** (V1, once the team has two).
     - **Emergency self-approval**, only for legal or safety reasons. It alerts every super admin and the clinic owner immediately.
  3. A WebAuthn step-up is required.
  4. Access is time-boxed to at most 60 minutes, served by a dedicated read-only break-glass viewer.
  5. Every read writes an `AuditLog` entry carrying `breakGlassId`, and the clinic owner gets a summary afterwards.

**Admin authentication (decision):**
- The admin console sits **behind Google Cloud IAP**, on Google Workspace accounts that **must use security keys or passkeys** (enforced in the Workspace policy).
- The app adds **WebAuthn step-up** for break-glass, template submission, clinic suspension and data-request processing.
- Sessions last 8 h, with a 30 min idle timeout.
- **Rejected:** *email + password + TOTP*: phishable, and we would have to build it. *IP allow-list*: brittle for a team on phones and home networks; IAP plus FIDO keys is stronger. Keep the allow-list as an optional Cloud Armor rule if a customer contract asks for it.

**Doctor authentication:**
- Phone OTP through the WhatsApp `otp` authentication template (MVP; today's code already supports it). SMS fallback through a DLT-registered Indian provider such as MSG91 or Exotel is V1, because DLT registration takes 1–2 weeks.
- Web session lasts 14 days. Mobile token lasts 30 days, sliding, with a biometric app lock (V1).
- The owner can see and revoke sessions and devices.
- Optional passkey login for doctors: **Later**.

---

## 7. Scheduler and messaging at scale

### 7.1 Decision: Postgres-based queue (pg-boss), outbox + inbox

- **pg-boss** runs inside `server/src/worker.ts` and provides queues, delayed jobs, retries with backoff, singleton keys and cron.
- **Rejected:** *node-cron on one instance*: no retries and no horizontal scale (F9). *BullMQ + Redis*: one more stateful service to run and secure, PHI in job payloads, and no transactional enqueue with our writes. *Graphile Worker*: also good, but pg-boss has richer scheduling, throttling and cron built in.

### 7.2 Flow
```
sweeper (every 30 s, pg_try_advisory_lock leader)
  SELECT ReminderGroup WHERE status=PENDING AND nextActionAt <= now() ORDER BY nextActionAt LIMIT 2000
  for each: same conditional-update logic as today's tick()  ── in ONE transaction:
      UPDATE group ... WHERE id=? AND remindersSent=?    (idempotent, exists today)
      INSERT Message(status=QUEUED, idempotencyKey=group:<id>:r<n>, class, expiresAt)
      pg-boss.send('wa.send', {messageId}, {singletonKey: messageId})
send worker (concurrency N, per-sender token bucket, per-recipient ≥6 s spacing)
  load Message → render template (packages/core) → WhatsApp API
  2xx → SENT + waMessageId | 429/5xx/network → retry 3× with backoff (≤10 min)
  4xx permanent / expired → FAILED/EXPIRED → Flag(DELIVERY_FAILED) to the clinic
webhook → verify signature → INSERT WebhookEvent → 200 → 'wa.inbound' job
  statuses → Message.status, pricing → UsageRecord;  messages → today's handleInbound()
```
- **Idempotency:**
  - Sweeper steps keep today's "update only if still in the state I read".
  - `Message.idempotencyKey` is unique, so a message can't be enqueued twice.
  - A send that times out is retried once. A duplicate reminder is less harmful than a missed one.
  - Plans and consent messages are never auto-retried after a timeout; the worker waits for the status webhook first.
- **Expiry:** a dose reminder not sent within 30 minutes of its time is marked EXPIRED and flagged, never sent late.
- **Index:** `ReminderGroup(status, nextActionAt)` turns the sweep into an index range scan (today it is a filtered scan over `DoseEvent`).
- **Morning peak:** about 12k reminders due at 08:00 for 20k patients. At the default 80 messages/second that takes about 2.5 minutes, which is acceptable. The load test (§13.5) proves it.

### 7.3 Time zones and quiet hours
- Store everything in UTC. Each `ClinicPatient.timezone` defaults to `Asia/Kolkata`. `packages/core/schedule.ts` computes slots with an IANA time-zone library instead of `setHours` and `process.env.TZ`, with tests for partners abroad (**Later**: international partner numbers).
- **Quiet hours** (per patient, default 22:00–07:00):
  - **The first dose reminder always goes at the doctor's time** (rule 1: the doctor chose it).
  - Repeats and partner checks are suppressed inside quiet hours.
  - Informational messages are deferred to 08:00.

### 7.4 Reminder policy (mechanism = architecture, numbers = product decision)
- **Grouping (MVP):** one `ReminderGroup` per clinic patient per time slot. One message lists the medicines due (up to 3 lines, then "+N more"), with buttons Taken all / Remind later. Per-medicine detail: **V1**, using a WhatsApp list message.
- **Configurable `ReminderPolicy`** (platform defaults, with clinic overrides inside limits): `repeatEveryMin`, `maxRepeats`, `partnerCheckAfterMin`, `maxPartnerChecks`, `missedAfterMin`, `ackOnConfirm`. Today's behaviour is roughly {15, 7, 15, 7, 120, true}.
- **Recommended pilot default, for the Feature Critic to decide:** {30, 1, 30, 1, 120, true}. It costs about one third as much (§14) and lowers the risk of being blocked.

### 7.5 Doctor alerts
- **Emergency flag (MVP):** an immediate web push to the PWA plus the `doctor_alert` WhatsApp template to the doctor's own number ("Rem: an urgent patient message is waiting at {{clinic}}. Open Rem."). Neither carries PHI. If nobody acknowledges within 15 min, it escalates to the clinic OWNER. The exact rules are a Feature Thinker decision. The patient has already been told to call 108.
- **V1:** native FCM/APNs push through Capacitor.

---

## 8. Infrastructure

### 8.1 Hosting — decision: Google Cloud, Mumbai (asia-south1)

| Need | Choice |
|---|---|
| API (HTTP + WebSocket STT relay) | **Cloud Run** `rem-api`: min 1 instance (2 in prod), concurrency 80, 60 min request timeout for WebSockets |
| Worker | **Cloud Run** `rem-worker`: min 1, CPU always allocated, no public ingress |
| Admin | Same API service in MVP (separate router and host); **V1** separate `rem-admin-api` service behind IAP with a restricted DB role |
| Web apps | Built SPAs served behind the global HTTPS load balancer with Cloud CDN. Same origin as `/api` for the doctor app (no CORS, simple cookies) |
| Database | **Cloud SQL for PostgreSQL**, **HA (regional) in prod from the pilot** (reminders matter for patient safety), point-in-time restore with 7 days of logs, 30 daily backups, cross-region backup copy to **asia-south2 (Delhi)**, so data stays in India |
| Object storage | Cloud Storage (asia-south1, CMEK): DPDP export files, consented corpus audio, tombstone exports, photos (**Later**). Records PDFs and voice notes are generated in memory and uploaded to Meta (as today), not stored |
| Edge | Cloud Armor (managed web-firewall rules, edge rate limits), managed TLS |
| Rejected | *AWS Mumbai*: equally capable but more operations work (ECS, ALB, RDS wiring); pick it only if the team already knows AWS. *Azure Central India*: same reasoning. *Indian clouds (E2E, Yotta)*: fewer managed services (no KMS/IAP equivalents). *Render/Railway/Fly*: no India-region managed Postgres or KMS posture suitable for health data |

### 8.2 Secrets and keys
- **Cloud KMS** key ring in asia-south1, with key `phi-kek` set to rotate automatically every 90 days. **Envelope encryption:** a 256-bit data key per purpose (contacts, clinical, messages) is generated, wrapped by KMS and stored in a `KeyRing` row. Unwrapped keys are cached in memory for 10 minutes. Ciphertext format: `v2.<keyId>.<iv>.<tag>.<ct>`. `v1.` (today's) stays readable, and a background job re-encrypts old rows. A raw `DATA_KEY` never appears in env again (fixes F7). The KMS key is restricted from destruction (two-person IAM, 30-day scheduled-destroy window).
- **HASH_KEY** (the HMAC for phone lookups) lives in Secret Manager and is loaded at boot. Rotation is possible because `phoneEnc` exists: decrypt, re-hash and swap, as a **V1** runbook.
- **Secret Manager** holds WhatsApp tokens (per-sender references), the app secret, the verify token, STT/TTS/LLM keys and Razorpay keys. **GitHub Actions authenticates with Workload Identity Federation**, so there are no long-lived JSON keys.
- **Crypto-shredding** (per-patient data keys, so that erasure also covers backups cryptographically): **Later**. See §9 for the MVP backup-erasure policy.

### 8.3 Environments
- **local**: docker compose (Postgres 16, a WhatsApp mock that is today's mock mode, a fake STT that replays text).
- **staging**: a separate GCP project, a separate WhatsApp account with a test number and the same templates, **synthetic data only**, deployed automatically from `main`.
- **prod**: a separate GCP project, deployed from release tags with manual approval.
- SQLite is dropped everywhere, so there is no dialect drift.

### 8.4 CI/CD
- **GitHub Actions on each pull request:** typecheck, ESLint, vitest (unit, plus API tests against a Postgres service container), template validation, the authorization matrix, Playwright end-to-end tests (mock WhatsApp, fake STT), gitleaks, `npm audit` (allow-list the known dev-only Prisma advisory and never run `--force`), and an OWASP ZAP baseline against staging nightly.
- **Deploy:** build the image, push to Artifact Registry (asia-south1), run `prisma migrate deploy` as a Cloud Run Job (expand-then-contract migrations only), then shift API traffic gradually (10% → 100% across revisions). The worker gets a rolling restart; the leader lock prevents a double sweep.
- **Mobile (V1):** Capacitor builds in GitHub Actions with Fastlane and signed artifacts. Live JS updates through Capgo or Appflow only for web content, within store policy. The server enforces a minimum app version (HTTP 426 below it).

### 8.5 Observability (no PHI in telemetry)
- **Logs:** pino JSON with a redaction list (`phone*`, `name*`, `text`, `body*`, `transcript*`, `items*`, `payload`), request IDs, and `maskPhone` only. Cloud Logging buckets are **located in asia-south1**, with 30-day retention for app logs.
- **Errors:** Cloud Error Reporting (stays in GCP). Frontend errors go to the same pipeline through a small `/v1/client-errors` endpoint with scrubbing. Rejected: *Sentry*: another foreign processor of stack traces that may include PHI.
- **Metrics (OpenTelemetry → Cloud Monitoring):** scheduler lag (age of the oldest due `ReminderGroup`), queue depth, send success/failure rate by error code, webhook processing lag, template statuses, sender quality and tier, STT error rate and latency, LLM latency/timeouts/cost, OTP failures, 5xx rate, database CPU and connections, backup success.
- **Alerts** (to the founder's phone through the Cloud Monitoring mobile app or PagerDuty's free tier):

| Alert | Threshold |
|---|---|
| Scheduler lag | > 3 min |
| Send failure rate | > 2% over 15 min |
| Expired reminders | > 0 |
| Webhook backlog | > 2 min |
| Template status | any → PAUSED/REJECTED/DISABLED |
| Sender quality | → YELLOW/RED |
| Messaging tier | drop |
| Uptime check | failing |
| Backup | failed |
| Emergency flag | not acknowledged within 30 min (operations visibility, count only) |

- **Push:** web push in MVP; FCM (Android, plus APNs through FCM for iOS) in V1. **Payloads carry no PHI**, only `{type, flagId}`. The app fetches details after authenticating.

---

## 9. Security and compliance controls

### 9.1 DPDP Act 2023 and DPDP Rules 2025 mapping
The Rules were notified on 13/14 Nov 2025 and phase in on **14 Nov 2026 and 14 May 2027**. Most obligations (security safeguards, notices, breach reporting) apply from May 2027, which is likely during V1, so we build to them now.

| Obligation | How Rem meets it | Release |
|---|---|---|
| Notice + consent (specific, informed, in the person's language) | `ConsentText` is versioned per language. The consent template names the clinic, the purpose, the partner role and the sharing scope. `ConsentRecord` is append-only (text version, channel, WhatsApp message ID, time). Nothing is sent before consent (today's consent-first flow is kept) | MVP |
| Purpose limitation | Purposes are enumerated (MESSAGING, SHARING, PARTNER_ROLE). Analytics use de-identified aggregates (`UsageRecord`, adherence counts) only. No marketing messages, ever | MVP |
| Withdrawal as easy as giving | STOP, "stop sharing" and "stop partner" WhatsApp commands (they exist today) write `ConsentRecord(WITHDRAWN)` and take effect immediately | MVP |
| Right to access | "send my records" PDF (exists) → logged as `DataRequest(ACCESS)` | MVP |
| Correction | A "change my language/name" WhatsApp request becomes `DataRequest(CORRECTION)` and a flag to the clinic | MVP intake, V1 automated |
| Erasure | A "delete my data" command, then a confirm button, then `DataRequest(ERASURE)`. Each affected clinic (the fiduciary) gets a legal-hold check, because clinic records may have to be kept under medical record rules. Then: erase the Contact and its messages, keep clinical records only where a legal hold applies (restricted, not processed for messaging), write an `ErasureTombstone`. **Backups:** PITR 7 days and daily backups 30 days, so erased data ages out within **35 days**. Tombstones are exported to object-locked storage and **re-applied automatically after any restore**. This is stated in the privacy notice. Crypto-shredding: Later | MVP (manual admin step) → V1 automated |
| Grievance redressal | A published grievance contact. `DataRequest(GRIEVANCE)` with an SLA timer (the Rules require a response within 90 days; target 15) | MVP |
| Nomination | Later |  |
| Retention | Daily pg-boss job:<br>• OTP codes: 24 h<br>• Expired sessions: +30 days<br>• Webhook payloads: 30 days<br>• Messages: 12 months (then keep only derived adherence counts)<br>• Visits, transcripts and items: the clinic's setting (default **3 years after the last visit**, matching medical-record practice), deleted on clinic offboarding after export<br>• Audit log: 3 years (no PHI)<br>• Security logs: ≥1 year (Rule 8(3))<br>Stated per category in the privacy notice | MVP |
| Security safeguards | Encryption in transit (TLS) and at rest (Cloud SQL disk encryption plus app-level envelope encryption for PHI fields), access control (§6), audit log, backups, monitoring, logs kept ≥1 year | MVP |
| Breach notification | Runbook:<br>1. Detect and contain.<br>2. Rem (as processor) notifies affected clinics within 24 h, as written in the DPA.<br>3. Preliminary notice to the Data Protection Board without delay; detailed report **within 72 h**.<br>4. Affected people are told on WhatsApp with the **pre-approved `security_notice` template** in their language.<br>An incident drill runs once per half-year | MVP (runbook + template), drill V1 |
| Processor contracts | DPA template for clinics. Sub-processor list: Google Cloud (India), Meta WhatsApp, Sarvam/Google STT, the LLM provider, Google TTS, FCM | MVP |
| Children | Patients under 18 are registered by the doctor with a guardian's number as the contact (verifiable parental consent through the guardian's WhatsApp). This needs a lawyer's review | V1 |

**Data residency stance:**
- All primary storage, backups, compute and logs stay **in India** (GCP Mumbai and Delhi), and STT goes to Sarvam in India.
- Unavoidable cross-border processors: Meta (WhatsApp delivery), the LLM provider (dictation text with phone numbers stripped; re-check regional options), and FCM/APNs (no PHI).
- DPDP allows cross-border transfer except to countries the government restricts. Rem tracks that list. There is no binding health-data localisation law today, but if Rem integrates with ABDM (**Later**), ABDM's India-storage rules apply.

### 9.2 Application security (OWASP-oriented)
- **Broken access control:** the policy layer, the tenant repo, authorization matrix tests, RLS (V1), and IDOR checks (button payloads already tie to the sender; keep that, extended to `ReminderGroup` IDs).
- **Authentication:** OTP limits (exist: 5 tries, 3 per 10 min per phone, 10 per hour per IP), no account enumeration (exists), opaque hashed tokens (exist), session revocation, admin FIDO keys.
- **Injection:** Prisma parameterized queries, zod on every input (exists), no raw SQL except reviewed views and RLS.
- **XSS:** React escaping, strict CSP (no inline scripts, `connect-src` limited to the API and STT WebSocket), Trusted Types in the admin app.
- **CSRF:** SameSite=Lax cookie plus the Origin check plus JSON-only bodies (all exist). Bearer tokens are immune.
- **SSRF:** the server fetches only fixed Meta, STT and LLM hosts (egress allow-list on Cloud Run through a VPC connector in V1).
- **Webhooks:** HMAC signature (exists), dedupe (exists, moves to `WebhookEvent.externalId`), an inbox so nothing is lost.
- **Rate limits:** per IP (edge), per phone (OTP), per user (`/visits` 120/h, `/parse` 300/h), per clinic (STT minutes and LLM calls per day, as cost guards), and per recipient (WhatsApp pair rate). Remove the webhook per-IP limit (F4).
- **Supply chain:** lockfile, Dependabot, `npm audit` in CI, Docker base image scanning, pinned GitHub Actions.
- **LLM-specific:** prompt injection in a transcript can't produce unvalidated values (transcript-backed validation) and can't reach patients (the no-LLM-text invariant).
- **PHI minimization on WhatsApp:**
  - The partner gets only the patient's first name, the medicine and the time (as today).
  - Reminders contain the clinic name, the medicines and the time, nothing diagnostic.
  - Patient free-text replies are never echoed back.
  - The records PDF goes only to the patient's own number (exists).
  - A "private reminders" option that leaves medicine names off the lock screen: **Later**.
- **PHI minimization in push and logs:** none in either (§8.5).
- **Pen test** by a third party before V1 general availability. A lightweight internal review before the pilot.

---

## 10. API surface

**Conventions:**
- `/api/v1/*` (today's `/api/*` stays as an alias until the client switches).
- JSON only, zod contracts in `packages/contracts`.
- Additive changes only within v1. Breaking changes go to `/v2`, and the server keeps the old version for at least 2 mobile release cycles.
- `X-Rem-App-Version` header; HTTP 426 below the minimum supported version.
- `Idempotency-Key` header on POSTs that send messages.

**Authentication modes:**
- **Web:** httpOnly, Secure, SameSite=Lax `rem_session` cookie (exists).
- **Mobile:** an opaque token in `Authorization: Bearer <token>` (stored hashed in `AuthSession`, `kind=MOBILE`, 30-day sliding expiry, bound to the device, revocable). It is kept in Keystore/Keychain. The server accepts either mode.
- **Rejected:** *JWT access + refresh tokens*: no instant revocation without a denylist, and we already have a session table.

| Group | Endpoints | Release |
|---|---|---|
| **Auth** | `POST /auth/otp/request` · `POST /auth/otp/verify` (`client: web/mobile` → cookie or token) · `POST /auth/logout` · `GET /auth/sessions` · `DELETE /auth/sessions/:id` · `POST /invites/:token/accept` | MVP |
| **Me** | `GET/PATCH /me` (name, language profile, dictionary) · `GET /me/memberships` · `POST /me/active-clinic` | MVP |
| **Clinic (owner)** | `GET/PATCH /clinic` · `GET /clinic/members` · `POST /clinic/invites` · `PATCH/DELETE /clinic/members/:id` · `GET /clinic/usage` · `GET /clinic/subscription` · `GET /clinic/audit` (own clinic's access log) · `POST /clinic/support-access/:breakGlassId/approve` · `GET /clinic/export` (V1) | MVP |
| **Dictation** | `POST /stt/token` → `WSS /stt/stream` · `POST /parse` · `GET /medicines/snapshot` (ETag, version) · `POST /dictionary/proposals` (V1) | MVP |
| **Visits** | `POST /visits` (confirm & send; server re-validation; idempotent) · `GET /visits/:id` · `POST /visits/:id/stop` (doctor discontinues a plan) · `POST /visits/:id/resend` | MVP |
| **Patients** | `GET /patients?query=` · `GET /patients/:id` · `PATCH /patients/:id` (language, partner, quiet hours) · `GET /patients/:id/history` (policy: own clinic or FULL_HISTORY grant) · `GET /patients/:id/messages` · `GET /patients/:id/adherence` · `POST /patients/:id/join-code` (QR) | MVP |
| **Dashboard & flags** | `GET /dashboard` · `GET /flags?status=` · `POST /flags/:id/acknowledge` · `POST /flags/:id/resolve` · `POST /flags/:id/notify-patient` (sends the fixed "Doctor has seen your message" template in the patient's language; never free text) | MVP (notify-patient V1) |
| **Follow-ups** | `GET /followups?date=` · `PATCH /followups/:id` | V1 |
| **Devices** | `POST /devices` (push token) · `DELETE /devices/:id` | MVP (web push) |
| **Data requests (clinic side)** | `GET /data-requests` · `POST /data-requests/:id/decision` (legal hold / proceed) | MVP |
| **Admin** (`admin.<domain>/admin/v1`, IAP + admin session) | `GET/POST /clinics` · `GET /clinics/:id` (metadata only) · `PATCH /clinics/:id` (status) · `GET /usage` · `GET/POST /plans`, `/subscriptions` · `GET /templates` · `POST /templates/sync` · `POST /templates/:id/submit` · `GET /whatsapp/senders` · `GET /ops/scheduler` · `GET /ops/deliveries` (aggregates) · `GET/POST /data-requests/:id/process` · `GET /audit` · `POST /break-glass` · `POST /break-glass/:id/approve` · `GET /break-glass/:id/patients/:pid` (audited viewer) · `GET/POST /admins` · `GET/POST /feature-flags` · medicines, brand aliases, dictionary proposals (V1) | MVP (medicines V1) |
| **Webhooks** | `GET/POST /webhook/whatsapp` (all senders; routed by `phone_number_id`) · `POST /webhook/razorpay` (V1) | MVP |
| **Health** | `GET /health` (liveness) · `GET /ready` (DB + queue) | MVP |
| **Dev-only** | `POST /api/dev/inbound`, `POST /api/dev/tick` (exist). Mounted only when `NODE_ENV !== 'production'` **and** `ENABLE_DEV_ROUTES=true`, excluded from the prod build. A CI test asserts 404 under prod config | MVP |

---

## 11. Migration path from today's code (209 tests green at every step)

No real patient data exists ("nothing has been sent to a real phone"), so the database is **re-baselined, not migrated**. That removes the riskiest part of the work.

| Step | What | Keeps tests green by |
|---|---|---|
| 0 | Tag `phase2-sqlite`. Add GitHub Actions running the existing `npm test` and `typecheck` | Baseline |
| 1 | npm workspaces. `git mv` `src/lib`, `src/data`, `src/types.ts` and `src/engine-guards.ts` → `packages/core`, leaving **re-export shims** at the old paths. The server tsconfig imports `@rem/core` | Shims mean no import changes at first. Then update imports and delete the shims |
| 2 | Move the engine, state, speech and demo into `packages/dictation`, and the UI into `apps/doctor`. Vitest workspace config collects tests from all packages | Same test files, new paths |
| 3 | **Postgres:** provider → `postgresql`, `@prisma/adapter-pg` in place of better-sqlite3, docker compose, a fresh baseline migration, string statuses → enums. `global-setup.ts` creates a throwaway schema per run instead of `test.db`. Bind `0.0.0.0` | Server tests run unchanged against Postgres. Fix any SQLite-only behaviour (case-sensitivity, JSON filters) |
| 4 | Config and crypto: Secret Manager/KMS loader, `v2` ciphertext with key ID, `v1` still decrypts. Encrypt `Patient.name`, `Visit.items` and outbound message text | Crypto unit tests for v1/v2 round-trips |
| 5 | **Tenancy:** add Clinic, User (renamed from Doctor), Membership, Invite, Contact, ClinicPatient, WhatsAppThread. A backfill script (for dev fixtures, and as a safety net) creates one Clinic per Doctor with an OWNER membership and splits Patient into Contact + ClinicPatient per clinic seen in its visits. SharingGrant(patient, doctor) → (contact, clinic, CLINIC_RECORDS). Add `clinicId` to Visit, DoseEvent, Message and Flag | Test fixtures updated through one helper. Existing assertions keep their meaning |
| 6 | **Policy layer:** `req.ctx`, `can()`, `repo(ctx)`, the ESLint rule, AuditLog writes. Replace `DOCTOR_PHONES` with invites, keeping a `BOOTSTRAP_OWNER_PHONE` for the very first login in dev. Add the authorization matrix test | Existing "doctor A can't read doctor B" tests become matrix rows |
| 7 | **Consent per clinic** (fixes F5): `ConsentText`/`ConsentRecord`, a new-clinic consent request, two grant scopes | Update the two existing consent tests. Add a test that a new clinic gets no automatic grant |
| 8 | **Server-side LLM:** `server/src/llm/parse.ts` + `POST /v1/parse`. The engine's `parseChunk` calls `io.parse`. Delete `VITE_LLM_*`, `llmConfig.ts`'s browser key and `dangerouslyAllowBrowser` | `llmValidate.test.ts` unchanged (pure). New API tests with a mocked SDK |
| 9 | **Messaging pipeline:** template registry and redesign, an outbox (`Message` extended), pg-boss worker, `WebhookEvent` inbox, `ReminderGroup` grouping, `ReminderPolicy`, quiet hours, time-zone-aware schedule. `deliver()` becomes `enqueue()`. `tick()` becomes the sweeper (same conditional-update logic) | Scheduler tests run with the worker in "inline" mode (process the queue synchronously in tests). Expectations change only where grouping intentionally changes message counts, each change reviewed |
| 10 | **STT:** `SpeechSource` interface. `StreamingSttSource` + WebSocket relay + Sarvam/Google adapters + VAD + noise meter, behind a feature flag. Web Speech stays the fallback | Engine tests are unaffected (text-level). New adapter contract tests with recorded provider frames |
| 11 | **apps/admin** (MVP screens) and GCP deploy (Terraform), staging then prod | Playwright end-to-end tests added |
| 12 | Capacitor shells, FCM, native TTS, secure storage (V1) | Maestro smoke tests on Android |

---

## 12. Phased roadmap

### 12.1 MVP: first paid pilot (~5 doctors, ~500 patients)

| Milestone | Contents | Developer-weeks |
|---|---|---|
| M0 Foundations | Steps 0–4: workspaces, Postgres, CI, KMS crypto, logging with redaction, GCP staging (Terraform) | 3 |
| M1 Tenancy & trust | Steps 5–7: clinics, roles (OWNER and DOCTOR), invites, policy layer, audit log, consent per clinic, grants, break-glass (owner-approved) | 4 |
| M2 Messaging | Step 9 + template redesign (**start in week 1**: it is on the critical path), multi-sender schema, QR join, quality/tier webhooks, doctor alerts | 4 |
| M3 Speech & parse | Steps 8 + 10, provider bake-off, corpus v1 (200 utterances) | 3 |
| M4 Doctor web/PWA | Responsive app per the Designer's screens: dictation, patient list and detail, dashboard and flags inbox, clinic settings and members, usage page, PWA install, web push | 5 |
| M5 Admin console (minimal) | IAP, clinics (create, invite, suspend), template status and submit, WhatsApp health, scheduler and delivery stats, audit viewer, break-glass, data-request queue, PILOT subscription rows | 2.5 |
| M6 Compliance & operations | Retention jobs, DPDP WhatsApp commands, tombstones, a backup restore drill, alerts and runbooks (scheduler lag, template paused, breach), DPA and privacy notice support | 2 |
| M7 Hardening | End-to-end suite, scheduler load test, real-number smoke tests on staging, internal security review, pilot runbook | 2.5 |
| **Total** | | **≈ 26 (range 22–32)**: about 13–15 weeks with 2 full-stack developers, about 6–7 months with 1 |

**Order of work:**
1. Week 1: template redesign (to unblock Meta submission), plus M0.
2. Then M1, before any real data exists.
3. M2 and M3 in parallel (two developers).
4. M4 as the Designer's screens land.
5. M5–M7.

### 12.2 V1 (~3 months after the pilot, ≈ 25 developer-weeks)
- Capacitor Android + FCM: 3
- iOS: 2
- STAFF role and multi-doctor clinic polish: 2
- Patient voice replies: 2
- Razorpay subscriptions, plans and usage invoices with GST: 3
- MedicineMaster DB, brand aliases (including native script) and dictionary-proposal moderation: 2.5
- RLS plus the separate admin deployment without KMS decrypt: 2
- Follow-ups / light appointments: 2
- SMS OTP fallback (DLT): 1
- Clinic-owned WhatsApp numbers through Embedded Signup: 3
- Clinic reports and analytics: 1.5
- Pen-test fixes and automated DPDP flows: 1.5

### 12.3 Later
Crypto-shredding with per-patient keys · IVR or voice calls for patients who can't read · photo uploads · ABDM (ABHA, HPR/HFR, consent manager) integration · offline dictation · TMS-based UI translation (`TranslationString`) · multi-region disaster recovery · "private" reminders · international partner numbers · EMR/HIS integrations · self-hosted Indic STT if STT cost dominates · doctor passkeys · appointment booking.

### 12.4 Owner dependencies (what blocks what)

| Dependency | Blocks | Lead time (estimate) | When |
|---|---|---|---|
| Meta Business verification + number (INR billing) | Any real send, template submission, messaging tier | 1–3 weeks, often longer if documents mismatch | **Start now** |
| Legal review of consent text, privacy notice and DPA (DPDP lawyer) | Template submission (consent wording), pilot | 2–3 weeks | Now |
| Native-speaker review of templates in hi/te/ta/kn | Template submission | 1–2 weeks | After the template redesign (week 2) |
| Template approval (~50 templates) | Pilot | Days to 2 weeks, with rejections | Weeks 3–5 |
| Hosting decision = GCP (recommended) + billing account + domain | Staging, HTTPS webhook | 1 day | Week 1 |
| Sarvam + Google Cloud STT accounts and DPAs | Bake-off | 1 week | Week 1–2 |
| Pilot doctors' medicine and brand list + 5–10 test dictations each (corpus) | Parser coverage, bake-off | 2 weeks | Weeks 1–3 |
| Named person watching flags, with an emergency plan (currentTask item 21) | Pilot go-live | — | Before the pilot |
| Apple ($99/yr) and Google Play ($25) developer accounts, company KYC for Razorpay, DLT registration | V1 | 1–3 weeks each | During the pilot |

### 12.5 Main risks

| Risk | Impact | Mitigation |
|---|---|---|
| Templates rejected or recategorized (F1) | No pilot | Typed templates with real fixed text, the plan-ready + View-plan pattern, CI validation against Meta's rules, early submission, keep names stable |
| Shared-number quality collapses (patients block an unknown "Rem") | Reminders stop for **every** clinic | QR join, clinic name first, capped repeats, easy STOP, quality alerts, warm standby number, per-clinic numbers in V1 |
| WhatsApp cost explosion from repeat policy and per-medicine reminders (F2/F3) | Unit economics break | Grouping + `ReminderPolicy` + per-clinic usage metering + plan limits |
| STT accuracy for code-mixed speech and drug names | Doctors abandon voice | Bake-off on our corpus, two providers, fuzzy matcher, risky pairs always asked, read-back (rules 2 and 3 as the safety net), doctor dictionary |
| Missed or late reminders (scheduler failure) | Patient harm, lost trust | Outbox, leader lock, retries, expiry plus a flag, lag alerts, load test, HA database |
| Super admin or staff access to PHI | DPDP breach, loss of trust | Separate admin app, metadata views, break-glass with audit, separation by cryptography and DB role in V1, authorization matrix tests |
| DPDP misclassification (fiduciary vs processor), consent text | Regulatory exposure | Legal review before templates. Build to the May 2027 obligations now |
| LLM cost or residency | Margin, compliance | Server-only, invoked only when needed, per-clinic caps, PHI stripping, the owner's model choice informed by the evaluation |
| Vendor risk (Sarvam is a startup; Meta policy changes) | Outage, forced rework | Adapters with live fallbacks. The bot stays task-specific (Meta's AI-chatbot ban) |
| Small team running operations | Slow incident response | Managed services, runbooks, phone alerts, staging that mirrors prod |

---

## 13. Testing strategy

1. **Unit (packages/core, dictation):** keep all 209 existing tests. Add property-based tests for the time-zone-aware `schedule` (any time zone, any slot gives exactly N doses per day). Add template rendering tests (every template × language within Meta limits, extending the existing 20-character button test), `validateLlmOutput` invariants and reminder grouping.
2. **API (supertest + real Postgres in CI):** every route's happy path, validation and 422 refusal of non-green cards. The **authorization matrix** (route × role × clinic × grant). Consent and grant flows per clinic. Break-glass expiry. Audit rows written for each PHI read.
3. **Contract tests:** recorded Meta webhook fixtures (text, interactive, button, audio, statuses with pricing, template-status updates, quality updates, error payloads) and recorded STT provider streams, so an adapter regression fails without network calls.
4. **End-to-end (Playwright):** the doctor PWA against staging-like compose (mock WhatsApp = today's mock mode, fake STT replaying corpus text). Flows: login, Ramesh dictation, read-back, confirm, consent, plan, reminder, Taken, dashboard. Plus a second clinic's consent flow, STOP, "delete my data". Admin: break-glass request, approve, view, expire.
5. **Scheduler load test:** seed 20k patients × 2–4 slots and fire the 08:00 peak (~12k groups) with the WhatsApp mock throttled to 80 messages/second and random 429/5xx. Assert p95 time from due to sent < 3 min, zero duplicates (unique idempotency keys), zero lost (every group ends SENT, EXPIRED or FAILED with a flag), and correct behaviour after the worker is killed mid-run. Run k6 for API routes (`/visits`, `/parse`, the STT WebSocket with 50 concurrent doctors).
6. **Speech regression corpus:**
   - **Size:** 200 utterances for the MVP, 500 for V1.
   - **Coverage:** 5 languages plus code-mixing, accents, noise levels, risky sound-alike pairs, numbers and units.
   - **Source:** recorded by pilot doctors and voice actors with **synthetic patients** only.
   - **Gold data:** gold transcripts and gold parsed items for each utterance.
   - **Nightly job:** STT word and character error rate per provider and language, medicine-name accuracy after the fuzzy match, field exact-match after parsing (rules only, and rules + LLM), and **"invented values" = 0 as a hard gate** (rule 3). Text-level cases also feed `src/regression/dictation.test.ts`.
   - **Gating:** prompt, model, STT or matcher changes can merge only if the gates hold.
7. **WhatsApp sandbox:** a staging account with a Meta test number and up to 5 verified team phones. A daily scheduled smoke test sends consent → plan → reminder to team phones (synthetic patient) and checks delivery status webhooks. Templates are submitted in staging first.
8. **Security:** ZAP baseline nightly, gitleaks, dependency audit, a manual IDOR checklist per release, and a third-party pen test before V1 general availability.
9. **Mobile (V1):** Maestro flows on real Android devices (mic permission, background/foreground, push tap → flag) and iOS before store submission.

---

## 14. Cost model (monthly, **every figure an estimate to re-check**)

### 14.1 Inputs (sources were checked on 2026-11-27, but must be re-checked)
- **WhatsApp India (per delivered message):**
  - Utility, authentication and (since 1 Oct 2026) service messages: about **₹0.115–0.145**. Sources disagree; take it from Meta's INR rate card.
  - Marketing: about ₹0.86–1.09 (Rem should never send marketing).
  - The first 1,000 service messages per number per month are free.
  - Volume tiers lower utility and authentication rates at high volume.
- **STT:** Sarvam about ₹30 per audio hour (≈₹0.49/min pay-as-you-go). Google STT V2 about $0.016/min (≈₹1.36/min).
- **LLM** (current default `claude-opus-5-5`, $4 / $20 per million input/output tokens; thinking can't be turned off, effort low): about 1.8k input tokens (system prompt cacheable) + 0.3–1k output tokens including thinking, so **≈ $0.01–0.03 per call**, and about 1.3 calls per visit. For comparison, `claude-haiku-5-5` ($0.10 / $0.50) would be about $0.0005–0.001 per call. The model choice is the owner's decision, after the corpus evaluation.
- **TTS (Google, Indic voices):** about $4–16 per million characters depending on the voice tier (re-check). A voice-note plan is about 800 characters.
- **Usage assumptions:** about 1.4 visits per active patient per month. About 2 minutes of *speech* per visit (with VAD). 2 reminder time slots per patient per day.

### 14.2 WhatsApp messages per active patient per month

| Policy | Messages per patient per month | Cost per patient per month |
|---|---|---|
| **As built:** per medicine per time, 15-min repeats up to 2 h, partner checks every 15 min, acknowledgement replies | ~360–400 | **₹45–60** |
| **Recommended:** grouped per slot, 1 repeat at +30 min, 1 partner check, acknowledgement on confirm | ~120–135 | **₹15–20** |
| **Lean:** grouped, 1 repeat, no acknowledgement messages | ~85 | **₹10–12** |

### 14.3 Totals

| Item | Pilot: 5 doctors / 500 patients (~700 visits/month) | Scale: 200 doctors / 20k patients (~28k visits/month) |
|---|---|---|
| WhatsApp (recommended policy) | ₹7.5k–10k (as built: ₹22k–30k) | ₹3–4 lakh, before volume discounts (as built: ₹9–12 lakh) |
| Hosting (Cloud Run ×2, Cloud SQL HA, storage, KMS, logging, LB/Armor) | ₹10k–20k ($120–235) | ₹70k–1.3 lakh ($800–1,500) |
| STT (Sarvam → Google range) | ₹0.7k–2k | ₹28k–76k (+₹5–10k for V1 patient voice replies) |
| LLM parse (Opus 5.5, low effort) | ₹1k–2.5k | ₹35k–95k (Haiku 5.5: ~₹2k–3k) |
| TTS voice notes | ₹0.2k–1k | ₹8k–30k |
| Tools (Workspace for admins, uptime/paging, domain) | ₹2k–4k | ₹5k–10k |
| **Total** | **≈ ₹22k–40k / month** (≈ $260–470) | **≈ ₹4.5–7.5 lakh / month** (≈ $5.3k–8.8k) |

**What this means for the business:** at scale, cost is about **₹2.3k–3.8k per doctor per month**, and **WhatsApp is 50–70% of it**. It grows with *active patients*, not doctors. Pricing should therefore be per active patient, or include a message allowance with usage passed through. `UsageRecord` metering from MVP makes either model possible. Under today's repeat policy, the same scale would cost ₹10.5–15.5 lakh/month, so the reminder policy (§7.4) is the single biggest cost lever.

---

*Sources consulted for time-sensitive facts (re-check before use):*
- Meta WhatsApp pricing docs (per-message pricing, the 1 Oct 2026 service/utility change, INR billing deadline)
- Meta messaging-limits docs (portfolio-level limits since 7 Oct 2025)
- Third-party India rate summaries (AiSensy, Cashify/FPJ)
- Sarvam API pricing page and changelog
- Google Cloud STT pricing pages
- Capacitor speech-recognition plugin docs and community reports on Android WebView
- TechCrunch and others on Meta's general-purpose AI chatbot ban (15 Jan 2026)
- Law-firm summaries of the DPDP Rules 2025 (Khaitan, AZB, SCC Online)
- Anthropic model pricing (Claude API reference, cached 2026-11-03)
