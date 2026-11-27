# 02 — Rem product design (Designer)

Scope: how every surface looks, is navigated and is used: doctor mobile app, doctor website, patient/partner WhatsApp, super admin console.
Built on what exists: the two-pane web prototype (doctor panel + simulated phone), `ItemCard` green/yellow/red cards, the read-back → Confirm gate, the 5-language fixed strings in `src/lib/i18n.ts` / `server/strings.ts`, and the Live dashboard in `src/components/Live.tsx`.

Release tags: **MVP** (first paid pilot) · **V1** (~3 months after) · **Later**.

### Features this design assumes (the Feature Thinker has the final say)
| Assumed feature | Tag | Why the design needs it |
|---|---|---|
| Clinic = tenant; roles Owner-doctor, Doctor, Assistant (reception) | MVP (Owner/Doctor), V1 (Assistant) | Nav and permissions differ by role |
| Doctor verification (registration number + certificate) before real sends | MVP | Replaces the `DOCTOR_PHONES` allow-list |
| Practice mode: send a test plan to the doctor's own WhatsApp | MVP | Onboarding and training (grows out of Demo mode + Simulate menu) |
| Pick an existing patient (search by name / last 4 digits) instead of dictating the number again | MVP | Removes the riskiest dictation (phone digits) |
| 10-second undo after Confirm | MVP | Covers an accidental tap or voice confirm |
| "Correct a sent plan" (new version replaces the old one) and "Stop reminders" | MVP | Mistakes are found after sending |
| Fixed, pre-translated doctor quick replies to a flagged message | MVP | Doctor can answer without breaking rule 5 |
| Patient "voice note received" goes to the doctor's Inbox as playable audio | MVP | Patients who cannot read or type will send voice notes |
| "Reads: No" patient setting → voice-first messages and a 🔊 Listen button | MVP | Serves patients who cannot read |
| Reminders grouped per time slot (one message per slot, not per medicine) | MVP | Message volume for elderly patients on 4+ medicines |
| Main menu on WhatsApp (list message) | MVP | Records, language, sharing and stop without typing keywords |
| Per-doctor history permission ("Dr Rao wants to see your history: Allow / Don't allow") | MVP | Rule 4 when a second doctor treats the same patient |
| Partner must agree, and the patient must allow the partner | MVP | DPDP consent for both people; rule 4 |
| Reception queue (assistant adds name, phone, language before the doctor sees the patient) | V1 | The doctor no longer dictates phone numbers |
| "Scan to connect" QR (patient scans, opens WhatsApp chat with Rem from their own phone) | V1 | Proves the number belongs to the patient |
| Machine translation of patient messages for the doctor (labelled) | V1 | Doctor may not read the patient's script |
| Hindi doctor UI | V1 | English is enough for doctors at pilot |
| Dark mode (mobile, follow system) | V1 | Night-time flag checks |
| Reports, printable plan for patient, multi-clinic doctor | V1 | Desk and admin work |
| Partner emergency alert | V1 | Needs legal check (DPDP s.7 medical emergency) |

---

## 1. Design principles

| # | Principle | What it rules out |
|---|---|---|
| 1 | **One hand, one glance, one thumb.** Every prescribing action sits in the bottom 40% of a 6" phone; status is readable at arm's length. | Primary actions in top corners, hover-only controls, dense tables on mobile, small ✕ icons. |
| 2 | **Voice first, touch always.** Every voice action has a visible touch control and a typed fallback on the same screen. | Voice-only commands, a hidden "type instead", swipe-only gestures. |
| 3 | **Show what was heard, never a guess.** Unclear values stay visibly unclear (wavy underline + "?" + "Check") until the doctor resolves them; the UI never pre-fills, pre-selects or suggests a medicine or dose. | Auto-correct, default doses, a pre-selected option in the look-alike chooser, "Did you mean X?" with one answer highlighted. |
| 4 | **Nothing leaves without a deliberate confirm.** Sending happens on its own sheet that shows recipient, language and every item, followed by a 10 s undo. Blockers disable Confirm and say why. | A send button on the dictation screen, auto-send after silence, queue-and-send-later when offline. |
| 5 | **Colour is never the only signal.** Every status is icon + word + colour (+ haptic on mobile). | Red/green dots alone, adherence charts without symbols. |
| 6 | **The patient's script, the patient's pace.** One time slot per message, ≤4 short lines, digits, local time words, emoji cues, voice for non-readers, ≤3 buttons. | Paragraphs, falling back to English for a Telugu patient, links as the only way to get information, menus deeper than 2 levels. |
| 7 | **Fast on an ₹8,000 phone and a bad network.** Cached shell, system fonts, no images on hot paths, cached reads with "updated 2 min ago". | Heavy charts on mobile home, webfonts in the mobile app, spinners that block the Rx screen, autoplay media. |
| 8 | **Private by default on every screen.** PHI only where the role needs it; lock-screen notifications carry no names; admins see no PHI without break-glass. | Patient names in push previews, PHI in admin lists, shared logins. |

---

## 2. Mobile app vs website: what each is for

**Decision: the mobile app (Android first) is the primary device for prescribing.** Reasons: in most small Indian OPDs the doctor's own phone is always present but a desk computer often is not (or belongs to reception and billing); a phone held 20–30 cm away hears better in a noisy room than a laptop mic 1 m away; prescribing happens one-handed between patients. The website keeps a full prescribing flow for doctors who sit at a desk (headset recommended), but its main job is **review and running the clinic**.

| Job | Mobile app | Website |
|---|---|---|
| Main job | Prescribe by voice in the consult; react to urgent flags anywhere | Review patients and adherence; triage the inbox; run the clinic |
| Prescribe by voice | **Primary** (MVP) | Full parity (MVP), 3-pane layout with live patient preview |
| Today overview | Yes, compact (MVP) | Yes, richer with "patients to watch" (MVP) |
| Inbox / flags | Yes, with push and one-tap call (MVP) | Yes, split view, bulk "mark handled" for missed doses (MVP) |
| Patient detail | Plan, 7-day strip, visits, messages (MVP) | Adherence heatmap, timeline, messages, export (MVP; export V1) |
| Clinic admin (staff, default times, billing) | Read-only + "Manage on web" | **Only here** (MVP: profile and default times; V1: staff and billing) |
| Reports | — | V1 |
| Reception queue | Doctor sees the queue and taps a patient (V1) | Assistant fills the queue here (V1) |
| Onboarding incl. mic test | Yes (preferred: test the device you will use) | Yes |
| Voice settings, dictionary | Yes | Yes |
| Print plan for patient (paper copy in patient's language) | — | V1 |

**Super admin console:** desktop web only (≥1280 px, usable at 1024). On a phone it shows only a read-only Overview for on-call staff.

**How today's prototype maps onto this:**
- `DoctorPanel` tabs Prescription / Alerts / History / Dictionary / Dashboard → become destinations: New Rx, Inbox, Patients, Settings › Dictionary, Today.
- `PhoneFrame` (simulated WhatsApp) → becomes **Patient preview**: inside the read-back sheet on mobile, and the right column of New Rx on web. The simulator itself survives only in Practice mode and in the admin "Demo clinic".
- `TopBar` demo clock, Next dose and Simulate → move into Practice mode. The production top bar is clinic, search, inbox, lock.
- `ItemCard` keeps its anatomy (stripe, badge, field rows, Repeat, Yes-keep) and gains: an icon in the badge, a "Type" path on every field, the Tall Man look-alike chooser, and an overflow menu.
- `Onboarding` modal → full onboarding flow (OTP, verification, mic test, practice).

---

## 3. Information architecture and navigation

### 3.1 Doctor mobile app: 4 bottom tabs + raised centre mic

```
[ Today ]  [ Patients ]  ( MIC )  [ Inbox • ]  [ More ]
```
Why: the centre mic makes "new prescription" one tap from anywhere; Inbox carries a red count only for urgent items (other counts are grey); everything rare goes in More.

```
Today (home)
├── Urgent banner (on every screen while an emergency flag is open) → Flag detail
├── Queue: waiting patients [V1] → New Rx (patient pre-filled)
├── Needs you: Not-sent drafts · Waiting for consent > 24 h · Delivery failed
├── Today's numbers: sent · missed doses · questions
└── Sent today → Visit detail
Patients
├── Search (name, last 4 digits; voice search)
├── Filters: All · Needs attention · Waiting for consent · Partner on · Course ends this week
└── Patient detail  [tabs: Plan · Doses · Visits · Messages]
    ├── Visit detail (read-only cards, read-back text, confirmed by/at, delivery)
    ├── ⋮ New Rx for patient · Correct last plan · Resend plan · Change language
    │     · Reads: yes/no · Partner… · Stop all reminders · Call patient
    └── Partner sheet (add / edit / remove)
( MIC ) New prescription
├── Patient picker sheet: Existing patient · From queue [V1] · New (say or type)
├── Live Rx  ── Card edit sheet ── Time picker sheet
├── Read-back & confirm sheet ── Show to patient ── Patient preview
└── Sent (undo toast) → back to where you started
Inbox
├── Segments: Urgent · Questions · Missed · Delivery · Done
└── Flag detail → Call patient / Call partner / Quick reply / Mark handled sheet
More
├── Profile (name as patients see it, clinic, clinic phone, registration)
├── Voice & language (speech profile, mic test, headset)
├── My dictionary (taught words)
├── Default dose times
├── Notifications (urgent always on; quiet hours for the rest)
├── Clinic (owner): info · staff [V1] · plan → "Manage on web"
├── Security: app lock, devices & sessions, log out everywhere
├── Practice mode & help (2-min video, sample dictations, contact support)
└── Privacy & terms · Log out
```

### 3.2 Doctor website: left sidebar + top bar
Top bar: clinic name (switcher if multi-clinic [V1]) · global patient search (`/`) · Inbox bell (red count = urgent only) · **Lock** button · profile menu.

```
Today                      (dashboard)
New prescription      N    (3-pane: patient+transcript | cards | patient preview)
Queue                      [V1] reception adds patients; doctor opens from here
Patients                   table → Patient detail (Plan | Adherence | Timeline | Visits | Messages)
Inbox                      split view: list | detail
Reports                    [V1] adherence by medicine/doctor, delivery, CSV export
──────────
Clinic  (Owner only)
  ├── Profile & how the clinic appears to patients (name, address, phone)
  ├── Default dose times & reminder settings
  ├── Doctors & staff      [V1] invite, roles, deactivate
  ├── Billing & plan       [V1]
  └── Access log           [V1] who in the clinic opened which patient
Settings (me)
  ├── Profile · Voice & language · My dictionary · Notifications
  └── Security: device PIN, sessions, log out everywhere
Help
```
Keyboard: `N` new Rx, `/` search, `M` mic on/off (when not typing), `Esc` close sheet, `Ctrl+Enter` read back. **No keyboard shortcut for Confirm**: it needs focus on the button + Enter, or a click.

### 3.3 Super admin console: left sidebar, environment badge always visible
Top bar: `PRODUCTION` (rose) / `STAGING` (amber) badge · lookup by clinic ID / doctor ID / exact phone (metadata only) · break-glass status pill · my role.

```
Overview                   system health, sender quality, delivery, scheduler lag
Onboarding
  └── Verification queue → Verification detail
Clinics & doctors          directory → Clinic detail → Doctor detail
WhatsApp
  ├── Templates            matrix template × language → Template detail / new version / rotate
  ├── Sender numbers       quality rating, messaging tier, display name
  └── Delivery             failures by error code, by clinic
Content (safety-critical, two-person publish)
  ├── Patient messages     string catalogue, translation review status per language
  ├── Audio clips          pre-recorded fixed clips per language
  ├── Medicine dictionary  generics, brands, Tall Man forms, look-alike pairs, native-script aliases, class hint
  └── Safety words         emergency / self-harm words per language
Safety
  ├── Flag response        counts of unopened urgent flags per clinic (no content)
  ├── Data requests        erasure / export / grievance (DPDP)
  └── Incidents & breaches 72-hour notice workflow
Access
  ├── Break-glass          request, active session, history
  ├── Audit log
  └── Rem staff & roles    Owner · Ops · Support · Content · Auditor (read-only)
Billing                    plans, invoices, usage (message counts → cost)
Settings                   feature flags, maintenance banner, global outbound pause, Demo clinic
```

---

## 4. Screen inventory

States: **E** empty · **L** loading · **Er** error · **Off** offline.

### 4.1 Doctor mobile app
| ID | Screen (tag) | Purpose | Key elements | Primary action | States |
|---|---|---|---|---|---|
| M1 | App lock (MVP) | Protect PHI after 5 min in background | Rem logo, biometric/PIN prompt, no PHI | Unlock | Er: 5 failed → OTP login |
| M2 | Login: phone (MVP) | Identify doctor | +91 field, "Send code on WhatsApp" | Send code | Er: not verified / rate-limited (plain text, retry time) · Off: "Needs internet" |
| M3 | Login: code (MVP) | Verify OTP | 6 boxes, autofill one-time-code, paste allowed, resend timer | Log in | Er: wrong (tries left), expired |
| M4 | Onboarding: profile (MVP) | What patients see | "Name as patients see it" (Dr. auto-prefix), clinic, city, clinic phone, patient languages | Continue | Er: inline per field |
| M5 | Onboarding: registration (MVP) | Verification | Council picker, reg. number, year, certificate photo (camera/gallery) | Submit | L: upload bar · Er: retry upload · Off: saved, uploads later (documents only; nothing to patients) |
| M6 | Onboarding: speech language (MVP) | Pick recognition profile | Profiles in native script, "English (India): best for mixed" badge, limits note | Continue | — |
| M7 | Mic test (MVP) | Prove the mic and noise level work | Permission primer, big mic, sample sentence to read, live transcript, noise meter, result card, tips | Run test | Er: permission denied → steps to enable; no speech 8 s → tips · Off: "Speech needs internet" (unless on-device STT) |
| M8 | Practice prescription (MVP) | Feel the whole loop safely | "PRACTICE · goes only to you" banner, Live Rx with doctor as patient, fast reminder | Send to my WhatsApp | Same as M11 |
| M9 | Pending verification (MVP) | Waiting for Rem | Today with status card, "Practice meanwhile", ETA "within 1 working day" | Practice | Er: rejected → reason + fix |
| M10 | Today (MVP) | What needs me now | Urgent banner, 3 count tiles, Needs-you list, Sent-today list, queue [V1] | Centre mic | E: "No prescriptions yet today. Tap the mic." · L: cached data + "Updating…" · Er: "Couldn't refresh" + retry, cached data stays · Off: grey bar "Offline · last updated 9:41" |
| M11 | Live Rx (MVP) | Dictate, see cards, fix | Patient strip, transcript (3 lines, expandable), cards, sticky footer: mic + main button + "N cards need you" | Done · read back | E: hint "Say: New patient … or pick a patient" · L: per-card "Understanding…" shimmer · Er: "Speech stopped: what you said is kept" + retry · Off: typing only (unless on-device STT); Confirm unavailable |
| M12 | Patient picker sheet (MVP) | Choose who | Search, recent patients, queue [V1], "New patient: say or type" | Select | E: "No patients yet" · Off: cached recent patients only |
| M13 | Card edit sheet (MVP) | Fix a card by touch | Medicine (search in list / type), dose + unit, tablets stepper, time slots, exact time, food, duration, notes. Empty fields stay empty. | Save card | Er: inline ("Dose must be a number") |
| M14 | Time picker sheet (MVP) | Exact time | 12 h wheel, slot shortcuts with clinic defaults shown | Set time | — |
| M15 | Read-back & confirm sheet (MVP) | The send gate | Recipient block (name, full number, language, partner), numbered items, risky-pair and "you checked" marks, read-aloud controls, Preview, Show to patient, Change / Confirm | Confirm & send | L: "Sending…" (button busy) · Er: server refused (names the card) / failed (draft kept, "Not sent") · Off: Confirm disabled: "Offline: can't send. Draft saved." |
| M16 | Show to patient (MVP) | Patient checks own number and language | Full-screen huge digits, language in native script, "Is this your number?" in the patient's language, QR "Scan to connect" [V1] | Correct / Wrong | — |
| M17 | Patient preview (MVP) | What the patient will get | WhatsApp-style bubbles in the patient's language, buttons, "Preview only" | Close | L: rendering |
| M18 | Sent + undo (MVP) | Last chance, then proof | Toast "Sending to Ramesh in 10 s · Undo" with countdown, then "Sent ✓" row in Today | Undo | Er: "Not sent" in Needs-you |
| M19 | Patients (MVP) | Find a patient | Search, filter chips, rows: name, last 4 digits, language, consent chip, 7-day adherence | Open patient | E: "Patients appear after your first prescription" · L: skeleton rows · Off: cached, read-only |
| M20 | Patient detail (MVP) | One patient's state | Header (name, ••••• 43210, language, sharing, partner), tabs Plan / Doses / Visits / Messages, "New Rx for Ramesh" | New Rx for patient | Locked: "Ramesh hasn't shared his history with you. You see only prescriptions you wrote." · Off: cached plan, actions disabled |
| M21 | Visit detail (MVP) | Record of one visit | Read-only cards, read-back text, confirmed by/at, delivery ticks, consent at send, version history | Correct this plan | — |
| M22 | Partner sheet (MVP) | Add / edit / remove partner | Name, phone, language (defaults to patient's, shown explicitly), status chip (Waiting for patient / Waiting for partner / Active) | Save → mini read-back | Er: same number as patient |
| M23 | Inbox (MVP) | Triage | Segments with counts, urgent card pinned top (solid rose), rows with type icon + label | Open flag | E: "Nothing needs you" · L: skeleton · Off: cached, actions disabled |
| M24 | Flag detail (MVP) | Act on one flag | Original message (+ English meaning [V1]), matched words, Rem's reply + delivery, patient/partner call buttons, quick replies, history | Call patient | Er: call fails → number shown to dial |
| M25 | Mark handled sheet (MVP) | Close the loop | Outcome chips (Called patient, Called partner, Came to clinic, Not reachable, False alarm), note | Mark handled | Off: disabled |
| M26 | More (MVP) | Settings hub | List rows, verification status, app version | — | — |
| M27 | Profile (MVP) | Edit identity | Name as patients see it, clinic, clinic phone, reg. no. (read-only once verified) | Save | — |
| M28 | Voice & language (MVP) | Speech setup | Profile picker, mic test entry, headset status, "Rem speaks back" toggle | Run mic test | — |
| M29 | My dictionary (MVP) | Taught words | List heard → correct, teach (say + type), delete | Teach a word | E: "Words you teach appear here" · Er: "Can't teach numbers, units or short/common words" |
| M30 | Default dose times (MVP) | Clinic slot defaults | 6 slots with times, food-relative labels | Save | Owner only; others read-only |
| M31 | Notifications (MVP) | Push settings | Urgent (locked on), questions, missed, daily summary, quiet hours | Save | — |
| M32 | Security & devices (MVP) | Sessions | App lock timer, devices list, log out everywhere | Log out everywhere | — |
| M33 | Practice & help (MVP) | Learn | Practice mode, video, sample dictations, support chat/phone | Start practice | — |
| M34 | Clinic (MVP read-only) | Clinic info | Name, plan, doctors count, "Manage on web" | Open web | — |
| M35 | System screens (MVP) | Edge cases | Update required, maintenance ("Reminders keep running"), outbound paused by Rem (banner) | — | — |

### 4.2 Doctor website
| ID | Screen (tag) | Purpose | Key elements | Primary action | States |
|---|---|---|---|---|---|
| W1 | Login (MVP) | Phone + OTP | As M2/M3, plus "Set a 6-digit PIN for this computer" | Log in | as M2/M3 |
| W2 | Lock screen (MVP) | Shared computers | Clinic name, doctor name, PIN field, "Not you? Log out". No PHI. | Unlock | Er: 5 wrong → full login |
| W3 | Onboarding (MVP) | Same steps as M4–M9 | Stepper, laptop mic test with headset tip | Continue | as mobile |
| W4 | Today dashboard (MVP) | Day at a glance | Urgent banner, 4 tiles, Needs-you list, Sent-today table, Patients to watch (lowest adherence) | New prescription | E: first-day checklist · L: skeleton tiles · Er: tile-level retry · Off: "Offline" bar, data greyed, no actions |
| W5 | New prescription (MVP) | Desk prescribing | 3 panes: patient + mic + transcript + type box · cards · live patient preview; sticky footer | Done · read back | as M11 |
| W6 | Read-back & confirm (MVP) | Send gate | Right-side panel over the preview column; same content as M15 | Confirm & send | as M15 |
| W7 | Queue (V1) | Reception → doctor | Rows: token no., name, last 4 digits, language, partner, added by; assistant form | Open in New Rx | E: "Reception adds patients here" |
| W8 | Patients (MVP) | Find, sort | Table: name, last 4, language, consent, partner, last visit, 7/30-day adherence with symbol, next follow-up; filters | Open | E/L/Er as W4 |
| W9 | Patient detail (MVP) | Deep review | Left: identity, consent, partner, active plan, visits. Right tabs: Adherence (heatmap + per-medicine), Timeline, Messages | New Rx for patient | Locked state as M20 |
| W10 | Visit detail (MVP; print V1) | Record | As M21 + "Print for patient" (patient's language) [V1] | Correct this plan | — |
| W11 | Inbox (MVP) | Triage | Split list/detail, segments, bulk "mark handled" for missed only (never for urgent) | Open / Mark handled | as M23 |
| W12 | Reports (V1) | Trends | Adherence by medicine, by weekday/slot, delivery success, CSV export (owner) | Export | E: "Needs 7 days of data" |
| W13 | Doctors & staff (V1) | Team | Invite by phone, role, status, deactivate | Invite | — |
| W14 | Clinic profile (MVP) | How clinic appears in messages | Name, address, phone, patient languages, message preview | Save | Owner only |
| W15 | Defaults & reminders (MVP) | Slot times, quiet hours | Same as M30 + quiet-hours window | Save | — |
| W16 | Billing & plan (V1) | Pay | Plan, usage this month, invoices (GST), payment method | Pay / change plan | — |
| W17 | Access log (V1) | Clinic-level audit | Who opened which patient, when, from which device | Filter | — |
| W18 | Settings (MVP) | Personal | Profile, voice, dictionary, notifications, PIN, sessions | Save | — |
| W19 | Help (MVP) | Support | Articles, video, contact | — | — |

### 4.3 Super admin console
| ID | Screen (tag) | Purpose | Key elements | Primary action | States |
|---|---|---|---|---|---|
| A1 | Login (MVP) | Staff access | Google Workspace SSO + TOTP/security key, IP allow-list notice | Sign in | Er: no role |
| A2 | Overview / health (MVP) | Is Rem working? | Health tiles, sender quality and tier, due-vs-sent chart, failures by cause, parser/STT/TTS rates, unopened-urgent count | Investigate | L: last known values greyed · Er: "Metrics unavailable" per tile |
| A3 | Verification queue (MVP) | Approve doctors | List with waiting time, filters, detail pane | Approve | E: "Queue clear" |
| A4 | Verification detail (MVP) | Decide one doctor | Profile, masked phone, council + reg. no., certificate viewer, register link, checklist, notes | Approve / Ask for info / Reject (reason) | Approve disabled until checklist complete |
| A5 | Clinics directory (MVP) | Find tenants | Table: clinic, city, doctors, plan, status, active patients (count), last activity | Open | — |
| A6 | Clinic detail (MVP) | Manage tenant | Doctors, plan, usage counts, delivery health, status, Suspend… | Suspend… (guarded) | — |
| A7 | Doctor detail (MVP) | Manage doctor | Verification, sessions (count), devices, Deactivate… | Deactivate… | — |
| A8 | Templates matrix (MVP) | Template health | Template × language status chips, live version, Meta quality, last sync | New version | Er: "Meta sync failed": last known shown |
| A9 | Template detail (MVP) | Edit / rotate | Versions, per-language text, char counts, button titles (≤20 check), Meta status, Rotate… / Roll back | Rotate… | Rotate blocked until all languages of the new version are approved |
| A10 | Sender numbers (MVP) | Number health | Quality, tier, display name status, daily usage | — | — |
| A11 | Delivery (MVP) | Failures | Error code, count, clinics affected, auto-action taken | Notify clinics | — |
| A12 | Patient messages (MVP) | Copy control | String key, English, 5 languages, status (Draft → Native review → Approved → In template), reviewer | Submit for review | Publishing needs a second reviewer |
| A13 | Medicine dictionary (MVP) | Parser safety data | Generic, brands, Tall Man form, look-alike partner(s), class hint, native aliases, version diff | Propose change | Publishing needs a second (clinical) reviewer |
| A14 | Safety words (MVP) | Emergency detection | Words per language and type, test box | Propose change | Two-person publish |
| A15 | Flag response (MVP) | Safety oversight | Per clinic: urgent flags unopened > 10/30 min (counts only) | Contact clinic | — |
| A16 | Data requests (MVP) | DPDP rights | Request type, received, due date, status, clinic informed | Fulfil… | Typed confirm for erasure |
| A17 | Incidents & breaches (MVP) | Breach duty | Incident record, timer to 72 h notice, affected counts, notice drafts | Log incident | — |
| A18 | Break-glass (MVP) | Exceptional PHI access | Request form, active session banner, history | Request access | See §10 |
| A19 | Audit log (MVP) | Accountability | Actor, action, target (pseudonymous), reason, time, IP; export | Filter / Export | Immutable |
| A20 | Rem staff & roles (MVP) | Admin users | Users, roles, 2FA status, last login | Invite | Owner only |
| A21 | Billing (V1) | Revenue | Plans, invoices, usage per clinic | — | — |
| A22 | Settings (MVP) | Platform controls | Feature flags, maintenance banner, **Pause all outbound…**, Demo clinic | — | Guarded |
| A23 | Support lookup (MVP) | Answer "I'm not getting reminders" | Exact full phone → pseudonymous ID, clinic, consent, opt-out, last delivery status. No names, no medicines. | Open delivery trace | E: "No match" (same response time) |

### 4.4 WhatsApp (patient and partner)
No screens. Conversation states are specified message by message in §7.

---

## 5. Wireframes

Monospace sketches. `▌` = status stripe. Bracketed words are buttons. Wireframes use plain glyphs; real UI uses Lucide icons (§8).

### 5.1 Mobile — Today (M10)
```
┌──────────────────────────────────────┐
│ Rem   Sharma Clinic        ● Online  │
├──────────────────────────────────────┤
│ ! URGENT  Ramesh K. sent emergency   │  solid rose-700, white text,
│   words · 4 min ago        [ Open ]  │  stays until marked handled
├──────────────────────────────────────┤
│ Thu 27 Nov                           │
│ ┌──────────┐┌──────────┐┌──────────┐ │
│ │ 12       ││ 3   ✗    ││ 2   ?    │ │
│ │ sent     ││ missed   ││ questions│ │
│ └──────────┘└──────────┘└──────────┘ │
│                                      │
│ NEEDS YOU (3)                        │
│ ⊘ Not sent · Sita Devi · 10:42     › │
│ … Waiting to agree · Arjun · 3 h   › │
│ ! Message failed · Meena (number)  › │
│                                      │
│ SENT TODAY                           │
│ ✓ Ramesh Kumar  3 meds · Telugu    › │
│ ✓ Lakshmi R.    1 med  · Tamil     › │
│ ✓ Abdul S.      2 meds · Hindi     › │
├──────────────────────────────────────┤
│ Today  Patients ( MIC ) Inbox•1 More │
└──────────────────────────────────────┘
```

### 5.2 Mobile — Live Rx (M11), with a yellow card and a look-alike choice
```
┌──────────────────────────────────────┐
│ ✕  New prescription      EN-IN   ⋮   │
├──────────────────────────────────────┤
│ Ramesh Kumar · 98765 43210 · Telugu  │  patient strip; tap = edit
│ Partner: Lakshmi · Hindi · waiting   │
├──────────────────────────────────────┤
│ "...Amlodipine five once at night,   │  final = slate-900
│ thirty days. Metaprolol at night..." │  interim = slate-500 italic
│ Rem: Did you mean metFORMIN or       │  Rem lines on emerald-50
│      metOPROLOL?                     │
├──────────────────────────────────────┤
│▌✓ CLEAR                           ⋮  │  emerald stripe + icon + word
│▌Metformin 500 mg                     │
│▌1 tab · Morning 8:00 AM after bkfst  │
│▌      · Night 8:30 PM after dinner   │
│▌3 months                             │
│                                      │
│▌? CHECK                           ⋮  │  amber stripe + "?" + word
│▌Amlodipine  ~5 mg~                   │  ~ ~ = wavy underline
│▌Heard unclearly. Is 5 mg right?      │
│▌[ ✓ Yes, 5 mg ] [ Say again ] [Type] │  3 targets, 48dp, 8dp apart
│▌Night 8:30 PM · 30 days              │
│                                      │
│▌↔ CHOOSE                          ⋮  │  amber stripe + ↔ + word
│▌Which medicine? heard "metaprolol"   │
│▌┌────────────────┐ ┌───────────────┐ │  equal size, equal weight,
│▌│ metFORMIN      │ │ metOPROLOL    │ │  nothing pre-selected,
│▌│ diabetes       │ │ BP / heart    │ │  fixed alphabetical order
│▌└────────────────┘ └───────────────┘ │
│▌[ Something else: type it ]          │
│▌Night · 30 days · dose missing       │
├──────────────────────────────────────┤
│ 2 cards need you · Show ›            │
│  ( MIC )        [ Done · read back ] │  Done enabled; Confirm lives
│ Listening...                         │  only in the read-back sheet
└──────────────────────────────────────┘
```

**On a yellow (Check) card:**
1. The unclear field gets a wavy amber underline, a "?" icon and the words "Heard unclearly. Is 5 mg right?" (never "5 mg is unusual"; Rem does not judge doses).
2. Rem says once: "I didn't catch the dose for Amlodipine. Please repeat." The mic then listens **only for that field**. A chip above the mic reads `Listening for: Amlodipine · dose`.
3. Three ways out, all visible: **Yes, 5 mg** (keeps the value; logged as "doctor confirmed unclear value"), **Say again** (focused listening), **Type** (opens M13 on that field with a numeric keypad).
4. If the second spoken answer is also low-confidence, the field stays yellow and Rem says: "Still unclear. Please type the dose." No third voice attempt.
5. Resolved → stripe turns emerald, badge reads `✓ CLEAR`, short blue flash, haptic tick. The card keeps a small "✓ you checked" tag that also shows in the read-back.

**On a look-alike choice (Metformin or Metoprolol):**
1. The card is `↔ CHOOSE` and blocks Confirm. Rem asks: "Did you mean Metformin or Metoprolol?"
2. The two names use **Tall Man lettering** (metFORMIN / metOPROLOL) so the differing letters stand out. A grey class hint ("diabetes" / "BP / heart") is shown to the doctor only and comes from the admin-curated dictionary (open question Q1).
3. No option is highlighted or pre-selected. Order is alphabetical, never "best match first".
4. A voice answer must be the **full name**. "First one", "second", "haan" or "yes" are refused: "Please say the full name: Metformin or Metoprolol."
5. After the choice, the card keeps a `↔ chose Metoprolol, not Metformin` tag. The read-back speaks it: "Metoprolol, not Metformin, 25 milligram…", so the doctor hears the choice a second time.
6. "Something else" turns the card red: "Not in list. Spell or type it." Autocomplete matches only the letters typed and never offers medicines unprompted.

**Red (Needs input)** examples: unknown medicine, missing dose/time/duration, unsupported schedule. Each red card shows the single missing thing as a question ("For how many days?") with Say / Type controls.

### 5.3 Mobile — Read-back & confirm sheet (M15)
```
┌──────────────────────────────────────┐
│               ────                   │
│ Read-back · check before sending     │
│ Speaking line 2 of 6  [Pause][Repeat]│
├──────────────────────────────────────┤
│ TO                                   │
│ Ramesh Kumar                         │
│ 98765 43210        [Show to patient] │
│ Telugu · తెలుగు      Reads: yes        │
│ Partner Lakshmi · 91234 56780 · Hindi│
│ New number: Ramesh will first be     │
│ asked to agree. The plan follows.    │
├──────────────────────────────────────┤
│ 3 MEDICINES · 1 ROUTINE · 1 FOLLOW-UP│
│ 1  Metformin 500 mg (five hundred)   │
│    1 tab after breakfast 8:00 AM     │
│    1 tab after dinner 8:30 PM        │
│    3 months                          │
│>2  Amlodipine 5 mg (five)          < │  line being spoken is
│    night 8:30 PM · 30 days           │  highlighted (karaoke)
│    ✓ you checked the dose            │
│ 3  Metoprolol 25 mg · night · 30 d   │
│    ↔ you chose Metoprolol, not       │
│      Metformin                       │
│ 4  Walk 30 min · evening 6:00 PM     │
│ 5  Come back in 2 weeks · bring      │
│    sugar report · reminder 9:00 AM   │
│    the day before                    │
├──────────────────────────────────────┤
│ [ Preview Ramesh's WhatsApp (Telugu)]│
├──────────────────────────────────────┤
│ Say "confirm" or tell me what to     │
│ change.                              │
│ [ Change ]      [ ✓ Confirm & send ] │  Confirm = emerald-700,
└──────────────────────────────────────┘  full width on small phones
```
- The sheet opens only when every card is green. If a card turns yellow during the read-back (a voice correction misheard), the sheet collapses back to that card.
- **Voice confirm is accepted only while this sheet is open and after the read-back finished or was paused.** Accepted phrases: "confirm", "send", "okay send", "haan bhejo", "confirm karo" (+ te/ta/kn equivalents). Bare "okay", "theek hai" and "haan" are **not** accepted: they are common clinic chatter (change from today's engine; open question Q5).
- After Confirm: toast `Sending to Ramesh in 10 s · [Undo]` with a shrinking bar; the doctor can already start the next patient. Then `Sent ✓` in Today, and `Waiting for Ramesh to agree` if the number is new.
- If the patient's language has an unapproved template (admin data), a rose line replaces Confirm: "Telugu reminders aren't available yet. Choose a language Ramesh reads." Rem never falls back to another language (rule 5).

### 5.4 Mobile — Show to patient (M16)
```
┌──────────────────────────────────────┐
│        ఇది మీ నంబరేనా?                 │  "Is this your number?"
│        Is this your number?          │  in patient's language first
│                                      │
│          98765 43210                 │  40sp, tabular digits
│                                      │
│      Messages in: తెలుగు              │
│      Support person: Lakshmi         │
│      91234 56780                     │
│                                      │
│   [ ✓ Correct ]      [ ✗ Wrong ]     │
│   [V1] QR: scan with your WhatsApp   │
└──────────────────────────────────────┘
```
"Correct" adds `✓ number checked with patient` to the read-back. "Wrong" opens the patient strip to edit.

### 5.5 Mobile — Patient detail (M20)
```
┌──────────────────────────────────────┐
│ ‹  Ramesh Kumar                   ⋮  │
│    ••••• 43210 · Telugu · Reads: yes │
│    ✓ Shares history with you         │
│    Partner Lakshmi (Hindi) ✓ active  │
├──────────────────────────────────────┤
│ [ Plan ]  Doses   Visits   Messages  │
├──────────────────────────────────────┤
│ LAST 7 DAYS       18 of 21 taken 86% │
│  Th  Fr  Sa  Su  Mo  Tu  We          │
│  ✓✓  ✓✗  ✓L  ✓P  ✓✓  ✓✓  ✓·          │  ✓ taken  P partner  L late
│                                      │  ✗ missed  · due
│ ACTIVE PLAN · Dr Sharma · 27 Nov     │
│ Metformin 500 mg                     │
│   Morning 8:00 · Night 8:30          │
│   until 27 Feb · 86% taken           │
│ Amlodipine 5 mg                      │
│   Night 8:30 · until 27 Dec · 92%    │
│ Walk 30 min · Evening 6:00           │
│ Follow-up · Thu 11 Dec · sugar report│
├──────────────────────────────────────┤
│ [ (MIC) New prescription for Ramesh ]│
└──────────────────────────────────────┘
```
Locked (no sharing): the Plan tab shows only prescriptions this doctor wrote, with the banner "Ramesh hasn't shared his history with you. Adherence and messages are hidden." and no "ask" button (the patient decides; the doctor can mention it in person).

### 5.6 Mobile — Inbox with an emergency (M23 → M24)
```
┌──────────────────────────────────────┐
│ Inbox                       Done (14)│
│ [Urgent 1] Questions 2  Missed 3  ⋯  │
├──────────────────────────────────────┤
│┌────────────────────────────────────┐│
││ ! URGENT · EMERGENCY WORDS         ││  solid rose-700 card,
││ Ramesh Kumar · 9:42 PM · 4 min ago ││  white text
││ "ఛాతీలో నొప్పిగా ఉంది"              ││  original, never hidden
││ Matched: chest pain                ││  MVP; full meaning = V1
││ Rem replied: "If this is an        ││
││ emergency, call 108 now." ✓✓ read  ││
││ [ Call Ramesh ]  [ Call Lakshmi ]  ││  56dp, white on rose-800
││ [ Mark handled... ]                ││
│└────────────────────────────────────┘│
│ ? QUESTION · Sita Devi · 6:10 PM     │
│   "Can I take it with tea?"        › │
│ ▶ VOICE NOTE · Abdul S. · 0:12     › │
│ ✗ MISSED · Arjun · 8:30 AM dose    › │
│ ! DELIVERY · Meena · not on WhatsApp›│
└──────────────────────────────────────┘
```
Flag detail (M24) adds: the conversation around the message (only if shared), quick replies (fixed, pre-translated, §7 WA-29) and the handling history. **Mark handled** needs an outcome chip; urgent flags can never be bulk-closed.

### 5.7 Web — Today dashboard (W4)
```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ Rem │ Sharma Clinic ▾ │ Search: name or last 4 digits      │ Inbox 1 │ Lock │ Dr Sharma ▾ │
├──────────────┬────────────────────────────────────────────────────────────────────────────┤
│ ▸ Today      │ ! URGENT · Ramesh Kumar sent emergency words · 9:42 PM            [ Open ] │
│   New Rx   N ├────────────────────────────────────────────────────────────────────────────┤
│   Queue  V1  │ Thursday 27 Nov                                                            │
│   Patients   │ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐        │
│   Inbox    3 │ │ 12           │ │ 3   ✗        │ │ 2   ?        │ │ 1   !        │        │
│   Reports V1 │ │ sent today   │ │ missed doses │ │ questions    │ │ delivery     │        │
│ ──────────── │ └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘        │
│   Clinic     │ NEEDS YOU                                  │ PATIENTS TO WATCH (7 days)    │
│   Settings   │ ⊘ Sita Devi · draft not sent 10:42  [Open] │ Arjun M.   41%  ✗✗✓✗✓✗·       │
│   Help       │ … Arjun M. · waiting to agree 3 h [Resend] │ Meena K.   58%  ✓✗✓✗✓✓·       │
│              │ ! Meena K. · not on WhatsApp        [Fix]  │ Ravi T.    66%  ✓✓✗✓✗✓·       │
│              ├────────────────────────────────────────────┴───────────────────────────────┤
│              │ SENT TODAY                                                                 │
│              │ Time   Patient        Items          Language  Consent       Delivery      │
│              │ 10:15  Ramesh Kumar   3 med · 1 rt   Telugu    ✓ agreed      ✓✓ read       │
│              │ 10:22  Lakshmi R.     1 med          Tamil     … waiting     ✓  sent       │
│              │ 10:31  Abdul S.       2 med          Hindi     ✓ agreed      ✓✓ delivered  │
└──────────────┴────────────────────────────────────────────────────────────────────────────┘
```

### 5.8 Web — New prescription (W5), the evolved two-pane prototype
```
┌──────────────┬───────────────────────────┬──────────────────────────────┬───────────────────────┐
│ sidebar      │ PATIENT                   │ PRESCRIPTION (3) · 2 need you│ PATIENT PREVIEW       │
│              │ Ramesh Kumar              │ ▌✓ CLEAR  Metformin 500 mg   │ What Ramesh gets,     │
│              │ 98765 43210 · Telugu      │ ▌? CHECK  Amlodipine ~5 mg~  │ in Telugu             │
│              │ Partner Lakshmi · Hindi   │ ▌  [Yes, 5 mg][Say again]    │ ┌───────────────────┐ │
│              │                           │ ▌  [Type]                    │ │ నమస్కారం Ramesh    │ │
│              │ ( MIC )  Listening...  M  │ ▌↔ CHOOSE                    │ │ గారు, Dr. Sharma...│ │
│              │ TRANSCRIPT                │ ▌ [metFORMIN] [metOPROLOL]   │ │ 1. Metformin 500  │ │
│              │ ...thirty days.           │ ▌ diabetes    BP / heart     │ │ 2. (waiting for   │ │
│              │ Rem: Did you mean ...     │                              │ │    your check)    │ │
│              │ [ Type instead...  ][Send]│                              │ └───────────────────┘ │
├──────────────┴───────────────────────────┴──────────────────────────────┴───────────────────────┤
│ [ Cancel ]            2 cards need you · Show             [ Done · read back   Ctrl+Enter ]     │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```
Read-back (W6) slides over the preview column with the M15 content; the preview stays visible beside it.

### 5.9 Web — Patient detail with adherence (W9)
```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ ‹ Patients / Ramesh Kumar                                  [ New prescription ] [ More ▾ ]  │
├───────────────────────────────┬─────────────────────────────────────────────────────────────┤
│ Ramesh Kumar · M · 68         │ [ Adherence ]  Timeline   Visits   Messages                 │
│ ••••• 43210        [Show]     │ Range: [7 days] 30 days  Since 27 Nov                       │
│ Telugu · Reads: yes           │ Overall 86% (18 of 21) · by patient 15 · by partner 3       │
│ ✓ Shares history (27 Nov)     │ Missed 3 · late 1                                           │
│ Partner Lakshmi · Hindi       │                                                             │
│   ✓ agreed 27 Nov             │                 Th   Fr   Sa   Su   Mo   Tu   We            │
│                               │ Metformin  AM   ✓    ✓    ✓    P    ✓    ✓    ·             │
│ ACTIVE PLAN · Dr Sharma       │ 500 mg     PM   ✓    ✗    L    ✓    ✓    ✓    ·             │
│ Metformin 500 mg              │ Amlodipine PM   ✓    ✗    ✓    ✓    ✓    ✓    ·             │
│   AM 8:00 · PM 8:30 · →27 Feb │ Walk       EVE  ✓    ·    ✓    ✓    ✗    ✓    ·             │
│ Amlodipine 5 mg               │ ✓ taken  P by partner  L late  ✗ missed  · due  ─ none      │
│   PM 8:30 · →27 Dec           │                                                             │
│ Walk 30 min · EVE 6:00        │ PER MEDICINE (30 days)                                      │
│ Follow-up · Thu 11 Dec        │ Metformin 500 mg   ████████████████░░░  86%                 │
│                               │ Amlodipine 5 mg    ██████████████████░  92%                 │
│ VISITS                        │                                                             │
│ 27 Nov · Dr Sharma · 4 items  │ FRIDAY 28 NOV · NIGHT DOSE (click a cell)                   │
│ 12 Oct · Dr Rao · shared      │ 8:30 PM   reminder sent           ✓✓ read                   │
│                               │ 8:45 PM   reminder 2              ✓✓ delivered              │
│                               │ 8:45 PM   Lakshmi asked → "Not yet"                         │
│                               │ 10:30 PM  ✗ marked missed (no reply in 2 h)                 │
└───────────────────────────────┴─────────────────────────────────────────────────────────────┘
```
Cells always show a symbol. Colour (emerald/amber/rose) is extra. Clicking a cell shows that dose's event timeline.

### 5.10 Admin — Verification queue (A3/A4)
```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ REM ADMIN  [PRODUCTION]    Lookup: clinic / doctor ID / exact phone        Anita · Ops ▾     │
├─────────────┬────────────────────────────────────────────────────────────────────────────────┤
│ Overview    │ Verification queue   [Waiting 5]  Needs info 2   Approved   Rejected           │
│ ▸ Verify  7 │ ┌──────────────────────────────┬─────────────────────────────────────────────┐ │
│ Clinics     │ │ ● Dr. Priya Nair   2h 10m    │ Dr. Priya Nair                Waiting 2h 10m│ │
│ WhatsApp    │ │   Kochi · TCMC               │ Phone     +91 ••••• ••321 (OTP verified)    │ │
│ Content     │ │ ● Dr. Arvind Rao   5h 02m  ! │ Clinic    Nair Family Clinic, Kochi         │ │
│ Safety      │ │   Hyderabad · TSMC · name ≠  │ Reg. no.  TCMC 45678 · 2011                 │ │
│ Access      │ │ ○ Dr. S. Iyer  needs info    │ Council   Travancore-Cochin Medical Council │ │
│ Billing     │ │   Chennai · TNMC · 1d        │ [ View certificate ]  [ Open NMC register ↗]│ │
│ Settings    │ │                              │ CHECKS                                      │ │
│             │ │ SLA: 1 working day           │ [✓] Name on certificate matches profile     │ │
│             │ │ ! = past 4 h                 │ [ ] Number found in council register        │ │
│             │ │                              │ [ ] Call to clinic phone done               │ │
│             │ │                              │ Note ______________________________________ │ │
│             │ │                              │ [ Approve ] (needs all checks)              │ │
│             │ │                              │ [ Ask for info ]  [ Reject... ] (reason)    │ │
│             │ └──────────────────────────────┴─────────────────────────────────────────────┘ │
└─────────────┴────────────────────────────────────────────────────────────────────────────────┘
```

### 5.11 Admin — System health (A2)
```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Overview · System health                            Range: [24 h] 7 d   Auto-refresh 30 s    │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌───────────┐│
│ │ ✓ API       │ │ ! Reminders │ │ ✓ WhatsApp  │ │ ✓ Webhook   │ │ ✓ Speech    │ │ ✓ Backups ││
│ │ 99.98% up   │ │ on time 97% │ │ sent 98.9%  │ │ p95 420 ms  │ │ STT ok 99%  │ │ 03:00 ok  ││
│ │             │ │ target 99%  │ │ failed 1.1% │ │ sig. fail 0 │ │ rules       │ │ restore   ││
│ │             │ │ lag p95 3m  │ │             │ │             │ │ fallback 4% │ │ test 21/11││
│ └─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘ └───────────┘│
│ SENDER  +91 40 •••• 1234 · Quality: HIGH (green) · Tier 10K/day · used 3,412 today (34%)     │
│                                                                                              │
│ REMINDERS DUE vs SENT ON TIME (per 15 min)                                                   │
│ due  ▁▂▅█▆▃▁▁▂▆█▇▃▁                                                                          │
│ sent ▁▂▅▇▆▃▁▁▂▅▇▇▃▁   ! 20:30 slot: 212 sent late (> 2 min)                [ Investigate ]   │
│                                                                                              │
│ FAILURES BY CAUSE (24 h)               count   auto-action                                   │
│ 131026 recipient not on WhatsApp          42   clinic told (Inbox: delivery)                 │
│ 131047 24 h window closed                  3   resent as template ✓                          │
│ 132001 template missing for language       0   plan held + clinic told                       │
│                                                                                              │
│ SAFETY  Urgent flags unopened > 30 min: 2 clinics  [ View counts ]                           │
│ CONTROLS  [ Pause all outbound... ]  typed confirm + second approver                         │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 5.12 Admin — Template status per language (A8)
```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ WhatsApp templates                       [ + New template ]   Synced with Meta 2 min ago ↻   │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Template            en         hi         te         ta         kn         Live  Quality     │
│ rem_consent         ✓ Appr     ✓ Appr     ✓ Appr     … Pend     ✓ Appr     v3    HIGH        │
│ rem_dose_reminder   ✓ Appr     ✓ Appr     ✓ Appr     ✓ Appr     ✓ Appr     v2    MED !       │
│ rem_dose_repeat     ✓ Appr     ✓ Appr     ✓ Appr     ✓ Appr     ✓ Appr     v1    HIGH        │
│ rem_partner_intro   ✓ Appr     ✓ Appr     ✓ Appr     ✓ Appr     ✓ Appr     v2    HIGH        │
│ rem_partner_check   ✓ Appr     ✓ Appr     ✗ Rej      ✓ Appr     ✓ Appr     v1    HIGH        │
│ rem_followup        ✓ Appr     … Pend     … Pend     … Pend     … Pend     v1    —           │
│ rem_otp (auth)      ✓ Appr     n/a        n/a        n/a        n/a        v1    HIGH        │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ ✓ Approved   … Pending   ✗ Rejected (click for reason)   ⏸ Paused by Meta   ⊘ Disabled       │
│ Impact now: Telugu partner checks outside the 24 h window cannot be sent. 38 patients        │
│ affected. Doctors see "Partner checks paused for Telugu" on these patients.                  │
│ Rule 5: never sent in another language as a fallback.                                        │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 5.13 Admin — Break-glass active (A18)
```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ████ BREAK-GLASS ACTIVE · Patient P-7F3K · Ticket #4412 "not receiving reminders" ·          │
│ ████ 13:52 left · every view is logged · clinic owner will be told          [ End now ]      │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ (PHI view with a diagonal watermark: "Anita · Ops · 27 Nov 14:31 · BG-0091")                 │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 6. Key interaction flows

### 6.1 First login and onboarding (mobile; web is the same steps)
1. **[M2 Login: phone]** Enter mobile → "Send code on WhatsApp".
2. **[M3 Login: code]** Code autofills → Log in. New doctor → onboarding; returning → M10.
3. **[M4 Profile]** "Name as patients see it" (live preview: *"Dr. Sharma has sent your medicine plan"*), clinic, city, clinic phone (shown to patients in replies), languages your patients read.
4. **[M5 Registration]** Council, registration number, year, certificate photo → Submit. Copy: "Rem checks this within 1 working day. You can practise meanwhile."
5. **[M6 Speech language]** Pick profile. English (India) is pre-highlighted only as a *recommendation badge*, not pre-selected if the doctor already chose one.
6. **[M7 Mic test]** Primer: "Rem needs the microphone to hear prescriptions. It listens only after you tap the mic." → system permission → "Read this aloud: *Metformin 500 milligram, after breakfast, for 30 days.*" → live transcript, card appears, noise meter. Pass = card green → "Your mic works ✓". Fail → specific tip ("Too noisy: hold the phone 20 cm from your mouth or use earphones with a mic") + Retry + "Continue and type instead". Optional step: "Try again in your OPD later" (reminder in More).
7. **[M8 Practice]** "See what your patients see." Doctor dictates a 2-medicine plan with themselves as the patient in a language they choose → read-back → Confirm → own WhatsApp gets the consent request, plan, voice note and a reminder 1 minute later. Banner: `PRACTICE · goes only to you`.
8. **[M9 Pending verification]** Today shows a status card. New Rx works in Practice only. Push on approval: "You're verified. You can now send plans to patients."
9. **[M10 Today]** Three coach marks maximum (mic, Inbox, Patients), each dismissible, never shown again.

### 6.2 A full prescription by voice (new patient)
1. **[M10 Today]** Tap the centre mic. **[M11 Live Rx]** opens with the mic already listening (one tap total).
2. Doctor: "New patient Ramesh Kumar, 98765 43210, reminders in Telugu." → patient strip fills; Rem: "New patient Ramesh Kumar, number ending 3210, Telugu. Go ahead." If the number belongs to an existing patient with another name → sheet: "This number is saved as *R. Kumar* (12 Oct). Same person?" [Same person] [Different: check number].
3. Missing piece only: "What is Ramesh's phone number?" (asks one thing).
4. Doctor dictates medicines continuously. Each recognised medicine becomes a card within ~1 s, with a haptic tick. Cards needing input queue their questions; **Rem asks one question at a time** and only after a pause of ≥1.5 s (never talks over the doctor).
5. Doctor answers or ignores; unanswered cards stay yellow/red and are counted in the footer.
6. "Done" / "bas" / "ho gaya" → if any card is non-green, Rem says "2 cards need you" and scrolls to the first. Otherwise **[M15 Read-back]** opens and Rem reads aloud with line highlighting.
7. Optional: **[M16 Show to patient]** → patient confirms number; **[M17 Preview]**.
8. "Confirm" (voice, rules in §5.3) or tap → server re-validates → **[M18]** 10 s undo toast → returns to Today; row "Ramesh Kumar · waiting to agree".
9. Patient taps "I agree" on WhatsApp → Today row turns `✓ Sent · agreed`; no push (not urgent).

Existing patient variant: in step 1 tap the mic and say "Ramesh, 3210" or pick him in **[M12 Patient picker]**. Number and language are pre-filled and not dictated.

### 6.3 Correcting a card
**By voice**
1. "Change Amlodipine to 10" → only that card updates, flashes blue for 1.2 s; Rem: "Amlodipine changed to 10, ten milligram."
2. "Make Metformin night dose 9 PM" → night chip updates, flash; Rem: "Metformin night dose at 9 PM."
3. "Remove Amlodipine" → card collapses to an undo row `Amlodipine removed · [Undo]` (8 s); Rem: "Amlodipine removed."
4. Two changes in one sentence ("Amlodipine 10 for 60 days") → both applied, both said.
5. If a correction is itself unclear → that field goes yellow (never silently applied).

**By touch**
1. Tap a field value (e.g. the dose) → **[M13 Card edit sheet]** opens scrolled to that field, numeric keypad up.
2. Edit → Save → card updates and flashes; logged as "edited by touch".
3. Tap a time chip → **[M14 Time picker]**.
4. ⋮ on a card → Edit all fields · Remove (with undo) · Teach this word (if the name was misheard).
5. Yellow field: tap **Yes, 5 mg** (keep), **Say again** (focused listening) or **Type** (M13 on that field).
6. Look-alike: tap the full-name button. Unknown: type → "Use '<typed>' as typed" → saved to My dictionary.

### 6.4 Confirming
1. **[M15]** opens only with all cards green; Rem reads the recipient block first (name, language, last 4 digits, partner), then items, then "Say confirm, or tell me what to change."
2. Doctor checks visually; any change → sheet closes to the card, edit, then "done" again (a fresh read-back of **changed lines only**, plus recipient).
3. Confirm → button shows "Sending…" → server re-checks every card (rule 2/3 twice). Refused → sheet shows "Server found a card that needs you: Amlodipine dose" and returns to it.
4. Accepted → 10 s undo. Undo → back to the read-back with everything intact; nothing sent.
5. Network failure at Confirm → "Not sent. Your draft is saved." → Today › Needs you `⊘ Not sent`. **Never auto-retried**; the doctor must open it and confirm again (fresh read-back).

### 6.5 Handling an emergency flag
1. Patient sends "chest pain" (any language). Bot immediately replies with the 108 message (WA-13). No human is in that loop.
2. Server creates an urgent flag → push to every doctor of that clinic who treated the patient (V1: plus staff with the "urgent cover" role). Push text has no name: **"Urgent: a patient sent emergency words. Open Rem."** Distinct sound and vibration pattern; it bypasses quiet hours.
3. **[Every screen]** shows the solid urgent banner; Inbox badge turns red.
4. Doctor opens **[M24 Flag detail]**: original message, matched words, Rem's reply + read status, partner.
5. **Call Ramesh** (tel: link, works without data) / **Call Lakshmi**. Optional quick reply (WA-29).
6. **[M25 Mark handled]**: outcome chip required + optional note → flag closes, banner disappears, audit entry written.
7. Not opened in 10 min → push repeats (max 3, every 5 min). Not opened in 30 min → counted on admin A15 (counts only) and Rem Ops calls the **clinic** phone (no patient contact by Rem).

### 6.6 Adding a partner
**By voice during a prescription**
1. "Companion mode on, partner Lakshmi, 91234 56780" (+ optionally "Lakshmi in Hindi") → partner line in the patient strip with status `waiting`.
2. Rem: "Lakshmi, number ending 6780, Hindi, will be asked to confirm Ramesh's doses." Partner language defaults to the patient's and is always shown.
3. Read-back includes the partner line; Confirm.
4. New patient: the consent message names Lakshmi (WA-01). Existing consented patient: Ramesh gets WA-10b "Dr. Sharma wants Lakshmi to help confirm your doses. [Allow] [Don't allow]". **Patient decides (rule 4).**
5. After the patient allows → Lakshmi gets WA-10 (partner intro + her own consent). Status `waiting for Lakshmi`.
6. Lakshmi taps "Yes, I'll help" → status `✓ active`; partner checks start with the next dose.
7. Any "No" → status `declined by patient` / `declined by partner` shown on the patient page; the doctor isn't pushed.

**By touch later**
1. **[M20 Patient detail]** ⋮ → Partner… → **[M22 Partner sheet]**: name, phone, language.
2. Save → mini read-back ("Lakshmi, ending 6780, Hindi. Confirm?") → steps 4–6 above.
3. Remove partner → confirm dialog → Lakshmi gets "You will no longer get messages about Ramesh's medicines. Thank you for your help."

---

## 7. WhatsApp conversation design

Scripts are in English here. **Each is sent only in the language set for that person** (rule 5), from reviewed fixed strings, never machine translation. `{…}` = filled by Rem. **T** = approved template (can be sent any time). **S** = session message (only within 24 h of that person's last message). Every T message also has a session version with richer formatting.

### 7.1 Global rules
**Format and limits**
- Body ≤ 4 short lines for reminders (≈200 characters); plan ≤ 900 characters per message, split per item with "(1/2)". Never cut an item.
- Interactive and template body ≤ 1024 characters; footer ≤ 60; header ≤ 60.
- Reply buttons ≤ 3, title ≤ 20 characters **including emoji**, checked per language by the existing test.
- List message: ≤ 10 rows, row title ≤ 24, row description ≤ 72, list button ≤ 20.
- **Template variables cannot contain line breaks.** Template versions therefore put multiple medicines on one line separated by " · ". Multi-line layouts are session-only.
- Bold (`*…*`) only for the medicine name, the time and the doctor's name. No italics (hard to read in Indic scripts).
- Button order never changes: positive action first (✅ Taken / ✅ Yes / ✅ I agree), then postpone/negative, then 🔊 Listen.
- Stale taps (dose already closed) → "This was already noted ✅" (WA-08b). They never change state.

**Tone**
- Rem speaks as "I". It never pretends to be the doctor or a human, and always names the doctor ("Dr. Sharma").
- Respectful forms: Hindi "{name} जी", "आप"; Telugu "{name} గారు", "మీరు"; Tamil "{name} அவர்களே" in greetings with respectful verb forms; Kannada "{name} ಅವರೇ", "ನೀವು"; English "Hello {first name}". Address partners with the same honorific.
- Gender-neutral phrasing ("Has Ramesh ji taken the 8:30 PM medicine?"), since Rem does not store gender for messaging.
- Never advise. Never say "take it now", "skip", "double", "stop taking" or "it's fine". Rem restates only the doctor's plan.
- Numbers always as digits 0–9, also in Indic scripts. Doses with unit ("500 mg"). Times: English "8:30 PM"; Indic = day-part word + 12 h time ("रात 8:30", "ఉదయం 8:00"), as `fmtLocal` already does. Dates: "Thu 11 Dec" with localised day/month names.
- Medicine names in Latin script, as printed on the strip, followed by a native-script transliteration in brackets where the curated table has one: "Metformin (మెట్‌ఫార్మిన్) 500 mg" (MVP for the curated list; Latin only otherwise).
- Short sentences, one idea per line, no jargon ("tablet", not "tab"; "medicine", not "drug").

**Emoji cue set (fixed, taught in the welcome voice note)**
| Cue | Meaning |
|---|---|
| 🌅 | early morning / before breakfast (7:30) |
| ☀️ | morning (8:00) |
| 🌤️ | afternoon (1:30) |
| 🌆 | evening (6:00) |
| 🌙 | night (8:30) |
| 🛏️ | bedtime (10:00) |
| 🍽️➡️💊 | after food (eat, then medicine) |
| 💊➡️🍽️ | before food (medicine, then eat) |
| 💊 / 💊💊 | number of tablets (repeat up to 4, then digits: "💊 x6"); ½ tablet = "½💊" |
| ✅ taken · ⏰ reminder · 📅 visit · 🚶 walk/exercise · ⚠️ emergency · 🔊 voice |

**Serving patients who cannot read**
1. Doctor marks "Reads: No" on the patient strip (MVP). Default "Yes".
2. Consent always offers 🔊 Listen, for every patient, because consent must be informed.
3. Every plan is followed by a voice note (TTS in the patient's language, ≤ 90 s, split if longer). Its first sentence teaches the buttons: "When I send a message, press the green tick after you take the medicine."
4. "Reads: No" patients: reminders carry a third button **🔊 Listen**, which sends a ≤ 15 s voice note of that reminder. Tapping it also opens the 24 h window, so later replies can be session messages with audio.
5. One time slot per message, never two slots in one message. Emoji cues on every dose line. Tablet count drawn as pills.
6. Fixed replies (unclear, voice-note received, emergency, how to use) also exist as **pre-recorded clips by native speakers** (warmer, reviewed). They are sent after the text for "Reads: No" patients.
7. Patient voice notes are never ignored: the patient gets WA-12b and the doctor gets a playable Inbox item (MVP); transcription is V1.
8. [V1] An image header on reminder templates: a picture card (sun/moon, pill count, plate before/after) that needs no reading.

**Quiet hours:** no repeats, partner checks or missed messages between 9:30 PM and 7:00 AM unless the dose itself is scheduled in that window (then the first reminder only). Urgent replies (108) ignore quiet hours.

### 7.2 Message index
| ID | Message | To | Kind | Buttons / list |
|---|---|---|---|---|
| WA-01 | Consent request | Patient | T `rem_consent` | ✅ I agree · ❌ No · 🔊 Listen |
| WA-01c | Consent declined | Patient | S | — |
| WA-02 | Welcome + plan | Patient | S (window open after "I agree") / T `rem_plan` fallback | 💊 Today's medicines · 🔊 Hear my plan |
| WA-03 | Voice-note plan | Patient | S audio | — |
| WA-05 | Dose reminder | Patient | T `rem_dose_reminder` | ✅ Taken · ⏰ Remind later · (🔊 Listen) |
| WA-06 | Repeat reminder | Patient | T `rem_dose_repeat` | same |
| WA-07 | Remind-later acknowledgement | Patient | S | — |
| WA-08 | Taken acknowledgement (+ late, stale) | Patient | S | — |
| WA-09 | Missed | Patient | T `rem_notice` / S | ✅ I took it |
| WA-10 | Partner intro + partner consent | Partner | T `rem_partner_intro` | ✅ Yes, I'll help · ❌ No · 🔊 Listen |
| WA-10b | Patient allows a partner | Patient | T `rem_permission` | ✅ Allow · ❌ Don't allow |
| WA-11 | Partner check (+ acks) | Partner | T `rem_partner_check` | ✅ Yes, taken · ❌ Not yet |
| WA-12 | Question → "I have told the doctor" | Patient/Partner | S | — |
| WA-12b | Voice note received | Patient/Partner | S (+ audio clip) | — |
| WA-13 | Emergency reply (+ self-harm) | Patient/Partner | S | — |
| WA-13c | Partner emergency alert [V1] | Partner | T | — |
| WA-14 | Main menu | Patient | S list | 9 rows |
| WA-15 | Today's medicines | Patient | S | — |
| WA-16 | My full plan | Patient | S | 🔊 Hear plan |
| WA-17 | Send my records | Patient | S document | — |
| WA-18 | Who sees my history / stop / share | Patient | S list + buttons | rows per doctor |
| WA-18b | New doctor wants history | Patient | T `rem_permission` | ✅ Allow · ❌ Don't allow |
| WA-19 | Change language | Patient/Partner | S list | 5 rows in native script |
| WA-20 | STOP / START / "Stop reminders" | Patient/Partner | S | (menu path: 🛑 Yes, stop · Keep reminders) |
| WA-21 | Delete my data | Patient | S | 🗑 Yes, delete · ❌ No |
| WA-22 | Course complete | Patient | S / T `rem_notice` | — |
| WA-23 | Follow-up reminder | Patient | T `rem_followup` | 👍 OK · (📞 Can't come [V1]) |
| WA-24 | Plan changed by doctor | Patient | T `rem_plan_update` | 🔊 Hear plan |
| WA-25 | Reminders stopped by doctor | Patient | T `rem_notice` | — |
| WA-26 | Unknown number | Anyone | S | 🌐 Language |
| WA-27 | Unclear reply | Patient/Partner | S | context buttons |
| WA-28 | Thanks / OK / 🙏 | Patient/Partner | S | — |
| WA-29 | Doctor quick replies | Patient | S / T `rem_notice` | — |
| WA-30 | OTP for doctor login | Doctor | T `rem_otp` (auth) | Copy code |

> Template design note for the Architect: today every template is `Rem · {{1}} · Rem` with the whole message as one variable. Meta often rejects or downgrades such templates, and variables can't hold line breaks. The scripts below are written as **fixed text with small variables**, so they can be submitted as real templates.

### 7.3 Scripts

**WA-01 Consent request** (T, first contact)
```
🙏 Hello Ramesh,
*Dr. Sharma* (Sharma Clinic, Hyderabad) wants to send your medicine plan and reminders here on WhatsApp, using Rem.

If you agree:
• You get your plan and a message at each medicine time
• Dr. Sharma can see if you took your medicines
• Lakshmi will be asked to confirm your doses        ← only if a partner was added

Send STOP any time to stop.
Privacy: rem.health/p/te                               ← notice in patient's language
[✅ I agree]  [❌ No]  [🔊 Listen]
```
🔊 Listen → voice note of the same text (TTS, names included) + the same three buttons again.

**WA-01c Consent declined** (S)
```
OK. You will not get messages from Rem.
I have told Dr. Sharma's clinic.
If you change your mind, send START.
```

**WA-02 Welcome + plan** (S, right after "I agree")
```
Thank you, Ramesh. ✅
Your medicine plan from *Dr. Sharma* (Thu 27 Nov):

*1. Metformin 500 mg*
☀️ 8:00 AM · 💊 · 🍽️➡️💊 after breakfast
🌙 8:30 PM · 💊 · 🍽️➡️💊 after dinner
For 3 months (until 27 Feb)

*2. Amlodipine 5 mg*
🌙 8:30 PM · 💊
For 30 days (until 27 Dec)

*3. 🚶 Walk 30 minutes*
🌆 Every evening, 6:00 PM

📅 *Come back:* Thu 11 Dec. Bring: sugar report

I will message you at each time. After you take your medicine, tap ✅ *Taken*.
Send *Hi* any time for the menu.
[💊 Today's medicines]  [🔊 Hear my plan]
```
Doctor's free-text notes ("sugar report") appear as spoken (existing behaviour); the template fallback is the same content with items joined on one line each per message.

**WA-03 Voice-note plan** (S)
```
🔊 Your plan as a voice message:
[audio 0:48]
```
Audio script: "Hello Ramesh. This is Rem, for Dr. Sharma. Your medicines: one, Metformin 500, one tablet in the morning after breakfast, and one tablet at night after dinner, for 3 months. Two… When I send a message, press the green tick after you take your medicine."

**WA-05 Dose reminder** (T; session version shown; one message per time slot)
```
⏰ *8:30 PM* · medicine time 🌙
Ramesh, please take:
💊 *Metformin 500 mg* · 1 tablet · 🍽️➡️💊 after dinner
💊 *Amlodipine 5 mg* · 1 tablet
[✅ Taken]  [⏰ Remind later]  [🔊 Listen]      ← Listen only if Reads: No
```
Template body (one line per variable): `⏰ Medicine time, {{1}}: {{2}}. Please take: {{3}}. After taking, tap Taken.`
{{1}} = name, {{2}} = "रात 8:30", {{3}} = "Metformin 500 mg – 1 tablet, after dinner · Amlodipine 5 mg – 1 tablet".
"Taken" closes every medicine in that slot. A partial-dose path is V1.

**WA-06 Repeat reminder** (T)
```
⏰ *Reminder 2* · 8:30 PM medicines 🌙
💊 Metformin 500 mg · 💊 Amlodipine 5 mg
Tap ✅ after you take them.
[✅ Taken]  [⏰ Remind later]
```
The count ("Reminder 2", "Reminder 3") tells the patient this is not a new dose.

**WA-07 Remind-later acknowledgement** (S)
```
OK 👍 I will remind you again at *8:45 PM*.
```
(Exact time instead of "in 15 minutes".)

**WA-08 Taken acknowledgement** (S)
```
✅ Noted: 8:30 PM medicines taken. Thank you, Ramesh.
Next: ☀️ 8:00 AM tomorrow.
```
- WA-08 late (tapped after "missed"): `✅ Noted as taken at 10:52 PM.`
- WA-08b stale tap: `This was already noted ✅`
- If the partner already confirmed: `✅ Lakshmi has already told me. Thank you.`

**WA-09 Missed** (sent once, only between 7:00 AM and 9:30 PM; otherwise not sent)
```
I did not get a reply for your *8:30 PM* medicines
(Metformin 500 mg · Amlodipine 5 mg).
If you have taken them, tap ✅.
For any question, please ask Dr. Sharma.
[✅ I took it]
```
Never "take it now" or "skip it": what to do with a late dose is a clinical decision.

**WA-10 Partner intro + partner consent** (T)
```
🙏 Hello Lakshmi,
*Dr. Sharma* (Sharma Clinic) has asked if you can help *Ramesh Kumar* with his medicines. Ramesh has agreed.

If Ramesh does not reply to a reminder within 15 minutes, I will ask you: "Has Ramesh taken the medicine?" Just tap Yes or No.
You will only see the medicine name and time. Nothing else.
Send STOP any time to stop.
[✅ Yes, I'll help]  [❌ No]  [🔊 Listen]
```
- Yes → `Thank you, Lakshmi. 🙏 I will message you only when Ramesh does not reply.`
- No → `OK. You will not get messages about Ramesh.` (doctor sees "declined by partner")

**WA-10b Patient allows a partner** (T, existing consented patient)
```
Ramesh, *Dr. Sharma* wants *Lakshmi* (91234 •••80) to help confirm your doses.
Lakshmi will only see the medicine name and time.
[✅ Allow]  [❌ Don't allow]
```

**WA-11 Partner check** (T)
```
👥 Has *Ramesh* taken the *8:30 PM* medicines? 🌙
💊 Metformin 500 mg · 💊 Amlodipine 5 mg
[✅ Yes, taken]  [❌ Not yet]
```
- Yes → partner: `✅ Thank you. I have noted it and stopped the reminders.` Patient: `✅ Lakshmi told me you took your 8:30 PM medicines.`
- Not yet → partner: `OK. I will keep reminding Ramesh. Please help him if you can.`
- Patient confirms first → partner: `✅ Ramesh has taken the 8:30 PM medicines. Thank you.`

**WA-12 Patient question → "I have told the doctor"** (S)
```
🙏 Ramesh, I can only send reminders. I cannot answer health questions.
I have passed your message to *Dr. Sharma's* clinic.
📞 Clinic: 040 2345 6789
If you feel very unwell, call *108*.
```
(No promise that the doctor will reply.)

**WA-12b Voice note received** (S + pre-recorded audio clip of the same words)
```
🔊 I cannot listen to voice messages yet.
I have passed your voice message to *Dr. Sharma's* clinic.
For your medicines, tap the ✅ button on my messages.
If this is an emergency, call *108*.
```

**WA-13 Emergency reply** (S, immediate, ignores quiet hours)
```
⚠️ *If this is an emergency, call 108 now.*
📞 108 · free ambulance
I have also told Dr. Sharma's clinic.
```
- Self-harm words: `You are not alone. 🙏 Please call *Tele-MANAS 14416* (free, 24 hours) or *108* now.` + the 108 lines.
- [V1] **WA-13c to partner:** `⚠️ Ramesh has sent a message that may be an emergency. Please check on him now. If needed, call 108.` (needs legal sign-off).

**WA-14 Main menu** (S list; sent for "Hi", "menu", "help", "0", or after an unclear message when no dose is pending)
```
Body:   🙏 Hello Ramesh. What would you like?
Button: [Open menu]
Section "My medicines"
  💊 Today's medicines        — What to take today and what is done
  📋 My full plan             — All medicines from Dr. Sharma
  🔊 Hear my plan             — Your plan as a voice message
Section "My records"
  📄 Send my records          — A PDF of your medicine history
  👁 Who sees my history      — Choose which doctors can see it
Section "Settings"
  🌐 Change language          — Get messages in another language
  👥 My support person        — See or remove Lakshmi
  🛑 Stop reminders           — Stop all messages from Rem
  🗑 Delete my data           — Ask Rem to delete your data
```
9 rows ✓. Every translated row title ≤ 24 characters (checked by test).

**WA-15 Today's medicines** (S)
```
💊 *Today, Thu 27 Nov*
✅ ☀️ 8:00 AM · Metformin 500 mg
⏳ 🌙 8:30 PM · Metformin 500 mg · Amlodipine 5 mg   ← next
🚶 🌆 6:00 PM · Walk 30 minutes ✅
```
Nothing left → `✅ All of today's medicines are done. Next: ☀️ 8:00 AM tomorrow.`

**WA-16 My full plan** → resends WA-02 (current active plan only) + [🔊 Hear my plan].

**WA-17 Send my records** (S)
```
📄 Your medicine records (in Telugu).
Only you can ask for these.
[document: Rem-records-Ramesh.pdf]
```
- None yet → `No records yet.`
- Partner asks → `Only Ramesh can ask for his records.`

**WA-18 Who sees my history** (S list)
```
Body: These doctors can see your medicine history:
      • Dr. Sharma (Sharma Clinic)
      • Dr. Rao (City Hospital)
      Tap a doctor to stop sharing.
Button: [Choose]
Rows:  🚫 Stop: Dr. Sharma
       🚫 Stop: Dr. Rao
```
- Stop chosen → `OK. Dr. Rao can no longer see your history. Dr. Rao still has the prescriptions they wrote.`
- Typing "share with Dr X" keeps working (existing).

**WA-18b New doctor wants history** (T, after a second doctor sends a plan)
```
*Dr. Rao* (City Hospital) has sent you a new plan.
Can Dr. Rao also see your earlier medicine history?
[✅ Allow]  [❌ Don't allow]
```

**WA-19 Change language** (S list; rows written in their own script)
```
Body: Choose your language
Button: [Language]
Rows: English · हिंदी · తెలుగు · தமிழ் · ಕನ್ನಡ
```
Confirmation is sent in the **new** language: `OK. I will now send your messages in Telugu.` The doctor sees the new language on the patient page (no push).

**WA-20 STOP / START / Stop reminders**
- "STOP" keyword → immediate, no question:
```
You will not get any more messages from Rem.
I have told Dr. Sharma's clinic.
To start again, send START.
```
- Menu "🛑 Stop reminders" → confirm first (a tap can be accidental): `Stop all reminders from Rem? [🛑 Yes, stop] [Keep reminders]`.
- START → `Welcome back. Your reminders are on again.` (existing string)
- Partner STOP stops only the partner: `You will not get messages about Ramesh any more.` The doctor sees "partner stopped".

**WA-21 Delete my data**
```
Rem will delete your messages and reminders, and your reminders will stop.
Your doctor may keep your prescription record, as the law requires.
[🗑 Yes, delete]  [❌ No]
```
Yes → `Your request is noted. It will be completed within 7 days. I will message you when it is done.` → admin A16.

**WA-22 Course complete** (S / T)
```
✅ *Amlodipine 5 mg*: your 30 days are complete today.
As Dr. Sharma planned, reminders for it have stopped.
For any question, please ask Dr. Sharma.
```
All courses done → `✅ All reminders from Dr. Sharma's plan are complete. Send Hi any time for the menu.`

**WA-23 Follow-up reminder** (T, 9:00 AM the day before)
```
📅 Reminder: your visit to *Dr. Sharma* is *tomorrow, Fri 12 Dec*.
Please bring: sugar report
📍 Sharma Clinic, Road No. 3, Banjara Hills
📞 040 2345 6789
[👍 OK]  [📞 Can't come]          ← "Can't come" flags the clinic [V1]
```

**WA-24 Plan changed by doctor** (T)
```
*Dr. Sharma* has changed your medicine plan.
Please follow this new plan. The old reminders have stopped.
```
…followed by WA-02-style items and the voice note.

**WA-25 Reminders stopped by doctor** (T)
```
*Dr. Sharma* has stopped your medicine reminders.
For any question, please call the clinic: 📞 040 2345 6789
```

**WA-26 Unknown number** (S; reply in the script of their message, else English)
```
🙏 Hello. This is *Rem*, a medicine reminder service used by doctors.
I have no plan for this number. If your doctor uses Rem, please ask the clinic to add you.
⚠️ For an emergency, call *108*.
[🌐 Language]
```
Never reveals whether a number belongs to a patient. The text is deleted after 30 days (purpose limitation).

**WA-27 Unclear reply**
- Dose pending (S):
```
Sorry, I did not understand. 🙏
After you take your *8:30 PM* medicines, tap ✅.
[✅ Taken]  [⏰ Remind later]
```
- Partner check pending → same with [✅ Yes, taken] [❌ Not yet].
- Nothing pending → WA-14 menu.
- Every unclear free text is also flagged to the doctor as a question (existing), except WA-28 social replies.

**WA-28 Thanks / OK / 🙏 / 👍 without a pending dose** → reply `🙏` only; no flag. (👍 with a pending dose = Taken, existing behaviour.)

**WA-29 Doctor quick replies** (fixed, pre-translated; the doctor taps one in M24)
1. `Dr. Sharma has seen your message.`
2. `Dr. Sharma asks you to call the clinic: 📞 040 2345 6789`
3. `Dr. Sharma asks you to come to the clinic.`
[V1] the doctor records a short voice reply (the doctor's own voice and words).

---

## 8. Visual system

Keeps today's look: slate neutrals, emerald brand, amber/rose status, white cards on `slate-100`. Defined as Tailwind v4 `@theme` tokens (the project already uses `@import "tailwindcss"`).

### 8.1 Colour tokens
| Token | Tailwind | ≈ Hex | Use |
|---|---|---|---|
| `bg` | slate-100 | #f1f5f9 | App background (as today) |
| `surface` | white | #ffffff | Cards, sheets |
| `surface-muted` | slate-50 | #f8fafc | Transcript, table stripes |
| `border` | slate-200 | #e2e8f0 | Dividers, card borders |
| `text` | slate-900 | #0f172a | Body |
| `text-muted` | slate-600 | #475569 | Secondary (7.6:1) |
| `text-subtle` | slate-500 | #64748b | Meta, interim transcript (4.8:1). **slate-400 is never used for text** (2.6:1; today's interim transcript and placeholders must change) |
| `primary` | emerald-700 | #047857 | Primary buttons, links, idle mic (5.5:1 with white). **Change from today's emerald-600** (3.8:1 fails AA for 14px button text) |
| `primary-hover` | emerald-800 | #065f46 | Hover/pressed |
| `primary-soft` | emerald-50 | #ecfdf5 | Rem's lines, selected rows |
| `info` | indigo-700 on indigo-50 | #4338ca / #eef2ff | Toasts (as today) |
| `changed` | blue-100 flash | #dbeafe | Card changed (existing `.flash`) |
| `offline` | slate-700 | #334155 | Offline bar, white text |

### 8.2 Status (always icon + word + colour)
| Status | Icon (Lucide) | Word | Text / bg | Stripe |
|---|---|---|---|---|
| Clear (green) | `check-circle-2` | CLEAR | emerald-800 / emerald-50 | emerald-500 |
| Check (yellow, unclear value) | `help-circle` | CHECK | amber-800 / amber-50 (6.8:1) | amber-400 |
| Choose (look-alike) | `arrow-left-right` | CHOOSE | amber-800 / amber-50 | amber-400 |
| Needs input (red) | `alert-octagon` | NEEDS INPUT | rose-700 / rose-50 (5.9:1) | rose-500 |
| Urgent | `siren` | URGENT | white / rose-700 (6.2:1) | — (solid) |
| Sent / delivered / read | `check` / `check-check` | Sent · Delivered · Read | slate-600; read = emerald-700 | — |
| Failed | `alert-triangle` | Failed | rose-700 | — |
| Consent | `clock` / `check` / `x` / `ban` | Waiting · Agreed · Declined · Stopped | chip | — |
| Adherence | ✓ / P / L / ✗ / · / ─ | taken · by partner · late · missed · due · none | emerald-700 / emerald-700 outline / amber-800 / rose-700 / slate-500 | — |

Stripes are decorative extras (amber-400 on white is below 3:1); the badge carries the meaning. Red/green is never the only difference, which matters because deuteranopia is common.

### 8.3 Typography
- **Mobile app:** system fonts only (Roboto + the Android system Noto Indic fonts). No font download.
- **Web and admin:** Noto Sans (Latin) + Noto Sans Devanagari / Telugu / Tamil / Kannada, self-hosted, subset, `font-display: swap`, loaded per script via `unicode-range` (a Telugu font loads only when Telugu text appears). Admin IDs use `ui-monospace`.
- Scale (mobile sp / web px): 12 meta (Latin only) · 14 small · **16 body** · 18 card title · 20 section · 24 screen title · 32–40 big numbers (Show to patient).
- Indic text is set **one step larger** than Latin at the same role (body 18 instead of 16) and **never below 14**.
- Line-height: Latin 1.5 · Devanagari 1.6 · Tamil 1.7 · **Telugu and Kannada 1.8** (tall vowel signs and stacked conjuncts).
- Never use fixed heights or `truncate` on Indic labels: wrap instead. Buttons grow vertically.
- `tabular-nums` for times, doses, phone numbers and counts. Phone numbers grouped "98765 43210".
- Doses on screen are digits + unit only. Digits + words ("500, five hundred") are for the spoken read-back and the read-back sheet.

### 8.4 Spacing, shape, elevation
- 4 px grid. Mobile gutter 16. Card padding 12–16. Gap between cards 8–12. Gap between adjacent touch targets ≥ 8.
- Radius: buttons 8 (rounded-lg), cards 12 (rounded-xl), sheets 16 top (rounded-t-2xl), mic and chips full.
- Elevation: cards `shadow-sm`; sheets and sticky footer `shadow-lg`; nothing else.

### 8.5 Components
| Component | States / variants |
|---|---|
| **Mic button** (80 dp mobile, 64 px web) | Idle (emerald-700, "Tap to speak") · Listening (rose-600, pulse ring, live level bars, "Listening… tap to pause") · Focused listening (chip "Listening for: Amlodipine · dose") · Understanding (spinner ring) · Rem speaking (speaker icon, "Tap to interrupt") · Too noisy (amber ring, "Too noisy: move closer or type") · Blocked (slate-300, crossed mic, "Mic blocked · Fix") · Offline (cloud-off, "Speech needs internet: type below") |
| **Prescription card** | Clear · Check · Choose · Needs input · Changed (flash) · Removed (undo row) · Read-only sent · Superseded (struck-through, "replaced 2 Dec") |
| Field resolver (inside card) | Yes-keep · Say again · Type |
| **Look-alike chooser** | 2–3 equal buttons, Tall Man names, grey class hint, "Something else" |
| Time chip | slot icon + time + food relation; tap → time picker |
| Chips | Language (native script + English), consent, partner status, delivery ticks, "Reads: No" |
| Banners | Urgent (persistent, not dismissible) · Offline (persistent) · Outbound paused by Rem · Noisy (transient) · Practice mode |
| Sheets | Read-back · Card edit · Time picker · Patient picker · Partner · Mark handled · Show to patient (full screen) |
| Toasts | Undo send (10 s countdown) · Removed (undo 8 s) · Saved · Error + Retry. Critical facts are never in a toast alone; they also appear in Today. |
| Dialogs | Destructive confirm (Stop reminders, Remove partner); admin typed-confirm |
| Patient preview | WhatsApp-style bubbles (the only place WhatsApp colours #075e54 / #efeae2 / #d9fdd3 appear) |
| Adherence | 7-day strip, heatmap, per-medicine bar, dose timeline |
| Skeletons, empty states | per screen (§4) |

### 8.6 Dark mode
**Decision: light only in MVP** for all surfaces. Reason: bright OPDs, and a status palette tested once is safer than two. Mobile follows the system dark setting in **V1** (night flag checks); tokens are named by role so dark is a token swap. Admin console stays light.

### 8.7 Motion and haptics
- Card appears: fade + 8 px rise, 150 ms. Card changed: existing blue flash, 1.2 s. Sheet: slide 250 ms ease-out. Mic: existing pulse, 1.2 s loop.
- `prefers-reduced-motion`: no pulse (static 4 px ring + "Listening" text), no slides (fade only), flash becomes a 2 s static outline.
- Haptics (mobile): tick when a card is added; double buzz when a card needs input; long buzz on "Sent". They help in noise.

---

## 9. Accessibility and real-world conditions

### 9.1 WCAG 2.2 AA commitments
- Contrast 4.5:1 for text, 3:1 for UI parts and focus rings (tokens above).
- **Targets ≥ 48 dp on mobile** (above the 24 px minimum in 2.5.8), ≥ 8 dp apart. Today's `sm:min-h-9` (36 px) desktop buttons stay ≥ 36 px on web only.
- Focus visible: 2 px emerald-700 outline, 2 px offset. **Focus not obscured (2.4.11):** sticky footers set `scroll-padding-bottom` so a focused card is never hidden.
- No drag-only actions (2.5.7): remove has a button; no swipe-only gestures.
- Accessible authentication (3.3.8): OTP autofill and paste allowed; no puzzles.
- Redundant entry (3.3.7): an existing patient's number and language are never asked again.
- Consistent help (3.2.6): Help is always in More (mobile) and the sidebar (web).
- Status messages (4.1.3): card status changes and "Sent" are announced via polite live regions.

### 9.2 Screen readers (TalkBack, NVDA)
- A card reads as one unit: "Amlodipine. Check. Dose 5 milligram, heard unclearly. Actions: Yes keep 5 milligram, Say again, Type."
- The chooser reads: "Which medicine? Heard metaprolol. Metformin, diabetes. Metoprolol, BP and heart." (Tall Man casing is not spelled out.)
- When a screen reader is on, Rem's spoken lines are not duplicated into a live region (the TTS already speaks them); the transcript remains readable by swiping.
- Every icon-only control has a label; emoji in doctor UI are `aria-hidden` with text beside them.

### 9.3 Large text and small screens
- Supports Android font scale up to 200% and browser zoom to 200%. At ≥ 130%, card fields stack vertically; tab labels wrap to 2 lines; the mic never shrinks below 64 dp.
- Baseline device: 360 × 640 dp, 2 GB RAM, Android 10, Chrome. No horizontal scroll at 320 px.

### 9.4 Low bandwidth
- App shell cached; Today and Patients render from cache first, then refresh ("Updated 2 min ago").
- No images on hot paths; charts on mobile are text/symbol strips, not chart libraries.
- Budgets: web initial JS ≤ 250 KB gzip; Today interactive ≤ 2 s on a slow 4G after first load; each API response for a list ≤ 50 KB.
- Speech on a weak network: a small signal indicator sits beside the mic. If streaming stops mid-dictation: "Connection lost. What you said up to here is kept. Type the rest or try again." Cards already made remain.
- Voice notes in Inbox load on tap only.

### 9.5 Offline behaviour (doctor mobile app)
| Capability | Offline? | Notes |
|---|---|---|
| Open app, Today, Patients, recent patient plans | ✓ read-only | Encrypted on-device cache of the last 7 days; "Offline · last updated 9:41" |
| Dictate | Only with on-device speech | Otherwise the type box (same flow) |
| Build cards (rule parser) | ✓ | The rule parser already runs on device |
| Read-back (device TTS) | ✓ | |
| **Confirm & send** | **✗ never** | Button disabled: "Offline: can't send. Draft saved." No queue-and-send-later; the doctor must know the patient has nothing yet |
| Drafts | ✓ | Shown as `⊘ Not sent` in Today; reopening runs a fresh read-back |
| Mark flags handled, quick replies | ✗ | Others in the clinic must see the true state |
| Call patient / partner from a flag | ✓ | `tel:` needs no data |
| Teach a dictionary word | ✓ | Syncs later (low risk) |
| Settings | ✗ | Except app lock |
| Back online | — | Banner: "Back online. 1 draft not sent · Open" |

Web: no offline PHI storage (nothing in `localStorage`; today's demo state must not carry over to production). Offline shows a bar and disables actions; an in-progress draft is kept in memory only.

### 9.6 Noise
- Noise meter in the mic area; "Too noisy" after 8 s of no usable speech or two low-confidence finals in a row.
- Focused re-ask (one field) and type fallback always on screen.
- **Visual read-back:** karaoke highlighting, so the doctor can read along when they cannot hear Rem.
- Voice confirm rules (§5.3) and the 10 s undo protect against chatter triggering a send.
- Headset/Bluetooth mic detected and shown ("Using: earphone mic"); recommended in onboarding.
- Rem's voice volume follows media volume; a "Rem speaks back" toggle allows silent mode (text only).

### 9.7 Shared clinic computers and lost phones
- Web: lock after **15 min idle** (owner can set 5–30); **Lock** button in the top bar; lock screen shows no PHI; unlock with a 6-digit PIN per device; 5 wrong → full OTP login. Session max 12 h on web.
- Mobile: app lock (biometric/PIN) after 5 min in background; Android `FLAG_SECURE` on PHI screens (no screenshots, blank in recents); 30-day session.
- Notifications on the lock screen never show patient names or message text.
- "Log out everywhere" in Security; admin can revoke a doctor's sessions on request.
- Printing (V1) adds a footer "Printed by Dr. Sharma · 27 Nov 10:20".

---

## 10. Super admin UX rules

1. **No PHI by default.** Patients appear as pseudonymous IDs (`P-7F3K`); phones as `+91 ••••• ••321`; no names, medicines, transcripts or message text in any list, search result, export or log view. Counts and statuses only.
2. **Support lookup is exact-match only:** a full phone number returns metadata (ID, clinic, consent, opt-out, last delivery status). No partial or fuzzy search; the response time is the same for "no match".
3. **No impersonation.** There is no "log in as doctor". Support sees a doctor's configuration and delivery health, never their patients.
4. **Break-glass, the only path to PHI:**
   - Request form: scope (one patient, or one clinic), reason category (patient support ticket · safety incident · legal request · delivery debugging), ticket/reference ID, free text ≥ 20 characters, duration (15 / 30 / 60 min, max 60).
   - Clinic-wide scope needs a **second approver** (Owner role). Patient scope is self-approved by Support lead/Owner only.
   - While active: a **solid rose banner across the top of every console page** with scope, reason, countdown and **End now**; a diagonal watermark with the admin's name and session ID on PHI views; copy/export disabled.
   - Every PHI view is a separate audit entry. Session end → summary to the Rem DPO, and the **clinic owner is told** in their Inbox: "Rem support viewed records of 1 patient on 27 Nov for: ticket #4412."
   - Auto-expires; extending means a new request with a new reason.
5. **Dangerous actions are guarded, explained and reversible where possible:**
   | Action | Guard |
   |---|---|
   | Suspend clinic | Impact preview ("312 patients have active reminders"). Choice with safe default: **Block new prescriptions, keep patient reminders running** (patients mid-course must not lose reminders) vs Stop everything. Typed clinic name + reason; "Stop everything" needs a second approver; clinic owner told |
   | Deactivate doctor | Reason; their active plans keep running; their patients stay visible to the clinic owner |
   | Rotate template | Side-by-side old/new text per language; blocked until every language of the new version is approved; schedule time; one-click roll back for 7 days |
   | Publish medicine dictionary / safety words / patient strings | Diff view; second reviewer (clinical for medicines, native speaker for strings); versioned; roll back |
   | Pause all outbound | Typed "PAUSE ALL OUTBOUND", reason, second approver; banner appears on every doctor app ("Rem has paused messages. Reminders will resume automatically."); resume is one click with the same banner removal |
   | Fulfil erasure | Shows what will be deleted and what is retained by law; typed patient ID; clinic informed |
6. **Every admin action is audited** (actor, role, action, target ID, reason, before/after, IP, time). The audit log is append-only; Auditors can export it.
7. **Environment is always obvious:** `PRODUCTION` rose badge and a thin rose top border; staging is amber.

---

## 11. Design deliverables and open questions

### 11.1 Deliverables for front-end implementation
1. **Design tokens** as a Tailwind v4 `@theme` block (colours, status, radii, spacing, type scale, Indic line-heights) + a JSON copy for the mobile app.
2. **Component specs** with every state in §8.5: anatomy, sizes, tokens, ARIA roles/labels, keyboard behaviour, haptics.
3. **Screen specs** for every screen in §4 at 360 × 800 (mobile) and 1280 / 1440 (web, admin), each with empty / loading / error / offline variants.
4. **Clickable prototype** of flows 6.1–6.6 for a usability test with 5 doctors in real OPD noise (pass bar: a 3-medicine prescription with one yellow and one look-alike card confirmed correctly in ≤ 90 s, zero wrong sends).
5. **Copy deck:** doctor UI strings (English), Rem's spoken prompts (≤ 12 words each, same wording every time), push notification texts, all WhatsApp scripts in §7 per language with character counts and the ≤ 20 / ≤ 24 checks, template submission sheet (text, variables, samples, category).
6. **Audio list:** pre-recorded clips per language (consent explainer, how to use, unclear, voice-note received, emergency) + TTS voice settings per language.
7. **Emoji cue and Tall Man specs:** the cue table (§7.1) and the Tall Man forms for every look-alike pair, delivered as dictionary data.
8. **Icon list** (Lucide, MIT): mic, mic-off, check-circle-2, help-circle, arrow-left-right, alert-octagon, siren, check, check-check, alert-triangle, clock, ban, wifi-off, cloud-off, lock, phone, volume-2, users, calendar, pill.
9. **Accessibility checklist** + device test matrix (Redmi-class 2 GB Android 10, Samsung M-series Android 13, Chrome on Windows 10 with laptop mic and headset; TalkBack; 200% font).
10. **Flow diagrams** for consent chains (patient → partner → per-doctor history) and the 24 h window (template vs session).

### 11.2 Open design questions (with recommended default)
| # | Question | Recommended default |
|---|---|---|
| Q1 | Show a grey drug-class hint ("diabetes" / "BP, heart") on the look-alike chooser, given rule 1? | **Yes**, doctor-only, curated in the admin dictionary, never in patient messages. It lowers the chance of a hurried wrong tap and recommends nothing. |
| Q2 | Reminders per time slot (one message, "Taken" = all) or per medicine? | **Per time slot**, up to 4 medicines listed; a partial-dose path in V1. Per-medicine floods elderly patients (4 meds × repeats). |
| Q3 | How many repeats per dose before it feels like spam? | **4 messages max** (0, +15, +30, +60 min), partner at +15, missed at +2 h. Today's every-15-min-for-2-h can send 8. |
| Q4 | Native Android app or installable web app (PWA/TWA) for MVP? | **Design is identical either way**; MVP may ship as a PWA if push, mic and app lock work. Native when on-device speech or `FLAG_SECURE` is needed. |
| Q5 | Accept "okay" / "theek hai" as a voice confirm? | **No.** Only explicit phrases ("confirm", "send", "okay send", "haan bhejo") with the read-back sheet open and the read-back finished or paused. |
| Q6 | Doctor UI language at MVP? | **English UI**, with patient-facing previews in the patient's language; Hindi UI in V1. |
