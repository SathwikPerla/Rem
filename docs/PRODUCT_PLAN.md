# Rem — Product plan: doctor app + website, patient WhatsApp bot, super admin

**Date:** 2026-11-27 · **Status:** plan only, nothing built yet · **Base:** current code on `main` (Phase 1 + Phase 2, 209 tests)

**How this was made:** five planning agents worked from the code and docs:
- a Feature Thinker, a Designer and an Architect wrote the plans;
- a Feature Critic and a Design Critic attacked them;
- every code claim the critics made was re-checked against the repo.

This file holds the final decisions. The full working papers are in [planning/](planning/README.md). Where they disagree with this file, this file wins.

**Tags:** **MVP** = needed for the first pilot · **V1** = about 3 months after the pilot · **Later**.

---

## Contents
1. [The plan on one page](#1-the-plan-on-one-page)
2. [Fix first: bugs in today's code](#2-fix-first-bugs-in-todays-code)
3. [Who uses Rem: roles and what each can see](#3-who-uses-rem-roles-and-what-each-can-see)
4. [Doctor app and website](#4-doctor-app-and-website)
5. [Patient WhatsApp bot](#5-patient-whatsapp-bot)
6. [Accountability partner](#6-accountability-partner)
7. [Super admin console](#7-super-admin-console)
8. [End-to-end flows](#8-end-to-end-flows)
9. [Safety, privacy and compliance](#9-safety-privacy-and-compliance)
10. [Design system](#10-design-system)
11. [Technical architecture](#11-technical-architecture)
12. [Roadmap and effort](#12-roadmap-and-effort)
13. [What the owner must do](#13-what-the-owner-must-do)
14. [Decisions that need the owner's sign-off](#14-decisions-that-need-the-owners-sign-off)
15. [Costs and pricing](#15-costs-and-pricing)
16. [Risks](#16-risks)
17. [Pilot success metrics](#17-pilot-success-metrics)

---

## 1. The plan on one page

**What Rem becomes:** four surfaces on one backend.

| Surface | Who | What it is | MVP form |
|---|---|---|---|
| **Doctor app** | Doctor (admin of their clinic) | Phone-first: prescribe by voice in the consult, react to urgent patient messages anywhere | Installable web app (PWA) on Android Chrome |
| **Doctor website** | Doctor and front desk | The same app at desk size: prescribe with a headset, review patients, run the clinic | Same codebase as the app, at a desktop breakpoint |
| **Patient WhatsApp bot** | Patients and their partners | Consent, plan, reminders, Taken buttons, questions to the doctor, records, privacy controls, all in the patient's language. No app, no account | One shared Rem WhatsApp number |
| **Super admin console** | The Rem team | Onboard and verify doctors, run clinics, watch WhatsApp and system health, and track safety — **with no access to patient data** | Separate small web app on `admin.` subdomain |

**The 20 decisions that shape everything:**

| # | Decision | Why |
|---|---|---|
| 1 | **Pilot size: 2 doctors, ≤200 patients.** MVP is sized for that, not for 200 doctors. | The three plans together were 45–55 dev-weeks. Cut to **~20 dev-weeks**. |
| 2 | **The clinic is the tenant.** A solo doctor owns a one-doctor clinic. MVP: one doctor per clinic plus a **front-desk lite** login. Multi-doctor clinics in V1. | Adding tenancy later means migrating every row. In Indian OPDs the receptionist captures phone numbers. |
| 3 | **A phone can hold up to 3 patients** (shared family phone). Consent, sharing and language belong to the **person**, not the phone. | Today a second family member is silently merged into the first person's record. |
| 4 | **Sharing goes to a clinic, and names the doctor.** A new clinic never gets history automatically. Cross-clinic history and "hide from Dr X" come in V1. | Rule 4. Covering doctors need access. Today's code auto-grants history to any new doctor. |
| 5 | **Consent per clinic, per patient.** Buttons: **I agree · No · 🔊 Listen**, with a "Wrong number?" follow-up after No. One consent text, **frozen in week 1**. | Consent is on the Meta, legal and translation critical path. Every change restarts all three reviews. |
| 6 | **Recorded opt-in before the first message:** either the patient scans a per-visit QR code on the doctor's phone, or the doctor ticks "Patient agreed to get WhatsApp messages". | WhatsApp policy. Also catches wrong numbers while the patient is still in the room. |
| 7 | **Reminders are grouped per time slot:** one message at the doctor's time, one repeat at +30 min, partner check at +45, marked missed **silently** at +120. Quiet hours 22:00–07:00. *Changes the spec (owner sign-off).* | Today one patient on 3 medicines can get 45 messages in a morning. Meta now charges for every message, and patient blocks hurt every clinic on the shared number. |
| 8 | **Emergency check runs first for every sender in every state.** The 108 line always comes first, followed by an honest "clinic is closed" line at night. | Today an un-consented or STOPped patient who types "chest pain" gets **silence**. |
| 9 | **Voice confirm accepts only "confirm" / "confirm and send".** Then a **10-second undo held on the server**, which the doctor can cancel by voice. | "Theek hai" and "haan bhejo" are everyday OPD chatter ("send the next one in"). |
| 10 | **Two kinds of doctor stop:** "Doctor stopped this medicine" vs "Reminders only — your medicines are not changed". Plus "pause until a date" and a silent "deceased" stop. | "Stopped your medicine reminders" can be read as "stop your medicine". |
| 11 | **Every prescription can be sent.** Rem supports weekly, alternate-day and every-N-hours schedules. SOS, as-needed and tapers become "listed, not reminded" items. | Today these block Confirm, so doctors delete them and the patient gets an incomplete plan. |
| 12 | **WhatsApp templates are rebuilt to Meta's rules:** fixed text, small variables, no emoji in buttons, 7 patient templates in the pilot's languages only. First engineering task. | All of today's templates are `Rem · {{1}} · Rem` and will likely be rejected. |
| 13 | **No LLM text ever reaches a patient.** The LLM moves to the server and runs only when the rule parser leaves unknowns. | Rule 1, Meta's AI-chatbot policy, and today's browser-exposed API key. |
| 14 | **App technology: one React codebase.** MVP = responsive web + installable PWA using Chrome's speech recognition, plus a typed-first mode. V1 = Android app (Capacitor) with server speech-to-text. | Reuses 100% of today's UI. Speech in a wrapped app needs server STT, which is 3 weeks the pilot does not need. |
| 15 | **Week-2 speech gate:** run 50–100 real pilot dictations through Chrome speech. If accuracy fails, switch to Google Cloud STT (non-streaming, ~1 week). | Decide speech on evidence, not guesses. |
| 16 | **Super admins never see patient data in MVP.** The console reads only counts and metadata. Break-glass access comes in V1, approved by the clinic owner or a second admin. | DPDP Act and rule 4. |
| 17 | **Hosting: Google Cloud, Mumbai.** Cloud Run + Cloud SQL Postgres + Secret Manager. Scheduler stays node-cron on one worker, with an outbox and a webhook inbox. pg-boss, HA and KMS come in V1. | Data stays in India. Enough for 200 patients. |
| 18 | **Patient name, medicines and outbound message text get encrypted** (today they are plaintext). | Medicines plus a name are health data. |
| 19 | **One shared Rem WhatsApp number.** Clinic-owned numbers come Later, and only if a paying clinic asks. | One Meta verification, templates approved once. |
| 20 | **Reprice before charging.** Meta has charged for in-window messages since 1 Oct 2026, so WhatsApp alone costs about ₹14–20 per active patient per month. | The earlier pricing idea (₹1,499 for 100 patients, ₹10 overage) loses money. |

---

## 2. Fix first: bugs in today's code

All of these were found by the agents and re-verified in the code. **Fix them in Sprint 0, before any real phone gets a message.**

| # | Bug | Where | Fix |
|---|---|---|---|
| F1 | **Emergency messages get silence:**<br>• unknown numbers are dropped;<br>• any patient whose consent isn't `given` (pending, declined, after STOP) is dropped before the emergency check runs;<br>• the voice-note reply has no 108 line;<br>• the emergency reply puts "Please ask Dr X" before the 108 line. | [server/inbound.ts:49](../server/inbound.ts#L49), [:103](../server/inbound.ts#L103), [:105](../server/inbound.ts#L105), [:114-119](../server/inbound.ts#L114-L119) | Run the emergency/self-harm classifier **before** sender lookup and any consent gate. 108 line first. Every media reply carries the 108 line. One test per state. |
| F2 | **One doctor sees another doctor's plans:**<br>• `/patients/:id/messages` returns every outbound message for the patient, unencrypted, to any doctor with one visit;<br>• the 409 response leaks another doctor's patient name (`existingName`);<br>• a new doctor's visit auto-creates a sharing grant. | [server/routes.ts:148-161](../server/routes.ts#L148-L161), [:69-71](../server/routes.ts#L69-L71), [:80-81](../server/routes.ts#L80-L81) | Scope by clinic through a tenant-scoped repository. No cross-clinic name reveal. No auto-grant. Add the test "doctor B cannot see doctor A's plan text". |
| F3 | START sets consent from the *count of sharing grants*. A patient who sent "stop sharing", then STOP, then START is stuck in `pending` forever. STOP also **deletes** pending doses, so START restarts nothing. | [server/inbound.ts:83-101](../server/inbound.ts#L83-L101) | Restore consent from the consent record. STOP **pauses** doses, and START regenerates the remaining doses from now. |
| F4 | Every template is `Rem · {{1}} · Rem`, with the whole message in one variable (likely rejected). The non-English reminder "samples" are actually the Taken button label. | [docs/WHATSAPP_TEMPLATES.md](WHATSAPP_TEMPLATES.md), `server/messaging.ts` | Template redesign (§5.6). |
| F5 | Voice confirm accepts "theek hai" / "thik hai", and partner and discard confirms accept bare "yes / ok / haan". | [src/engine.ts:195](../src/engine.ts#L195), `engine.ts` `confirm_partner` / `YES_RE` | Decision 9. |
| F6 | One reminder per **medicine**, repeated every 15 min until 2 h, plus a partner check every 15 min. One flag per missed dose. | `server/scheduler.ts` | Grouped slots, the new cadence and streak flags (§5.3). |
| F7 | The partner is messaged without ever agreeing. | `server/plan.ts` partner intro | Partner opt-in flow (§6). |
| F8 | The webhook has a 600/min per-IP limit and processes events fire-and-forget after the 200, so events are lost at peak or on a crash. | `server/webhook.ts` | Store each event in an inbox table, return 200, then process in the worker. Remove the per-IP limit (the signature check guards it). |
| F9 | Patient name, `Visit.items` and outbound message text are stored in plaintext. | `schema.prisma`, `messaging.ts` | Encrypt (decision 18). |
| F10 | The LLM key can sit in the browser (`VITE_LLM_API_KEY`, `dangerouslyAllowBrowser`). | `src/lib/llm.ts` | `POST /api/parse` on the server. |
| F11 | Weekly, SOS, PRN and every-N-hours schedules always turn the card red, so the doctor deletes them. | [src/lib/parser.ts:281](../src/lib/parser.ts#L281), `src/lib/item.ts` | Decision 11. |
| F12 | The overdose rule fires on any `\d+ tablets`, so "I took 2 tablets" is an emergency. Over-wide medical words cause P1 floods. | [src/lib/bot.ts:98](../src/lib/bot.ts#L98) | Precision pass on ~300 labelled messages before go-live. Overdose needs a count ≥3 plus "by mistake / extra / all / together". Otherwise P1, still with the 108 line. |
| F13 | Dev routes are gated only by `NODE_ENV`. The server binds 127.0.0.1 (breaks in a container). | `server/app.ts`, `server/index.ts` | Mount dev routes only with `ENABLE_DEV_ROUTES=true` and add a CI test that they return 404 in prod. Bind `0.0.0.0`. |
| F14 | A second visit doesn't retire the first visit's pending doses of the same medicine (duplicate reminders). | `server/plan.ts` | Supersede within the same clinic only, **and the read-back must say "Replaces: Amlodipine 5 mg from 12 Oct"** (rule 2). |

---

## 3. Who uses Rem: roles and what each can see

### 3.1 Roles

| Role | Who | Release | Can do |
|---|---|---|---|
| **Clinic owner (doctor)** | Doctor who created the clinic | MVP | Everything clinical, plus clinic settings, front-desk logins, clinic audit view, usage |
| **Doctor** | Other doctors in the clinic | V1 | Prescribe, see clinic patients within the patient's sharing, handle flags |
| **Front desk (lite)** | Receptionist | MVP lite, V1 full | Add today's patients (name, phone, language, partner), see delivery failures and wrong numbers. **Never sees medicines, adherence or messages.** |
| **Patient** | WhatsApp only, no account | MVP | Consent, sharing, language, partner, records, STOP, erasure |
| **Partner** | Family member who confirms doses | MVP | Confirms doses they are asked about; can stop at any time |
| **Guardian** | Phone holder for a child or dependent | MVP wording, V1 full flow | Acts for the patient. Consent says "for {name}" |
| **Rem platform admin** | Founder / CTO | MVP | Full console, no patient data |
| **Rem ops / support** | Rem staff | MVP (same person) | Verification, template status, delivery health, P0 safety board. No patient data |
| **Rem DPO / grievance officer** | Named person | MVP (founder) | DPDP requests and breach workflow. Triggers actions, never reads health data |
| Billing, Content reviewer | Rem staff | V1 | Plans and invoices; medicine list and translations (code review in MVP) |

### 3.2 Data tiers (who sees what)

| Tier | Contents | Who sees it |
|---|---|---|
| **T0 Identity** | Name, last 4 digits of phone, language, consent and sharing status, partner named yes/no, next follow-up | Everyone in a clinic linked to the patient, including front desk |
| **T1 Own plans** | Plans **this clinic** confirmed | That clinic's doctors, always (their own record) |
| **T2 Own activity** | Doses and adherence for this clinic's plans, replies, message thread | That clinic's doctors, **while the patient shares with the clinic** |
| **T2 Full history** | Other clinics' plans | **V1**, only with an explicit extra "yes" from the patient |
| **Directed messages** | "Message my doctor" texts, emergencies | The clinic they are sent to, even without sharing. Auto-classified questions are forwarded after a revoke only if the patient taps "Send to Dr X" |

Rem staff see no tier in MVP.

---

## 4. Doctor app and website

**One responsive app.** The phone is the primary prescribing device: it is always with the doctor, and it sits closer to the doctor's voice than a laptop mic. The website has full prescribing parity (desk + headset), but its main job is review and running the clinic.

### 4.1 Navigation

**Mobile (bottom bar):** `Today · Patients · ( MIC ) · Inbox · More` — the raised centre mic starts a new prescription from anywhere. Inbox shows a red count only for urgent items.

**Website (left sidebar):** `Today · New prescription · Patients · Inbox · Clinic (owner) · Settings · Help`. Top bar: clinic name, patient search (`/`), inbox bell, **Lock**. Shortcuts: `N` new Rx, `/` search, `M` mic. **There is no shortcut for Confirm.**

**Today's prototype maps like this:**
- Prescription tab → New Rx
- Alerts → Inbox
- History → Patients
- Dictionary → Settings
- Dashboard → Today
- The simulated phone becomes "Preview patient's WhatsApp" (and Practice mode)
- Demo clock and Simulate move into Practice mode

### 4.2 Features

| Area | Feature | How it works | Release |
|---|---|---|---|
| **Account** | Sign-up by invite | Phone → WhatsApp OTP → name. Creates an unverified doctor and a clinic. Pilot needs an invite from Rem (replaces the `DOCTOR_PHONES` env list). | MVP |
| | Verification | Registration number, council, year and certificate photo. Rem ops checks it by hand against the NMC/state register within 1 working day. | MVP |
| | Sandbox | Until verified, plans go only to the doctor's own number plus up to 3 OTP-verified test numbers. Banner: "Sandbox". | MVP |
| | Onboarding | Clinic name, phone, address, **OPD hours per weekday** (required: used for the honest "clinic closed" line and escalation), languages offered, default dose times, mic test, push permission, then **a test plan sent to the doctor's own WhatsApp**. | MVP |
| | Security | WhatsApp OTP login. Web session 12 h plus a PIN idle lock; PWA 30 days plus a PIN lock after 5 min in background. "Log out everywhere". Biometric lock in V1 (native app). | MVP |
| **Prescribing** | Pick patient | From the front desk's **Today list** (one tap), search, or "new patient …" by voice/typing. | MVP |
| | Voice prescription | Today's engine: dictate → cards (green CLEAR / amber CHECK / amber CHOOSE / red NEEDS INPUT) → "done" → read-back → corrections → confirm. The server rebuilds every card and refuses anything that isn't green (exists). | MVP (exists) |
| | **Typed-first mode** | For doctors who won't use voice: type medicine letters, dose chips, "1-0-1" pattern buttons, duration chips → same cards and read-back. | MVP |
| | Schedules | Daily slots (exists), plus weekly (day of week), alternate days and every N hours (the first dose time is asked, never guessed). SOS / as-needed / taper → **"listed, not reminded"**, read back as "Paracetamol 650, only when needed, no reminders". Every plan ends with "Rem reminds you only about the medicines listed here." | MVP |
| | Look-alike medicines | Card shows both names in Tall Man letters (metFORMIN / metOPROLOL), stacked vertically, equal weight, nothing pre-selected. A voice answer must be the **full name** ("first one", "yes" are refused). The read-back repeats "Metoprolol, not Metformin". | MVP |
| | Unclear values | Yellow field with "Heard unclearly. Is 5 mg right?" and three ways out: **Yes, keep** / **Say again** / **Type**. After two unclear voice tries: "Please type it." A dose that fails the plausibility check must be **re-typed or re-said**; a one-tap keep is not allowed. | MVP |
| | Read-back & confirm sheet | Opens only when every card is green, and Confirm unlocks only after every item has been shown. It shows recipient, last 4 digits, language, partner, "Replaces …" lines, and a **Preview patient's WhatsApp** button. Voice confirm only on this sheet, only "confirm" / "confirm and send", only after the read-back finished or was paused. | MVP |
| | Show to patient | Full-screen "Is this your number?" (in the patient's script + English) with big digits. Correct / Wrong. | MVP |
| | Scan to connect | Optional per-visit QR on the doctor's screen after Confirm. The patient scans it → WhatsApp opens with `JOIN <code>` → language list → I agree. Proves the number and records the patient's own opt-in. | MVP |
| | Opt-in tick | If the patient didn't scan: required tick "Patient agreed to get WhatsApp messages from Rem", once per patient. | MVP |
| | 10 s undo | After Confirm: "Sending to Ramesh, number ending 3210, in 10 seconds", with Undo by tap or voice ("cancel / undo / ruko / stop"). The hold lives on the server, so a killed app can't double-send or lose the undo. | MVP |
| | Consent live status | "Waiting for Ramesh to tap I agree…" turns green on consent. "Not on WhatsApp" shows while the patient is still in the room. | MVP |
| | Repeat last prescription | Loads **this clinic's** last plan as cards with durations restarting today. Read-back mandatory. | MVP |
| | Change dose or time | A change = new version of the plan, which supersedes the old one (read-back lists "Replaces …"). Patient gets a plan update. | MVP |
| | Stop / pause | Per medicine or all. Options:<br>• **Doctor stopped this medicine**: "Dr X has stopped Amlodipine 5 mg."<br>• **Reminders only**: "Reminders for Amlodipine have stopped. Your medicines are not changed. Ask Dr X before changing any medicine."<br>• **Pause until {date}** (hospital stay): the doctor is asked "Resume or stop?" on that date.<br>• **Deceased**: nothing sent, partner link ends silently, follow-ups and flags closed.<br>Optional reason, never shown to the patient. | MVP |
| | Favourites ("BP starter") | Saved sets loaded only when the doctor asks. Rem never offers them unprompted. | V1 |
| | Native-script dictation (hi/te/ta/kn) | Comes with server STT returning romanized output, or a transliteration table. | V1 |
| **Patients** | List & search | By name or last 4 digits. Filters: Active · Waiting for consent · Open flags (more in V1). | MVP |
| | Patient detail | Header: name, masked phone (revealing it is logged), language, consent and sharing chips, partner status. Tabs: **Plan · Doses (7-day strip ✓ P L ✗) · Visits · Messages**. Hidden data says why: "Ramesh hasn't shared this with Sharma Clinic." | MVP |
| | Shared phone | When a new name arrives on a known phone: "Same person (spelling)" or "Different person on this phone" (max 3). | MVP |
| | Change phone | A fresh consent request goes to the new number. The old number is never messaged. | MVP |
| | Recycled number check | No message from the number for more than 90 days → re-ask "Is this still {name}'s number?" before any plan. | MVP |
| **Inbox** | Needs-action queue | Priorities and their labels:<br>• **Urgent (P0)**: emergency, self-harm<br>• **Questions (P1)**: questions, directed messages, voice notes<br>• **Missed (P2)**: missed-dose streaks only, never single misses<br>• **Admin (P3)**: delivery failed, wrong number, declined, no response<br>Urgent shows a **full-screen interstitial** until acknowledged ("I'm on it"), then resolved with an outcome (Called patient / Sent quick reply / Asked to visit / Already handled / No action / Other). Urgent can never be bulk-closed. | MVP |
| | Quick replies | Pre-translated, reviewed: "I have seen your message" · "Please call the clinic on {phone}" · "Please come to the clinic (today)" · "If this is an emergency, call 108 now". Session-only (the window is open because the patient wrote); after 24 h the doctor sees "Call instead". Free-text replies only in V1, only in the patient's script, never machine-translated. | MVP |
| | Call | `tel:` link for the patient and the partner, then an outcome prompt. | MVP |
| | Away mode | Away dates plus a delegate number (clinic phone or covering doctor) that gets urgent alerts with no patient data. The bot says "Dr X is away until 5 Dec. For urgent problems call {clinic phone} or 108." | MVP |
| **Today** | Dashboard | Urgent banner · Needs you (not-sent drafts, waiting for consent over 24 h, delivery failed) · today's numbers (sent, missed, questions) · sent today. Web adds "patients to watch". | MVP |
| | Follow-ups due | List of follow-up dates: today, this week, overdue. | V1 |
| | Daily digest (counts only) | 08:00 WhatsApp or email. | V1 |
| **Clinic & settings** | Clinic settings (web) | Name, phone, address, OPD hours, languages, default times. | MVP |
| | Front-desk logins | Owner invites by phone. T0 rights only. | MVP |
| | Personal dictionary | Stored on the server per doctor. "Help improve Rem's medicine list (anonymous)" defaults to **OFF**. | MVP |
| | Practice mode | Today's simulator (demo clock, Simulate menu) for training and sales. | MVP |
| | Team (multi-doctor), billing, export, clinic access log, quiet-hours setting | | V1 |
| | Printed plan in the patient's language; printed prescription | | V1 / Later |

### 4.3 Mobile vs web split

| Only on phone | Both | Only on web |
|---|---|---|
| Push alerts, PIN/biometric lock, camera upload | Prescribe (voice/typed), Today, Patients, Inbox, onboarding, dictionary | Clinic settings, QR poster printing (V1), front-desk management, team, billing, export, audit log |

---

## 5. Patient WhatsApp bot

### 5.1 Principles
1. **Safety check first** on every incoming message from anyone, in every state.
2. **Buttons first, numbers second, keywords third.** Anything that expects an answer has ≤3 buttons or a list of ≤10 rows.
3. **Every outgoing text is a fixed, human-reviewed string** in the person's set language (rule 5). No LLM text, no machine translation, no fallback to another language.
4. **Never advises.** Never says "take it now", "skip", "double", "stop" or "it's fine". Medicine changes come only from the doctor (rule 1).
5. Whatever a human must see becomes a flag, and the bot tells the patient it did, **honestly**: at night it says the clinic is closed.
6. Not a chat partner: no reply to "ok", "thanks" or 🙏 when nothing is pending.
7. Every message names the patient (shared phones), the doctor and the clinic.

### 5.2 Entry points

| Entry | Behaviour | Release |
|---|---|---|
| Patient scans the per-visit QR (`JOIN <code>`) | Language list (each option in its own script) → consent → plan follows | MVP |
| Doctor confirms, patient didn't scan | `consent_request` template. Nudge once at 24 h → admin flag at 72 h "check number" → held plan expires at 7 days | MVP |
| Known patient says "Hi" | Reminder pending → resend it with buttons. Otherwise → main menu | MVP |
| Reply to a reminder | Button, text ("ho gaya", "వేసుకున్నాను"…) or a 👍 reaction | MVP |
| Unknown number | Safety check. Emergency words → 108 reply. Otherwise one fixed notice per 30 days, in the script they wrote in plus English: "This is Rem, a reminder service used by clinics…". Text not stored | MVP |
| Poster check-in at the front desk | Scan a clinic poster before the consult | V1 |

### 5.3 Reminders

| Rule | MVP behaviour |
|---|---|
| Grouping | One message per **clinic + patient + time slot**: "8:30 PM — Ramesh, time for: Metformin 500 mg, 1 tablet, after dinner · Amlodipine 5 mg, 1 tablet". Buttons **Taken** / **Remind later**. "Tap Taken after you take all of them." |
| Medicine names | "Brand (generic) strength" when the doctor said a brand, e.g. "Glycomet (Metformin) 500 mg", because pharmacies substitute brands. Native-script transliteration in brackets: V1. |
| Cadence | First reminder at T (the doctor's time) → one repeat at T+30 → missed at T+120, **silently** (no "missed" message to the patient). "Remind later" moves the repeat to now+30, once, and the reply names the exact time ("I'll remind you at 8:45 PM"). |
| Partner | One check at T+45 (opted-in partner only). |
| Quiet hours | 22:00–07:00: the first reminder still goes at the doctor's time; no repeats, no partner checks; informational messages wait until 08:00. Bedtime (22:00) doses therefore never repeat; the doctor's help says so. |
| Late "Taken" | Accepted until the next dose of that medicine or 12 h. Counts as taken, marked late. |
| Bare "ok" / "yes" | Not counted as taken (rule 3). The bot replies "Did you take your 8:30 PM medicines?" [Taken] [Not yet]. 👍 still counts as taken (the spec lists it). |
| "Didn't take" | "Noted." Status skipped. No advice. |
| Routines (walk) | One reminder with a Done button. No repeats, never flagged. |
| Follow-up | 09:00 the day before. |
| Streak flag | 3 consecutive missed slots → one Missed (P2) flag, only while the patient shares. The other streak rules and the patient check-in come in V1. |
| Course complete | "Your plan from Dr X is complete" if the window is open; otherwise skipped. |
| Delivery failure | One retry → Admin flag. After 3 days of failures → "unreachable": reminders paused until the next message from the patient. |
| Outage | Late reminders are sent up to T+60 showing the original time; after that marked undelivered, with **one** batched admin flag per clinic per incident. |
| V1 | A "persistent" option the doctor picks for serious conditions (T, +15, +30, +60; partner +15, +45). Patient "My day" meal times (moves "after breakfast" doses only, never clock times). Pause 1/3/7 days. Course-ending notice. |

### 5.4 Main menu (9 rows, WhatsApp list message, row titles ≤24 characters)
Shown on "menu", "0", a greeting with nothing pending, or after one "I didn't understand".

| # | Row | Does |
|---|---|---|
| 1 | Today's medicines | Today's slots: ✅ taken · ⏳ due · ❌ missed |
| 2 | My plan | Resends the full plan and the voice note |
| 3 | Message my doctor | The next text becomes a Question flag → "I have sent this to Dr X. If this is an emergency, call 108." (+ "clinic is closed, opens 9:00" out of hours). Several clinics → "Which doctor?" |
| 4 | My records | Records PDF in their language (exists) |
| 5 | Who can see my history | Per clinic: sharing on/off → stop or share |
| 6 | My helper | Partner name and status, Remove |
| 7 | Language | 5 options, each in its own script; confirmation sent in the new language |
| 8 | Stop reminders | Explains ("your medicines are not changed"), then confirms = STOP |
| 9 | Help & privacy | How the buttons work, privacy notice, grievance officer contact, clinic phone and hours, **Delete my data** |

Before consent, only the consent buttons, Language, Help and STOP work (and the safety check always does).

### 5.5 Intents and edge cases (decided)

| Situation | Bot behaviour | Clinic sees |
|---|---|---|
| **Emergency / overdose** (any sender, any state) | 108 line **first** → "I have sent this to Dr X" → out of hours: "Sharma Clinic is closed now and opens at 9:00. If this is an emergency, call 108 now." Never rate limited; every follow-up message repeats the 108 line. | Urgent (P0) |
| **Self-harm** | Tele-MANAS 14416 + 108 lines, then the same as above | Urgent (P0) |
| **Medical question** | "Please ask Dr X. I have told the doctor." (+ hours line). Never an answer. | Question (P1) |
| **Voice note** | "I can't listen to voice messages yet. Please tap a button or type. **If this is an emergency, call 108 now.**" | Question (P1) "voice note received — please call" (no audio in MVP; playable audio + speech-to-text in V1) |
| Image / sticker / contact / location | One fixed "I can't use this yet" reply (stickers ignored when nothing is pending). Images are not stored. | — |
| Forwarded message | Never treated as consent, a command or Taken. The safety check still runs. | — |
| Shared phone (2–3 patients) | Each message starts with the name. Ambiguous free text → name buttons ("Who took it?"). STOP stops everyone on the phone; erasure is per person. | — |
| Patient of 2 clinics | Separate consent and reminder groups per clinic. Questions → "Which doctor?". Emergencies → every clinic with an active plan. | Per clinic |
| Course ended | "taken" → "No medicine is due. Your plan from Dr X ended on 12 Dec." Questions within 90 days → Question flag; after 90 days → "Please contact {clinic} on {phone}" (owner sign-off). Emergencies → 108 always. | Question (≤90 days) |
| Unexpected language | Classifier understands all 5 languages; replies stay in the set language. After 3 messages in another script, a language change is offered once. | — |
| Wrong patient name / wrong medicine | Name: "Type your correct name" → updated. Medicine: "Only Dr X can change your plan. I have told the doctor." | Admin / Question |
| Abusive messages | One neutral reply ("I can only help with medicine reminders"), then a 24 h mute of free text. Safety check and reminders continue. | — (V1) |
| Stale button tap | "This was already noted ✅" or "This reminder has closed." Never changes state. | — |
| Taps on another person's buttons | Rejected (exists: each button is tied to the sender's number and profile) | — |
| STOP / START | STOP: all clinics, the reminders' doses paused (kept), with the confirmation "Your medicines are not changed". START: consent restored from the consent record, remaining doses regenerated, the reply lists what restarted. | Admin notice |
| Delete my data | "Whose data?" if the phone is shared → explains what's deleted → [Delete] [Cancel] → 48 h cancel window → done within 7 days (manually by the DPO in MVP). The clinic chooses whether to keep its own prescription record; the bot says "your doctor may keep their prescription record". | Admin notice |

Keyword lists for every intent in all 5 languages are in [planning/01-features.md §3.4–3.5](planning/01-features.md). They need native-speaker sign-off.

### 5.6 WhatsApp templates (rebuilt — first engineering task)

**Rules:**
- Fixed text in the patient's language, with small variables: first name, doctor, clinic, time, a medicine line ≤60 chars, a count.
- No variable at the start or end of a body.
- No line breaks inside variables (so medicines are joined with " · ").
- **No emoji in button titles**: with emoji the Telugu (22) and Tamil (21) "Remind later" buttons go over the 20-character limit, and today's code silently clips them.
- The length test checks the final button title and **fails the build** instead of clipping.
- One template per purpose. Delete the generic "notice" wrapper.

**MVP set (only in the pilot's languages):**

| Template | Buttons | Notes |
|---|---|---|
| `consent_request` | I agree · No · Listen | Names doctor + clinic + "for {name}"; no medicines (safe if the number is wrong) |
| `plan_ready` | View plan | When the window is closed; the full plan follows as session messages after the tap |
| `dose_reminder` | Taken · Remind later | Also used for the repeat |
| `partner_invite` | I agree · No | Sent only after the patient approves the partner |
| `partner_check` | Yes, taken · Not yet | Only that clinic's medicines |
| `followup_reminder` | — | Day before at 09:00 |
| `plan_update` | View | Fixed text: "Dr {doctor} ({clinic}) has made a change to your medicine reminders. Please read it before changing how you take any medicine." The exact change (stopped vs reminders-only vs new time) follows in-session |
| `doctor_alert` (English, to the doctor) | — | "Rem: an urgent patient message is waiting at {clinic}. Open Rem." No patient data |
| `otp` (authentication, English) | Copy code | Doctor login |

**Session-only in MVP:** course complete, streak check-in (V1), quick replies, menu replies, sharing/language confirmations, partner approval (asked right after the patient's "I agree").

**V1:** backup templates, `security_notice` (pre-approved breach notice), `dose_reminder_voice` (with a Listen button for patients who cannot read), more languages.

**Consent text (freeze week 1, then lawyer + native-speaker review):**
> Dr {doctor} ({clinic}) wants to send medicine reminders **for {name}** to this number using Rem. If you agree, Dr {doctor} will see whether the medicines were taken and what you reply here. Anyone using this phone will see these messages. Send STOP any time. Privacy: {link}
> [I agree] [No] [Listen]

After "No": "Is this the wrong number?" [Wrong number] [It's me] → wrong number locks that number for this clinic and name, and raises an Admin flag.

### 5.7 Patients who cannot read
- Every plan is followed by a **voice note** in their language (TTS, ≤90 s), whose first line teaches the buttons: "After you take your medicine, press the first button."
- Consent always has **Listen**.
- Buttons never change order (positive action first).
- Emoji cues on dose lines: 🌅☀️🌤️🌆🌙🛏️ for the time of day, 🍽️➡️💊 / 💊➡️🍽️ for food, 💊💊 for the count.
- A printed half-page **patient leaflet** per language (what Rem is, the number to save, STOP, clinic phone).
- The doctor marks "Reads: No" on the patient. V1 adds a 🔊 Listen button on reminders and pre-recorded clips; IVR is Later.

---

## 6. Accountability partner

| Step | Behaviour | Release |
|---|---|---|
| Added | By the doctor ("companion mode on, partner Lakshmi, 91234…"), for serious conditions | MVP |
| Patient approves | After the patient's "I agree": "Dr X suggested Lakshmi (…6780) as your helper. She will see the medicine name and time if you don't confirm a dose." [Allow] [Don't allow]. **Also required whenever a partner is added or changed later.** | MVP |
| Partner opts in | `partner_invite` in the partner's language: "Ramesh (patient of Dr X) has asked Rem to message you if he does not confirm a dose. You will only see the medicine name and time." [I agree] [No]. No checks until "I agree". | MVP |
| Active | One check at T+45: "Has Ramesh taken his 8:30 PM medicines (Metformin 500 mg · Amlodipine 5 mg)?" [Yes, taken] [Not yet]. Yes → taken (by partner), reminders stop for both. Only medicines from the clinic that added the partner. | MVP |
| Sees | First name, and the medicine + time for the slot they are asked about. **Never**: diagnosis, adherence %, history, records, the patient's messages | MVP |
| Stops | Partner sends STOP, or the patient removes them (menu 6). Neutral messages to both; pending checks cancelled | MVP |
| Partner of several patients | Every check names the patient; ambiguous text → name buttons (max 5 patients) | MVP |
| Emergency alert to partner | **Not in MVP.** V1 only with all of: a separate patient opt-in (default No); disclosure in the partner invite; a confirm step after the 108 reply ("Shall I ask Lakshmi to check on you?", auto-yes after 5 min with no reply); a measured false-positive rate. Owner + lawyer decide. | V1 |

---

## 7. Super admin console

Separate app at `admin.<domain>`, behind Google IAP with Workspace accounts that must use security keys. Desktop only, with a `PRODUCTION` / `STAGING` badge always visible.

**MVP (small):**

| Screen | What it does |
|---|---|
| **Overview / health** | Scheduler lag (oldest due-but-unsent reminder; alert at >2 min), reminders sent vs due per hour, delivery failure rate by error code (alert at >2%/h), webhook errors, OTP success, WhatsApp number quality rating and messaging tier |
| **Clinics** | Create a clinic and send the owner invite. List with status (pilot / active / suspended). **Suspend** default: block new plans and keep running reminders (stopping someone's reminders mid-course is a harm). Suspend for cause = admin + neutral patient message |
| **Verification queue** | Submitted doctors with details and certificate → checklist against the NMC/state register → Verify / Reject with reason. Certificate image deleted 90 days after the decision |
| **Templates** | Template × language matrix: approved / pending / rejected / paused (from Meta webhooks). A language is offered to doctors only when all its MVP templates are approved. Submission is done by hand in WhatsApp Manager |
| **Safety board** | Count and age of unacknowledged Urgent flags per clinic, after-hours yes/no. **No text, names or phones.** Breach of the SLA → Rem on-call calls the clinic phone |
| **Audit log** | Read-only, append-only: logins, chart opens, phone reveals, consent and sharing changes, console actions |
| **Feature flags / global pause** | Rows in a table (per-clinic toggles, kill switches) |

**Runbooks instead of screens in MVP:** DPDP requests (access, correction, erasure, grievance), breach response (72 h notice), backups and restore drill.

**V1:**
- Break-glass access (reason, ≤60 min, read-only, every view logged, approved by the clinic owner or a second admin; the owner is notified)
- Masked support sessions approved by the clinic owner (no silent impersonation, ever)
- DPDP request queue UI
- Billing (plans, GST invoices, Razorpay, dunning)
- Usage and cost per clinic
- Medicine master + brand map editor with pharmacist review
- Dictionary proposals (pairs taught by ≥3 doctors, no doctor or patient ids)
- Translation string review status
- Announcements to doctors
- Aggregated analytics (cells under 10 hidden)
- Staff roles split (Ops / Content / Billing / DPO)

**Later:** template submission from the console via the Graph API, per-clinic WhatsApp numbers, ABDM doctor registry auto-verification.

---

## 8. End-to-end flows

**(a) New doctor → first reminder**
1. Rem ops creates the clinic in the console → the doctor gets an invite.
2. The doctor logs in by WhatsApp OTP → enters registration details → state *submitted*.
3. Clinic setup (including OPD hours) → mic test → push permission.
4. Practice: dictates a plan for themselves → read-back → confirm → their own WhatsApp gets consent → I agree → plan + voice note → test reminder → Taken → the dashboard shows it.
5. Rem ops verifies against the NMC register → the sandbox banner disappears.
6. The front desk adds "Ramesh, 98765 43210, Telugu" to Today's list. The doctor taps him → dictates → "done" → read-back → "Show to patient" (number confirmed) → patient scans Scan-to-connect → language → I agree → the doctor says "confirm" → 10 s countdown → sent.
7. The plan arrives in Telugu with a voice note; the patient is asked to approve the partner, then the partner gets an invite.
8. 20:30: grouped reminder → patient taps వేసుకున్నాను → "Noted ✅" → the doctor sees ✓.

**(b) A day with no reply:**
- 08:00 reminder → 08:30 repeat → 08:45 partner check → Lakshmi taps "Yes, taken" → done (confirmed by partner).
- If nobody answers, it is marked missed at 10:00 with no message.
- After three misses in a row → Missed flag for the doctor → the doctor calls → resolves with an outcome.

**(c) Chest pain at 2 AM**
1. The patient types "seene mein dard ho raha hai".
2. Within 60 s, in his language: "If this is an emergency, call 108 now." → "I have sent your message to Dr Sharma. Sharma Clinic is closed now and will see it when it opens at 9:00."
3. Urgent flag → if the doctor's after-hours alerts are ON (default ON for the owner): push + `doctor_alert` WhatsApp (no patient data) → re-alert at 5 and 10 min. If they're OFF, the full-screen interstitial shows at opening time.
4. During clinic hours: no acknowledgement at 15 min → owner / delegate; at 30 min → Rem on-call calls the clinic phone.
5. The doctor taps "I'm on it" (escalation stops) → calls → resolves with an outcome. If the patient is admitted, "Pause until…".

**(d) Patient stops sharing:** "stop sharing" → [Yes] → "Sharma Clinic can no longer see whether you took your medicines or your messages. Your reminders continue. If you message your doctor through Rem, the doctor will see that message." The clinic sees a "Not sharing" chip; streak flags stop; directed and emergency messages still arrive.

**(e) New clinic for the same patient:** a fresh consent naming the new clinic → I agree → that clinic sees **only its own** plans. Seeing other clinics' plans (V1) needs a separate explicit yes.

**(f) Delete my data:** see §5.5. After 48 h, messages, doses, flag texts, transcripts, partner link and contact data are deleted. A tombstone (keyed phone hash) is kept 60 days so a backup restore can re-apply the erasure.

**(g) Template paused by Meta:**
- The console turns red → messages inside the window still go as session messages.
- Outside the window they are held, with **one** batched admin flag per clinic.
- **Never sent in another language.** A missing consent template disables that language for new patients.

**(h) Doctor on leave:** away mode → urgent alerts go to the delegate number; the bot names the clinic phone and 108.

---

## 9. Safety, privacy and compliance

**Product rules stay absolute** (see [SPEC.md §1](SPEC.md)). The plan adds:
- **Rule 1:** the bot only restates the doctor's plan; every patient string comes from the reviewed string table (asserted in tests); the look-alike class hint is curated, neutral and doctor-only.
- **Rule 2:** the read-back lists replaced courses; the server-held 10 s undo; voice confirm only on the sheet with explicit phrases.
- **Rule 3:** bare "ok" ≠ taken; first dose time for "every 8 hours" is asked; the LLM never fills a value not in the transcript (validation exists — keep it).
- **Rule 4:** grants per clinic, never automatic; the partner needs patient approval; after a revoke, questions are forwarded only when the patient taps "Send".
- **Rule 5:** a language is offered only when its templates are approved; never a fallback language.

**Urgent (P0) SLA (one rule, used by every surface):**
- Immediate push + `doctor_alert` WhatsApp to the doctor (or the away delegate).
- Re-alert at 5 and 10 min.
- At 15 min, the owner and all doctors are alerted.
- At 30 min during clinic hours, the named Rem on-call person calls the clinic phone.
- After hours with alerts ON: re-alerts only. With alerts OFF: interstitial at opening.
- The patient is always told 108 plus the honest clinic-hours line.

**Before go-live (non-negotiable):**
- a named on-call person;
- a one-page **pilot safety agreement** signed by each clinic (who gets urgent alerts in and out of hours, Rem's on-call phone, a monthly drill);
- a classifier precision pass on ~300 labelled messages;
- a pharmacist sign-off of the look-alike pairs on the pilot doctors' medicine list.

**Consent records:** each consent stores the person, clinic, purpose, consent text version and language, method (button tap + WhatsApp message id / QR / doctor tick), time, and later changes.

**Retention (lawyer to sign off):**

| Data | Keep |
|---|---|
| Confirmed plans | 3 years after the last plan at that clinic |
| Dose events | 1 year after the course ends, then monthly counts only |
| Dictation transcript | 90 days, with phone numbers removed (the read-back text is stored with the plan) |
| Dictation audio | Never written to disk |
| Inbound messages, flag texts, doctor notes | 1 year after the course ends |
| Outbound message text | 90 days (per-message metadata 1 year; aggregated usage 8 years for GST) |
| Consent records | Relationship + 3 years |
| Audit log | 3 years |
| Consent never answered | Phone and held plan deleted at 30 days |
| Erasure tombstone | 60 days |
| Backups | 35 days (stated in the privacy notice) |
| OTP codes | 24 h |

**Data protection basics:**
- Health data is encrypted at rest: phones, names, medicines, transcripts, messages.
- Logs carry no patient data (redaction list, masked phones).
- Push notifications and lock-screen previews carry no names.
- Admins have no decrypt path.
- Hosting is in India.
- The LLM call receives only the dictation segment (phone numbers and the patient header are stripped) and is listed as a sub-processor.
- Chrome speech (Google) is disclosed in the clinic's data processing agreement until V1 moves to server STT.

---

## 10. Design system

The current look carries over (slate neutrals, emerald brand, amber/rose status, white cards). Details: [planning/02-design.md §8–9](planning/02-design.md).

- **Status = icon + word + colour, never colour alone:** ✓ CLEAR (emerald), ? CHECK (amber), ↔ CHOOSE (amber), ⛔ NEEDS INPUT (rose), 🚨 URGENT (solid rose-700, white text).
- **Primary colour moves to emerald-700** (today's emerald-600 fails contrast for button text). slate-400 is never used for text.
- **Typography:** system fonts in the app, Noto Sans for Indic scripts with taller line-height (Telugu/Tamil/Kannada). Numbers as digits, tabular for phone numbers.
- **Touch:** targets ≥48dp, everything for prescribing in the bottom 40% of the screen, one-handed. The phone can lie on the desk while dictating (one tap to start, no holding).
- **Accessibility:** WCAG 2.2 AA; TalkBack/NVDA labels on every control; large-text safe.
- **Performance:** fast on a ₹8,000 Android phone with patchy 4G: cached app shell, no images on hot paths.
- **Offline:** the doctor's draft stays on the device; **nothing is ever sent offline**. No patient data is cached at rest in the PWA (that comes with secure storage in the V1 native app).
- **Shared clinic PCs:** 12 h session, PIN idle lock, Lock button in the top bar.
- **Usability bar:** Rem adds **≤45 s per patient** on top of the doctor's normal flow (90 s for a ≤5-item plan from mic start to confirm, including dictation).
- **Design deliverables for front-end:** tokens as Tailwind v4 `@theme`, component specs (mic button states, card states, chips, sheets, toasts, urgent interstitial), screen specs per breakpoint, WhatsApp message scripts per language with a phone-mock preview.

---

## 11. Technical architecture

### 11.1 Shape

```
apps/doctor  (React 19 + Vite + Tailwind; web + PWA; Capacitor Android in V1)
apps/admin   (React + Vite; admin.<domain>; IAP)
packages/core (pure TS shared by server and apps: parser, fuzzy, normalize, item, schedule, i18n, bot, templates, llmValidate)
server/      (Express 5 API + worker; Prisma; Postgres)
```
- MVP does only the `packages/core` extraction (with re-export shims, so the 209 tests stay green). The rest of the monorepo split (`packages/dictation`, `contracts`, mobile bearer tokens, `/v1`) happens in V1, when the Capacitor app needs it.
- Doctor web uses the httpOnly cookie session (exists). The Capacitor app (V1) uses opaque bearer tokens in the same session table, so they can be revoked instantly.

### 11.2 Data model changes (re-baseline on Postgres before any real data exists)

| Model | Purpose | Release |
|---|---|---|
| `Clinic` | Tenant: name, phone, address, OPD hours, languages, status | MVP |
| `User` (replaces `Doctor` as the login) + `Membership(role: OWNER / FRONT_DESK; DOCTOR in V1)` + `Invite` | Accounts and roles; replaces `DOCTOR_PHONES` | MVP |
| `Contact` | The phone: STOP, 24 h window per sender, erasure | MVP |
| `Profile` | The **person** (≤3 per Contact): name (encrypted), **language** | MVP |
| `ClinicPatient` | Clinic × Profile (unique), partner, quiet hours, reads yes/no | MVP |
| `ConsentText` + `ConsentRecord` | Versioned text; append-only records **per Profile × Clinic × purpose** | MVP |
| `SharingGrant` | Profile × Clinic, scope OWN (FULL in V1) | MVP |
| `Visit` | + `clinicId`, version, `supersedesId`, `readbackText`, encrypted items | MVP |
| `ReminderGroup` | Clinic × Profile × slot = one message cycle | MVP |
| `DoseEvent` | Statuses: pending, taken, taken_late, skipped, missed, paused, superseded, cancelled | MVP |
| `Flag` | + priority P0–P3, kind (emergency, self_harm, question, directed, voice, streak, delivery, wrong_number, declined…), acknowledged, assignee, outcome | MVP |
| `Message` | Outbox + log: idempotency key, encrypted text, status, cost category | MVP |
| `WebhookEvent` | Inbox: stored before the 200 | MVP |
| `WhatsAppSender`, `MessageTemplate` | One sender row (multi-sender ready); template status mirror | MVP |
| `AuditLog` | Append-only (hash chain in V1) | MVP |
| `UsageRecord`, `DataRequest`, `ErasureTombstone`, `FeatureFlag`, `DeviceToken` (web push) | Metering, DPDP, flags, push | MVP |
| `BreakGlassGrant`, `Plan` / `Subscription`, `MedicineMaster` / `BrandAlias` / `DictionaryProposal`, `FollowUp` | | V1 |

The full Prisma sketch is in [planning/03-architecture.md §5.3](planning/03-architecture.md). **Apply the critic's fixes:** add Profile, move consent/grants/language to Profile, and add the missing statuses and plan versioning.

### 11.3 Authorization
- **One policy layer:**
  - `can(ctx, action, resource)`;
  - a **tenant-scoped Prisma client** that injects `clinicId` into every query;
  - an ESLint rule that forbids route files from importing the raw `db`.
- **Authorization-matrix test:** every route × role × same/other clinic × grant/no-grant → allow or deny. A new route fails CI until it's in the matrix. This is the real guard against bug F2.
- **Postgres row-level security** as a backstop in V1.

### 11.4 Messaging pipeline (MVP)
- **node-cron, one worker instance:** an overlap guard, `SELECT … FOR UPDATE SKIP LOCKED`, and today's idempotent conditional updates.
- **Outbox:** every message is written as a row (with an idempotency key) before sending, then retried with backoff on 429/5xx. Plans and consent are not auto-retried after a timeout.
- **Webhook inbox:** verify the signature → store → 200 → process in the worker.
- Per-sender rate limiting; ≥6 s spacing per recipient.
- All times are stored in UTC; slots are computed per patient time zone (default Asia/Kolkata) with an IANA library, replacing `process.env.TZ` and `setHours`.
- pg-boss + leader lock when a second worker is needed (V1).

### 11.5 Speech and parsing
- **MVP:**
  - Chrome Web Speech (Android Chrome + desktop) plus typed-first mode.
  - The rule parser runs on the device.
  - The LLM runs on the server only, when the rules leave unknown or ambiguous segments (8 s timeout, falls back to rules).
  - The confirm-time server re-validation exists — keep it.
- **Week-2 gate** (decision 15). If it fails: non-streaming Google Cloud STT (upload each utterance on a pause) under the GCP data processing agreement.
- **V1:**
  - server streaming STT for the Capacitor app;
  - Sarvam first, Google STT V2 fallback, picked by a word-error-rate bake-off on our own 200+ utterance corpus (5 languages, noisy rooms, synthetic patients);
  - romanized output may solve native-script dictation without a transliteration table;
  - a voice activity detector to control cost;
  - patient voice-note transcription with the same adapter.
- **LLM model:** keep the current default until the corpus shows a cheaper model holds "invented values = 0". That call is the owner's.

### 11.6 Infrastructure
| | MVP | V1 |
|---|---|---|
| Compute | Cloud Run `rem-api` + `rem-worker` (asia-south1, Mumbai) | Separate `rem-admin-api` with no decrypt rights |
| Database | Cloud SQL Postgres, zonal, point-in-time restore, daily backups (35 days) | HA (regional), cross-region backup copy to Delhi |
| Keys | Secret Manager; `DATA_KEY` with an **offline backup**; ciphertext keeps its `v1.` version prefix | Cloud KMS envelope encryption (`v2.<keyId>`), rotation |
| Environments | local (docker compose + mock WhatsApp) · staging (synthetic data only, Meta test number) · prod | Terraform |
| CI | GitHub Actions: typecheck, tests (Postgres container), template validation, authorization matrix, Playwright end-to-end, gitleaks, `npm audit` (allow-list the known dev-only Prisma advisory; never `--force`) | ZAP nightly, pen test before general availability |
| Observability | Logs with PHI redaction (India region, 30 days), metrics + alerts for scheduler lag, delivery failure, webhook errors, unacknowledged P0 | |

### 11.7 Testing
- Keep all 209 tests. Add:
  - authorization-matrix tests;
  - template-limit tests for every template × language (fail, don't clip);
  - a safety test per patient state (F1);
  - a "no LLM text to patients" assertion;
  - schedule property tests (weekly, every-N-hours, time zones);
  - a 2,000-reminder scheduler smoke test.
- **End-to-end (Playwright):** login → dictation → read-back → confirm → consent → plan → reminder → Taken → dashboard; STOP; delete my data.
- **Daily staging smoke test** to team phones on the Meta test number.
- **Speech regression corpus:** 50–100 pilot dictations for MVP, 200+ in V1, with **"invented values = 0" as a hard gate**.

---

## 12. Roadmap and effort

### 12.1 MVP — about 20 developer-weeks (range 16–24) ≈ 10–12 calendar weeks with 2 full-stack developers

| Weeks | Engineering | Owner track (in parallel, starts week 0) |
|---|---|---|
| **0–2: Sprint 0** | **Fix-first bugs F1–F14**; template redesign and **consent text frozen**; Postgres + CI + GCP staging; `packages/core` extraction; encryption of name/items/outbound text | Start Meta Business verification (INR billing); lawyer starts on the consent/privacy wording; collect the pilot doctors' medicine/brand lists and 5–10 recorded dictations each; pick the pilot languages |
| **2** | **Speech gate** on the recorded dictations → keep Chrome speech or switch to Google STT | — |
| **3–5: Trust** | Clinic, User/Membership/Invite, Contact/Profile/ClinicPatient, per-clinic consent + grants, policy layer + authorization matrix, audit log, front-desk lite | Native speakers review the templates; submit the templates (weeks 3–5) |
| **4–7: Messaging & bot** | Outbox + webhook inbox, grouped reminders + new cadence + quiet hours, partner approval and opt-in, menu + intents, media handling, STOP/START, erasure request, recycled-number check, streak flag | Template approvals arrive; fix rejections |
| **5–9: Doctor app** | New navigation; Today; Live Rx with the safety UX (Tall Man chooser, plausibility re-entry, confirm sheet, 10 s server undo, Show to patient, Scan to connect, opt-in tick); typed-first mode; new schedules; patient detail; Inbox with interstitial / acknowledge / resolve / quick replies; stop/pause/deceased; away mode; web push + `doctor_alert`; clinic settings with OPD hours; sandbox and practice | Sign the pilot safety agreement; name the on-call person |
| **8–10: Admin & server LLM** | Admin console MVP (§7); `POST /api/parse`; usage metering rows | Pharmacist signs off the look-alike pairs |
| **10–12: Hardening** | Classifier precision pass, end-to-end suite, staging smoke tests on real phones, restore drill, runbooks (scheduler lag, template paused, breach, erasure) | Test to your own WhatsApp → pilot go-live |

**Critical path is not code:** Meta verification → frozen consent text → legal + native review → template approval, about 5–7 weeks. Start it in week 0.

### 12.2 V1 — about 25 developer-weeks, ~3 months after the pilot starts
- Android app (Capacitor) + FCM push + server streaming STT (bake-off) + native-script dictation + biometric lock + secure offline cache
- Multi-doctor clinics, full front-desk role, poster check-in, follow-ups list and nudge
- Cross-clinic history (explicit yes), share code, "hide from Dr X"
- Partner emergency alert (separate opt-in + confirm step), if approved
- Patient voice-note transcription; "Reads: No" Listen button + native-speaker audio clips
- "Persistent" reminder option, other streak rules + check-in, pause by patient, "My day" meal times, course-ending notice
- Billing (Razorpay, GST invoices), usage per clinic
- Medicine master editor + dictionary proposals; translation review status
- Break-glass + masked support sessions; RLS; separate admin deployment without decrypt rights; KMS envelope; HA database; pg-boss
- SMS OTP fallback (DLT registration), backup templates, more languages, announcements, analytics
- iOS (Capacitor) if pilot doctors ask

### 12.3 Later
- Per-clinic WhatsApp numbers
- IVR calls for patients without WhatsApp or who cannot read
- Photo uploads (lab reports)
- Refill / course-continuation features (careful with rule 1)
- ABDM (ABHA, health-professional and facility registries) and EMR integrations
- Printed legal prescription
- Hindi doctor UI
- Offline dictation
- Per-patient keys (crypto-shredding)
- Self-hosted Indic STT if STT cost dominates
- More languages (mr, bn, ml, gu)

---

## 13. What the owner must do

From `currentTask.md` (on the unmerged branch `docs/tasks-and-log`), updated by this plan:

| When | Task | Blocks |
|---|---|---|
| **Now** | Start Meta Business verification + WhatsApp number. Choose **INR billing** (India-based businesses must move by 31 Dec 2026). Turn on two-step verification on the number. | Every real message |
| **Now** | Engage a DPDP lawyer for the consent text, privacy notice, retention table, the clinic data processing agreement, and whether Rem is a fiduciary or a processor | Template submission, pilot |
| **Week 0–1** | Recruit **2 pilot doctors**, and ask them which patient languages they need | Template count, scope |
| **Week 0–2** | Each pilot doctor sends their top ~150 medicines/brands and records 5–10 test dictations on an Android phone in Chrome | Parser coverage, speech gate |
| **Week 1** | Approve the frozen consent text (§5.6), then native speakers review it and all MVP templates | Template submission |
| **Week 1** | Hosting = Google Cloud (Mumbai): billing account + domain | Staging, HTTPS webhook |
| **Before pilot** | A named person who watches urgent flags + the signed pilot safety agreement per clinic | Go-live |
| **Before pilot** | A pharmacist reviews the look-alike medicine pairs | Go-live |
| **Before pilot** | Generate `DATA_KEY` / `HASH_KEY` on the production host and **back up `DATA_KEY` offline** (never in chat) | Real data |
| **Before charging** | Decide pricing (§15) | Paid phase |
| **During pilot** | Google Play developer account, company KYC for Razorpay, DLT registration for SMS OTP | V1 |

---

## 14. Decisions that need the owner's sign-off

Each has a recommended default. The plan assumes the default until you say otherwise.

| # | Question | Recommended |
|---|---|---|
| 1 | The spec says "repeat every 15 min until 2 h". Change to T + one repeat at +30, partner at +45, silent missed at +120, quiet 22:00–07:00 (with a "persistent" option for serious conditions in V1)? | **Yes** — cost, patient blocks and the shared number's quality rating |
| 2 | The spec lists "theek hai" and "okay send" as confirm words. Accept only "confirm" / "confirm and send" (+ one reviewed phrase per language)? | **Yes** — clinic chatter must never send a plan |
| 3 | Sharing per clinic (naming the doctor), with "hide from one doctor" in V1, instead of the spec's per-doctor list? | **Yes** |
| 4 | Partner gets a "please check on him" alert on an emergency? | **V1 only**, with a separate opt-in and a confirm step |
| 5 | Front-desk lite login in MVP? | **Yes** — removes phone-number dictation, the riskiest input |
| 6 | Questions sent more than 90 days after a course ends get "please contact the clinic" with no flag? | **Yes** |
| 7 | Pilot languages | English + Hindi + the one regional language your pilot doctors need |
| 8 | Pricing after the 90-day free pilot | See §15 |
| 9 | Doctor after-hours urgent alerts | **ON by default for the owner**, can be switched off |
| 10 | Retention numbers (§9) | Adopt; lawyer confirms |

---

## 15. Costs and pricing

**Every figure is an estimate. Re-check against Meta's INR rate card and provider pages before budgeting.**

- **WhatsApp India:**
  - Utility / authentication / service messages ≈ ₹0.115–0.145 each. In-window messages have been charged since **1 Oct 2026** (the 1,000 free service messages per number per month are gone in a day on a shared number).
  - With the new cadence, ≈ **₹14–20 per active patient per month**. Today's cadence would cost ≈ ₹45–60.
- **Pilot (2 doctors, ≤200 patients), per month:**
  - WhatsApp ≈ ₹3–4k
  - Hosting (Cloud Run ×2, zonal Cloud SQL, storage, logging) ≈ ₹8–15k
  - LLM + TTS (+ STT if the gate fails) ≈ ₹1–3k
  - Tools ≈ ₹2–4k
  - **Total ≈ ₹14–26k/month**
- **At scale (200 doctors / 20k patients):** ≈ ₹4.5–7.5 lakh/month, i.e. ≈ ₹2.3–3.8k per doctor. WhatsApp is 50–70% of it, so cost grows with **active patients**, not doctors.
- **Pricing (owner decides):** price per active patient. Starting point: **₹999 per doctor per month + ₹30 per active patient**. A doctor with 100 active patients pays ₹3,999 against ≈ ₹2.3–3.8k cost; check margin after the pilot. The pilot is free for 90 days. Patients and partners never pay. No ads, no pharma money, no data sales.

---

## 16. Risks

| Risk | Mitigation |
|---|---|
| Templates rejected → no pilot | Rebuild to Meta's rules in week 1, CI validation, submit early, only the pilot's languages, 7 templates |
| An emergency message gets no answer | F1 fix, safety-first routing, honest hours line, P0 SLA, named on-call person, signed safety agreement, drills |
| False urgent alerts at 2 AM → doctors switch alerts off | Precision pass on 300 labelled messages, tighter overdose rule, measured per language |
| Shared WhatsApp number's quality drops (patients block "Rem") | QR join, clinic and doctor named first, capped repeats, easy STOP, quality alerts; standby number in V1 |
| Speech accuracy on code-mixed dictation | Week-2 gate on real dictations, typed-first mode, look-alike pairs always asked, mandatory read-back, Google STT fallback |
| Doctors find it slower than paper | ≤45 s added per patient as the bar, front-desk list (no number dictation), repeat last prescription, phone flat on the desk |
| Cross-clinic data leak | F2 fix, tenant-scoped client, authorization-matrix test in CI |
| Cost per patient above price | New cadence, grouping, metering from day one, per-patient pricing |
| DPDP exposure | Lawyer review before templates, consent records, retention jobs, erasure flow, no admin access to health data |
| Small team on call | Managed services, runbooks, phone alerts, staging that mirrors prod |

---

## 17. Pilot success metrics (2 doctors, ≤200 patients, 8 weeks)

| Area | Metric | Target |
|---|---|---|
| **Safety gate** | Wrong medicine, dose or time delivered to a patient (doctor reports + weekly audit of plan vs transcript) | **0**, otherwise pause the pilot |
| Safety | Emergency messages answered with 108 within 60 s | 100% |
| Safety | Urgent flags acknowledged within 15 min in clinic hours (median) | ≤15 min |
| Speed | Time Rem adds per patient (median) | ≤45 s |
| Accuracy | Plans changed within 24 h of sending | ≤3% |
| Consent | Consent within 24 h (QR / no QR) | ≥90% / ≥70% |
| Delivery | Plans delivered after consent | ≥98% |
| Engagement | Slots with a patient or partner response | ≥60% |
| Opt-out | STOP rate | <5% |
| Operations | Scheduler lag p95 / delivery failures | <2 min / <2% |
| Cost | WhatsApp cost per active patient per month | ≤₹18 |
| Adoption | Each doctor's chronic patients on Rem by week 4 | ≥50% |
| Value | Doctor would pay at the proposed price (exit interview) | 2 of 2 |
| Bot quality | Urgent classifier precision / recall on the labelled set (per language) | Reported at launch, then weekly |
