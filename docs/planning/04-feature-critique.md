# 04 — Feature critique (Feature Critic)

Targets: `01-features.md` (main), `03-architecture.md` (second), `02-design.md` (consistency only).
Every code claim below was checked against the repo at `/Users/ananthadatta/Desktop/Rem` (commit 4663acb). The Meta pricing claim was checked against Meta's own pricing page (developers.facebook.com/docs/whatsapp/pricing, read 2026-11-27).
Release tags as in the brief: **MVP** = first paid pilot · **V1** = about 3 months later · **Later**.

---

## 1. Verdict

1. 01 is thorough and mostly follows the rules, but it is a V1 spec labelled MVP: about 45–55 dev-weeks against a pilot of 1–2 doctors. Its WhatsApp cost model is out of date (Meta has charged for in-window messages since 1 Oct 2026, verified), so its price of ₹1,499 for 100 patients loses money.
2. 03 is sound engineering sized for 200 doctors, not 2. Server-side streaming STT, GCP HA/IAP/KMS/Terraform, pg-boss with leader locks and a break-glass viewer add about 8–10 dev-weeks with no value for the pilot. Its schema also breaks 01's shared-phone model and rule 4.
3. Approve only after six blockers are fixed. Two are bugs in today's code: emergencies get silence, and one doctor can see another doctor's plans. The other four are the shared-phone schema, the partner emergency alert, schedules the parser cannot handle, and the number of templates and languages. Then cut to the MVP in §6, about 19 dev-weeks (range 16–23).

---

## 2. Product-rule violations

### 2.1 Violations and bends found in 01 / 03

| # | Rule | Where | Quote | Problem | Fix |
|---|---|---|---|---|---|
| R1 | 2 | 01 §0.3 C12 | "Port PLAN.md A5 #3 (supersede) to the server." | The server silently cancels an earlier course of the same medicine. The doctor's read-back never shows that cancellation, yet the patient gets "plan changed" and the old reminders stop. A change reaches the patient that the doctor never confirmed. | The read-back must list "Replaces: Amlodipine 5 mg from 12 Oct". Supersede only inside the same clinic, and only courses shown in that read-back. Never touch another clinic's course. |
| R2 | 2 (literal wording) | 01 §3.2 E1, E5 | QR check-in sends a language list, consent and a name prompt "all before the consult". The unknown-number notice also goes out before any confirm. | Rule 2 says "Nothing reaches the patient until the doctor confirms the read-back." These are replies to messages the patient started, not prescription content, but the wording is broken. | The owner rewords rule 2 as: "No prescription content reaches a patient before the doctor confirms the read-back. Replies to messages the patient sends are allowed." Get sign-off before building any flow that runs before the consult. |
| R3 | 3 | 01 §3.4 "yes / ok (bare)" | "Exactly one slot pending → taken." | "ok" or "theek hai" after a reminder often means "ok, I will take it". Recording it as taken is a guess. The SPEC's list of taken replies (SPEC step 7) does not include "ok". | A bare yes/ok gets buttons: "Did you take your 8:30 PM medicines? [Taken] [Not yet]". A thumbs-up reaction stays "taken", because the SPEC lists 👍. |
| R4 | 4 | 01 §4.1 | "Doctor changes partner \| New invite to the new partner." (B9 also adds a partner to an already-consented patient without asking the patient.) | The partner will see medicine names. The patient was never asked about the new person. | Use 02's WA-10b: whenever a partner is added or changed after the first consent, the patient taps "Allow" before the partner is invited. |
| R5 | 4 | 01 §3.6 Grouping | "With 2+ clinics, each line ends with "(Dr Rao)"." The partner check goes out "after a pending slot". | One slot merges medicines from several clinics. Lakshmi was added by Dr Sharma, but her partner check then shows Dr Rao's medicines. | Group reminders per clinic, not across clinics (03's `ReminderGroup` per `ClinicPatient`). A partner check lists only items from the clinic that added that partner. |
| R6 | 4 | 03 §5.3 | `SharingGrant { contactId ... }`, `ConsentRecord { contactId ... }`, `Contact { phoneHash @unique }` | Consent and sharing hang off the phone, not the person. On a family phone, Sita's "I agree" and her sharing grant also cover Ramesh. | Blocker B3. |
| R7 | 4 | 01 §4.2 vs §4.1 | The partner invite says "You will only see the medicine name and time". §4.2 then sends "Ramesh sent an urgent message to Rem at 2:07 AM. Please check on him now." | The notice to the partner is contradicted, and the patient's agreement is bundled into the service consent ("agrees to both with the same tap"). | Ruling 3 below. |
| R8 | 4 | 01 §5.12 | "MVP: platform admin approves (self-approval allowed only with a mandatory reason…)" | A Rem staff member can read patient health data on their own authority. | MVP has no break-glass viewer at all (§6.4). V1 needs approval from the clinic owner or a second admin. |
| R9 | 1 (bend) | 01 §3.8 "Replies after a course ends" | "> 90 days → "Please contact {clinic} on {phone}", no flag." | Rule 1 says the bot "flags them to the doctor". This bend is reasonable because the care relationship may have lapsed. | Keep it, but list it in the owner questions for explicit sign-off. |
| R10 | 5 | 03 §5.3 | `ClinicPatient { language Lang ... }` (per clinic) | A patient of two clinics could have two languages. Menu and safety replies would then have no single "set language". | Language belongs to the person (01 C2). Store it on the profile (B3). |
| R11 | 1, 3 + safety | Today's code, not covered by 01's change table | — | Emergencies get silence for patients who are not consented. | Blocker B1. |
| R12 | 4 | Today's code, not covered by 01 or 03 | — | Doctor B can read Doctor A's plan texts. | Blocker B2. |

### 2.2 Contested decisions: final rulings

**Ruling 1: sharing per clinic vs per doctor (rule 4).**
- Evidence: the owner's own SPEC model is per doctor (`docs/SPEC.md` line 56: `sharing: { allowedDoctorIds }`; line 81: "share with Dr. X"). 01 D2 and 03 §5.2 change this to per clinic. 02 line 22 still assumes "Per-doctor history permission … MVP". 01 D1 has exactly one doctor per clinic in MVP, so the two models only differ once clinics have several doctors (V1).
- Why per-clinic-only fails rule 4: the patient cannot hide from one named doctor in a multi-doctor clinic. Example: a patient does not want Dr Kumar, a family acquaintance and partner in the clinic, to see her psychiatric medicines. A clinic-wide grant gives her no way to say so.
- **Ruling:** the grant holder is the clinic, which is the fiduciary named in the consent.
  - **MVP:** the consent text and the "Who can see" list name the doctor and the clinic ("Dr Sharma, Sharma Clinic"), because every MVP clinic has one doctor.
  - **V1, multi-doctor clinics:** the "Who can see" list shows each current doctor by name, and the patient can "Hide from Dr Kumar".
    - A hidden doctor loses T2 data (adherence, replies, other clinics' plans) for that patient. They still see only the prescriptions they wrote themselves (T1).
    - P0 safety alerts still go to the clinic. Alerts carry no health data, and the message content opens for the doctors who are not hidden.
    - "Share with Dr X" still resolves to Dr X's clinic, confirmed with a button.

**Ruling 2: capping reminders vs the SPEC's "repeat every 15 minutes until 2 hours".**
- What the SPEC and code do today: SPEC step 7 says "No reply: repeat every 15 min … After 2 h unconfirmed → missed". The code (`server/scheduler.ts`, `REPEAT_MIN = 15`, `MISSED_MIN = 120`, one `DoseEvent` per medicine) sends up to 8 patient messages per medicine and 7 partner checks per medicine. Three medicines at 8:00 can mean 45 messages in one morning.
- Cost claim checked: 03 F2 says "utility templates sent inside the 24-hour window are now charged, and free-form ('service') messages are charged after the first 1,000 per number per month". 03 cites it only as "Meta WhatsApp pricing docs", with no link or quote, and adds "Sources disagree". **I checked Meta's pricing page. The claim is correct.** Charging resumed on 1 Oct 2026 for utility messages sent inside the window and for service messages, with 1,000 free service messages per number per month. On one shared number that allowance is gone in a day. 01's "Inside the window, session messages are free" (§0.2, §3.6) is out of date.
- Safety: for the medicines an OPD pilot manages (mostly once- or twice-daily chronic drugs), repeats after the second one add little. Patients who have not seen the first two will not see the fourth. Read receipts and the partner check are better signals.
- Annoyance and block risk: blocks on the shared number lower the quality rating for **every** clinic (03 §12.5). Under 01's cap (4 per slot, plus 2 partner checks), an elderly patient with 3 slots a day can still get 18 messages.
- **Ruling (MVP default):**
  - Patient reminder at T and one repeat at T+30, so at most 2 messages per slot.
  - "Remind later" moves that single repeat to now+30 min and is allowed once.
  - At T+120 the slot is marked missed **silently**: no "missed" message to the patient, so 02's WA-09 is dropped. A late "Taken" is still accepted until the next dose or 12 h.
  - An opted-in partner gets one check at T+45.
  - From 22:00 to 07:00, no repeats and no partner checks. The first reminder still goes at the doctor's time.
  - **V1:** a per-plan "persistent" option (T, +15, +30, +60; partner at +15 and +45) that the doctor chooses for serious conditions. Because the doctor chooses it, rule 1 holds.
  - The owner must sign off (01 Q1), because this changes the SPEC.
- Expected cost: about 2 messages per slot (reminder plus "Noted", or two reminders), so about 120 per patient per month at 2 slots a day, which is about ₹14–18 per active patient per month (verify against Meta's INR rate card).

**Ruling 3: partner "please check on them" alert on an emergency.**
- DPDP s.7(d) allows processing to respond to a medical emergency. A keyword hit is not an established emergency, though. The classifier errs wide on purpose (01 §8.4: "A false positive is acceptable"). For example, `src/lib/bot.ts` line 98 `OVERDOSE … \d+ tablets` turns "I took 2 tablets" into an emergency.
- A 108 reply to a false positive costs nothing. A 2 AM alert to a family member costs trust, and for self-harm words it can expose a patient to the person harming them.
- The alert also contradicts the partner's own invite ("You will only see the medicine name and time"), and the patient's agreement is bundled ("agrees to both with the same tap").
- **Ruling:** not in MVP. This matches 02 line 30: "Partner emergency alert | V1 | Needs legal check".
- V1 allows it only with all of the following:
  - (a) a separate explicit opt-in by the patient, as its own question with No as the default;
  - (b) disclosure in the partner invite, and the partner's own agreement;
  - (c) a confirm step: after the 108 reply, "Shall I ask Lakshmi to check on you? [Yes] [No]". Send on Yes, or automatically after 5 minutes without a reply (in case the patient is incapacitated);
  - (d) a measured false-positive rate on a labelled message set before switching it on.

**Ruling 4: clinics still seeing messages after the patient revokes sharing.**
- 01 §1.2 says directed messages reach the clinic "even without sharing". But 01 §3.8 contradicts this for voice notes: "the clinic can play the audio only with *own* scope", so a possible emergency voice note becomes unplayable.
- **Ruling:** after a revoke, the clinic sees only messages the patient **deliberately sends to the doctor**:
  - (a) "Message my doctor" texts;
  - (b) emergency and self-harm messages (P0, s.7(d));
  - (c) auto-classified medical questions only after the bot asks "Send this to Dr Sharma? [Send] [Don't send]", never silently;
  - (d) voice notes as a P1 flag saying "voice note received — please call", with no audio in MVP;
  - (e) "unclear" chatter is never forwarded.
- Earlier threads, adherence and earlier flag texts are hidden. Resolved flags keep only their kind, date and the doctor's outcome.
- When the patient revokes, the bot says: "If you message your doctor through Rem, the doctor will see that message."

**Ruling 5: clinic QR check-in in MVP vs doctor-dictated numbers.**
- 01 D5's cost argument is false: the QR flow "makes the first messages free (24-hour window open)". A `wa.me` link from a poster does not open Meta's free entry-point window. Per Meta's page, only click-to-WhatsApp ads do. Since 1 Oct 2026, in-window messages are charged.
- What is left of the case: proof that the number is the patient's, the patient's own opt-in, and the patient choosing their own language. Poster check-in pays for these with a front-desk habit, a 24-hour lifecycle for check-in data, a check-in list, code rotation, rate limits and a consent flow before the consult (about 2 dev-weeks).
- **Ruling:**
  - **MVP:**
    - An optional per-visit "Scan to connect" QR on the doctor's phone after Confirm (03 §4.4; 02 M16 moved from V1 to MVP). The patient sends "JOIN <code>", picks a language from a list in the chat, then taps I agree. This takes about 3 dev-days and delivers all three benefits. It also catches patients whose WhatsApp is on a different SIM.
    - The typed or dictated number stays a first-class path, with 02's "Show to patient" number check and the consent template.
    - A minimal front-desk "Today's list" (§5) replaces the poster for getting numbers in before the consult.
  - **V1:** poster check-in, together with the full front-desk role.

**Ruling 6: retention periods** (lawyer sign-off still required, 01 Q6).

| Data | 01 §8.2 says | Ruling | Reason |
|---|---|---|---|
| Confirmed plans | 3 y after last plan; legal hold on erasure ("IMC regulations: 3 years") | Keep 3 y after the last plan for the clinic's own view. **On erasure, no automatic legal hold:** the clinic chooses keep or delete within 7 days (03 §9.1 decision endpoint). The default is delete after offering the clinic a PDF of its own plans. | IMC Regulations 1.3.1 cover *indoor* patients' records and bind the doctor, not Rem. The doctor's paper prescription is the record of record (01 B13 makes Rem a prescription writer only "Later"). |
| Dose events | 3 y | 1 y after the course ends, then monthly adherence counts only | Nobody needs per-dose timestamps after a year |
| Dictation transcript | 1 y | **90 days**, with phone digits removed when stored. The read-back text is stored with the plan and kept as long as the plan. | The read-back is the confirmed record. The transcript is only needed for the weekly safety audit and fresh disputes. |
| Dictation audio | "deleted after processing (≤24 h)" | **Never written to disk** | Streaming STT needs no storage, and "≤24 h" invites a temp bucket |
| Inbound messages, flag texts, notes | 1 y after course end | Keep | — |
| Outbound message text | 1 y; metadata 3 y "for billing" | Text 90 days (it can be rebuilt from plan + template); per-message metadata 1 y; **aggregated usage 8 y** | GST record-keeping applies to invoices and usage totals, not per-message rows |
| Consent records | relationship + 3 y | Keep | Burden of proof is on the fiduciary |
| Audit log | 3 y | Keep | DPDP Rules require at least 1 y of logs |
| Consent never answered | phone 30 d; "plan kept as the clinic record" | **Phone and held plan both deleted at 30 d** | The data never served its purpose. Keeping a named health record of someone who never agreed is hard to defend. |
| Erasure tombstone | 3 y | **60 days** | Its only job is to re-apply erasure after a backup restore (backups age out in 35 d). It is not a do-not-contact list, because any new contact needs fresh consent anyway. |
| Backups | 30 d | **35 d** (7 d point-in-time restore + 30 daily, per 03), stated in the privacy notice | Make the notice match the infrastructure |
| Erasure cooling-off | 48 h | Keep a 48 h cancel window, executed within 7 days (manually in MVP) | 02 says "within 7 days", which is consistent |

**Ruling 7: one phone shared by up to 3 patients.**
- Keep it in **MVP**, capped at 3. Elderly couples sharing one smartphone, or a son's phone used for both parents, are routine in chronic-disease OPDs. Today's code merges them: `routes.ts` line 70 returns 409, `confirmName` attaches the new visit to the old record without renaming it, and if the first names match there is no prompt at all.
- Conditions:
  - (a) The data model is per profile, not per phone (B3).
  - (b) Consent wording is neutral: "Dr X wants to send medicine reminders **for {name}** to this number. Anyone using this phone will see them." The same wording covers children and elderly parents.
  - (c) In the room, the doctor attests that the phone holder is family and the patient agreed.
  - (d) Linking profiles across clinics is asked of the phone holder ("Is this for Ramesh, who already gets reminders, or someone new?"), never inferred from names (rule 3), and never revealed to the second clinic (01 C1).
  - (e) Each profile has its own reminder group. Two people means two messages at 8:00, each starting with the name.
  - (f) Ambiguous free text gets name buttons.
  - (g) STOP stops every profile on the phone. Erasure works per profile.

---

## 3. Blockers

**B1 — Emergencies get silence in today's code, and 01's change table does not fix it.** (patient harm)
- Where:
  - `server/inbound.ts:49` `if (!who) return; // unknown number: never reply to strangers`
  - `:103` `if (side === 'patient' && p.consent !== 'given') return;` runs **before** the emergency branch at `:113`.
  - `:105` the voice-note reply (`S.audioReply`) has no 108 line.
  - `:115` sends "Please ask {doctor}" before the 108 line.
  - `:95–98` START sets `consent: had ? 'given' : 'pending'`, where `had` is the count of sharing grants.
- Evidence: a patient whose consent is pending, declined or STOPped, who types "seene mein dard", gets nothing. Worse, a patient who sent "stop sharing", then STOP, then START is left in `pending` forever. They are told "Welcome back. Your reminders are on again." and every later message, including chest pain, gets silence.
- 01 §8.4 states the right principle ("for every sender, in every state, including opted-out and unknown numbers"). But table 0.3 lists only C9 (unknown numbers) and C10 (START doses). 03 does not mention it.
- Fix: add **C21 (MVP, first sprint)**.
  - Run the emergency and self-harm classifier before sender lookup and before any consent gate, for unknown, pending, declined, opted-out and erased senders.
  - Send the 108 line first.
  - Every reply to audio, image or other media includes the 108 line.
  - Write one regression test per state.
  - C10 must restore consent from the consent record, never from the count of sharing grants.

**B2 — One doctor can read another doctor's plans in today's code.** (rule 4, DPDP)
- Where: `server/routes.ts:153–159`. `/patients/:id/messages` loads every message for the patient and hides only rows with `textEncrypted` (inbound). Outbound plan and reminder texts are stored in plain text (`messaging.ts` `db.message.create({ … text: out.text })`). Any doctor with one visit for that phone therefore sees every other doctor's medicines.
- The existing test `server.test.ts:369` checks only inbound text. Also `routes.ts:70` returns another doctor's patient name (`existingName`), as 01 C1 found, and `:81` auto-creates a grant (03 F5).
- Fix: add **C22 (MVP)**. Scope messages by clinic through 03's tenant repository. Show outbound text only for the clinic's own messages. Add the test "doctor B cannot see doctor A's plan text". Fix this before any real phone receives a message.

**B3 — 03's schema cannot support 01's shared phone, and keys consent to the phone.** (rule 4)
- Where: 03 §5.3:
  - `Contact { phoneHash String @unique }`
  - `ClinicPatient { … @@unique([clinicId, contactId]) }`, which forbids two patients on one phone at one clinic, so 01 C3 is impossible;
  - `SharingGrant { contactId … }` and `ConsentRecord { contactId … }`, which put consent and sharing per phone.
- Fix: add a `Profile { id, contactId, displayNameEnc, language, createdAt }` model, at most 3 per contact. Then:
  - `ClinicPatient @@unique([clinicId, profileId])`;
  - `SharingGrant.profileId` and `ConsentRecord.profileId`;
  - `Contact` keeps only per-phone facts: STOP, the 24-hour window and erasure;
  - language moves from `ClinicPatient` to `Profile` (rule 5).

**B4 — Consent wording is not frozen, yet it sits on the Meta and legal critical path.** (Meta rejection, DPDP)
- Where: 01 has I agree / No / Not me, with own scope bundled in. 02 WA-01 has I agree / No / Listen and per-doctor history. 03 has "names the clinic, the purpose, the partner role and the sharing scope". Today's text (`server/strings.ts` `consent`) says "This also lets {doctor} see your medicine history", which is the cross-doctor history 01 C3 removes.
- Every change to this text means a new legal review, a new native-speaker review and a new Meta review (03 §12.4: 2–3, 1–2 and up to 2 weeks).
- Fix, frozen in week 1:
  - one consent text: "Dr {doctor} ({clinic}) wants to send medicine reminders **for {name}** to this number using Rem. If you agree, Dr {doctor} will see whether the medicines were taken and what you reply here. {Lakshmi will also be asked to confirm doses.} Send STOP any time. Privacy: {link}";
  - buttons [I agree] [No] [Listen]. Wrong numbers are caught after "No" with "Is this the wrong number? [Wrong number] [It's me]", a session message, since the window is open after the tap;
  - nothing about cross-clinic history, which is V1 (§6).

**B5 — Common schedules block Confirm, so plans go out silently incomplete.** (patient harm; neither plan covers it)
- Where: `src/lib/parser.ts:281` `UNSUPPORTED_RE` matches weekly, alternate days, SOS, as needed, PRN, `every \d+ (hours|days…)` and more. `src/lib/item.ts:99` makes such a card red, and the server refuses it (422).
- Evidence: week-1 OPD prescriptions in India routinely include vitamin D3 60K weekly, methotrexate weekly, paracetamol SOS, antibiotics "every 8 hours" and steroid tapers. The doctor can only send by deleting the item. The patient then gets a plan that looks complete, and may never take the weekly medicine or think there is nothing else.
- Fix (MVP):
  - (a) support weekly (day of week), alternate-day and every-N-hours schedules in `schedule.ts`. Every N hours turns into explicit clock times, and the first-dose time is asked (yellow card), never guessed;
  - (b) add an item kind **"listed, not reminded"** for SOS, PRN, tapers and anything else unsupported. It reads back as "Paracetamol 650 — only when needed, as you said — no reminders". The plan shows it under "Also on your prescription (no reminders)";
  - (c) every plan ends with "Rem reminds you only about the medicines listed here." This restates the doctor's words, so rule 1 holds.

**B6 — The number of templates and languages will delay launch.** (pilot cannot launch)
- Where:
  - 01 §5.5 enables a language only when consent, reminder, partner_invite, partner_check, plan_ready, followup and notice are all approved;
  - 01 §7 also needs templates for consent nudge, partner nudge, streak check-in, plan changed, medicine stopped, time changed, course complete, `doctor_message`, `doctor_alert`, `security_notice` and `otp`;
  - 01 C8 adds backup templates.
  - That is about 18 templates × 5 languages ≈ 90, plus about 15 backups, each needing native review (and legal review for consent). 03 §12.4 already estimates "~50 templates … with rejections" at weeks 3–5.
- Fix:
  - Launch only in the languages the pilot doctors' patients need. Ask the doctors; expect English, Hindi and one regional language. Rule 5 is untouched, because languages without approved templates are not offered (01 §5.5).
  - **MVP patient templates (7):** `consent_request`, `plan_ready` [View plan], `dose_reminder` [Taken][Remind later] (also used for the repeat), `partner_invite`, `partner_check`, `followup_reminder`, `plan_update` [View] (one template for changed, stopped and time-changed).
  - Plus `doctor_alert` and `otp` in English.
  - The nudge resends the consent template. Course complete and streak check-in are sent as session messages only while the window is open.
  - Backup templates and `security_notice` move to V1.

**B7 — Nobody is named to watch emergencies, and three plans give three SLAs.** (pilot cannot launch safely)
- Where: currentTask.md item 21 ("A named person who watches flagged messages … with … a plan for emergencies") is open. 01 §8.3 says "60 min: Rem Ops calls the clinic phone". 02 §6.5 says re-alert at 10 min and Ops calls at 30 min. 03 §7.5 says "escalates to the clinic OWNER" at 15 min.
- Fix: one SLA (§8 conflict 20) plus a one-page pilot safety agreement signed with each clinic before go-live. It names who gets P0 alerts in and out of hours, the after-hours setting, Rem's on-call person and phone, and a monthly drill.

---

## 4. Major and minor issues

### 4.1 Major

| # | Issue | Where / evidence | Fix |
|---|---|---|---|
| M1 | **The price loses money.** The cost model assumes free in-window messages. | 01 §9: "WhatsApp utility templates outside the window (about ₹0.12 each; roughly 30–60 a month, so ₹4–7)" and "₹1,499 per doctor per month, including 100 active patients, then ₹10 per extra active patient". 01 §10.5 target: "≤₹8". With in-window charging (verified), even 1 reminder + 1 "Noted" per slot at 2 slots a day is about ₹14; 03 §14.2 estimates ₹15–20. ₹10 overage per patient is below cost, and 100 included patients cost about ₹1,500–2,000 in WhatsApp alone. | Owner reprices before the paid phase. Example: ₹999 seat + ₹35 per active patient, or ₹1,499 including 40 active patients + ₹30 each extra. Change the cost metric to ≤₹18. Delete "makes the first messages free" (D5), "usually free" (§3.6) and the "free" cost levers (§9). |
| M2 | **Pilot size and effort do not match.** | 01 §10.5: "2 doctors, ~100 patients, 8 weeks". 03 header: "~5 doctors, ~500 patients", scale tests at 20k. The log says "1–2 pilot doctors + a few consenting patients". 03 §12.1 "≈ 26 (range 22–32)" dev-weeks covers less than 01 specifies: it omits most of 01 §3 (bot intents, menu, partner lifecycle, media handling, erasure flow), 01 §5 (console) and 02's 77 screens with empty, loading, error and offline states. M4 "5" weeks for 54 doctor screens is not credible. Realistic for 01+02+03 as written: about 45–55 dev-weeks. | Size everything for **2 doctors, ≤200 patients**. Use the §6 MVP, about 19 dev-weeks (16–23), roughly 10 calendar weeks with 2 developers, running in parallel with the 5–7 week Meta, legal and template path. |
| M3 | **False positives will cause alarm fatigue in week 1.** | `bot.ts:98` `\d+ tablets` means "took 2 tablets" is an emergency. `MEDICAL` contains "feel", "pain", "weak", "drink", so many P1s. 01 sends P0 "to every clinic with an active plan", re-alerts every 15 min and sends after-hours WhatsApp to the doctor. One false 2 AM P0 per week will make doctors switch alerts off. | Before go-live, a precision pass on about 300 labelled patient-style messages in the pilot languages. An overdose needs a count of 3 or more plus "by mistake / extra / all / together"; otherwise it is P1, still with the 108 line. Report precision and recall per language as a launch gate. |
| M4 | **Expired reminders are dropped and flagged one by one.** | 03 §7.2: "a dose reminder not sent within 30 minutes of its time is marked EXPIRED and flagged, never sent late." An outage produces a flag storm (against 01 D7) and patients lose reminders. | Send up to T+60 with the original time shown ("8:30 PM medicines"). After that, mark it undelivered. Raise **one batched P3 per clinic per incident**. |
| M5 | **A returning patient's number may have been recycled.** | 01 §3.7 course_complete → new plan → active, sent straight away. Indian operators reassign numbers after long inactivity. A plan with medicine names can then reach a stranger. | If there has been no inbound from the number for more than 90 days, send `consent_request` again with "Is this still {name}'s number?" (no medicines) before the plan. |
| M6 | **A legal hold on erasure is assumed, not decided.** | 01 §6f step 5: "Plans are reduced to the legal record … in **legal hold**". The basis given is "IMC regulations: 3 years" (§8.2). | Ruling 6: the clinic decides per request (03 §9.1). The bot text says "Your doctor may keep their prescription record" (02 WA-21), not "must, by law". |
| M7 | **Voice notes contradict the directed-message rule.** | 01 §1.2 says directed messages are visible "even without sharing". §3.8 says "the clinic can play the audio only with *own* scope". | Ruling 4: MVP sends a flag with no audio; V1 adds playable audio plus STT. |
| M8 | **Streak logic is over-built for MVP.** | 01 §6h: three streak rules, "silent" detection (48 h read, no inbound) and a streak check-in template. | MVP: one rule (3 consecutive missed slots → P2, own scope only). Silent detection, the other two rules and the check-in move to V1. |
| M9 | **Launch gate: the medicine list.** | The parser has 50 medicines (log §6). 01 §5.6: "~300 generics + top ~2,000 brands … MVP via code review", with no named clinical reviewer. Rule 3 depends on the risky-pair list. | The owner gets each pilot doctor's top 150 brands, and a pharmacist signs off the look-alike pairs before go-live. Without this, cards turn red constantly and doctors give up. |
| M10 | **The doctor-facing LLM cross-check adds a wait on every "done".** | 03 §2.2: "(b) once on 'done', as a cross-check" with an "8 s" timeout, before the read-back. With 2–5 minutes per patient this is felt every time. | MVP calls the LLM only when the rules leave unknowns (03 case a). The cross-check moves to a background audit (V1). Moving the LLM to the server stays MVP, because it removes the browser key (03 F8). |
| M11 | **03's schema lacks states 01 depends on.** | `DoseStatus PENDING\|TAKEN\|MISSED\|CANCELLED` has no SKIPPED, TAKEN_LATE, PAUSED or SUPERSEDED. `Flag` has no priority or outcome, and `FlagKind` has no DIRECTED, VOICE, STREAK or DELIVERY. `Visit` has no version, `supersedesId` or `readbackText` (01 §8.6). | Add these to the M1 schema before the baseline migration. Adding them later means migrating data. |

### 4.2 Minor

- 01 §1.5 "Mobile app lock (PIN or biometric) … MVP" — a PWA cannot do native biometric lock. MVP uses a PIN lock; biometric arrives with Capacitor in V1 (as 03 §6 says).
- 01 F2 "Help improve Rem's medicine list (anonymous)", default ON — consent for a purpose beyond the service should be opt-in. Default it to OFF and ask at onboarding.
- 01 §3.2 E5 / §8.4 — the unknown-number and emergency reply is "English + Hindi". Detect the script of the incoming message and reply in that language plus English (02 WA-26 is close).
- 01 E8 "TEST prefix on every message" — fixed template text cannot carry a prefix. Drop it, since sandbox sends go only to the doctor's own number.
- Patient messages should show "Brand (generic) strength", e.g. "Glycomet (Metformin) 500 mg". Pharmacies substitute brands, and an elderly patient cannot match "Glycomet" to a different strip.
- 01 §8.2 grievance SLA "resolve 30 days" vs 03 §9.1 "Rules require … 90 days; target 15". Pick 30 days.
- 03 F2 is correct but unsourced in the text. Add the Meta pricing URL and the date read so the next reader does not re-litigate it.
- 03 §6 "Web session lasts 14 days" vs 02 §9.7 "Session max 12 h on web". Shared OPD PCs make 12 h correct.
- Default bedtime dose at 22:00 (01 A6) means bedtime doses never get a repeat under quiet hours. Accept this and state it in the doctor's help.
- 01 §3.3 menu has 10 rows and 02 WA-14 has 9 (§8 conflict 28).
- 02 Q1 "drug-class hint" on the look-alike chooser — it adds medical content, even if only for doctors. It is acceptable only as curated, neutral text. Leave the call to the Design Critic.

---

## 5. Missing features and flows (week 1 of a real Indian clinic pilot)

| Situation | What 01/02/03 say today | What is needed | Tag |
|---|---|---|---|
| **Receptionist** registers patients (name, phone, token) before the consult | Front desk is V1 (01 §1.1, 02 W7); the doctor dictates or types phone numbers | **Front-desk "Today's list" lite:** an OTP login with T0 rights only. It can add name, phone, language and partner name/phone to today's list, and see delivery-failure and wrong-number flags. The doctor picks from the list (01 B2 unchanged). This replaces poster check-in and removes phone-digit dictation, the riskiest input (02 line 14). | **MVP** (about 1.5 dev-weeks) |
| **Patient returns after 6 months** | Treated as active; plan sent at once | Recycled-number check (M5). "Repeat last prescription" only from this clinic, with durations restarting (01 B5, fine) and medicines no longer in the master list shown red. | MVP |
| **Child, parent's phone** | Minors are V1 (01 §3.8) | Neutral "for {name}" consent wording (B4) and an "Under 18" tick that stores the guardian as the phone holder. Lawyer to confirm that the DPDP Rules' exemption for healthcare providers from verifiable parental consent covers Rem as the clinic's processor. Full guardian flow in V1. | MVP (wording + tick) |
| **Dose change mid-course** | 01 B8: new prescription that supersedes the old one | The read-back must show "Replaces …" (R1). The patient gets `plan_update` plus the new plan, old reminders stop at once, and the partner's next check shows the new dose. | MVP |
| **Doctor stops a medicine early** | 01 B7 exists | An optional reason (stopped, side effect, course changed) stored for the clinic and never shown to the patient. The partner gets nothing. | MVP |
| **Patient hospitalised** | 01 §3.8: "Stop all reminders" | **"Pause until {date} / until I resume"** for the doctor, with an optional message to the patient. There is no automatic resume: on the end date the doctor gets a flag "Resume or stop?", because discharge often changes the plan. | MVP |
| **Patient dies** | Stop is MVP, "reason" is V1, so MVP would message the family phone "Dr X has stopped…" | Pull the "deceased" reason into MVP. Nothing is sent, the partner link ends silently, follow-ups are cancelled and that clinic's open flags are closed. | **MVP** |
| **Doctor on leave** (one-doctor clinic) | P0 alerts go to the owner, who is on leave | **Away mode:** dates plus a delegate WhatsApp number (clinic phone or covering doctor) that gets P0 alerts with no health data. The bot's honesty line reads "Dr X is away until 5 Dec. For urgent problems call {clinic phone} or 108." A covering-doctor membership comes in V1. | MVP |
| **Internet outage at the clinic** | 02 §9.5: drafts, Confirm disabled | Reminders run on the server and are unaffected. The doctor switches to phone data. The PWA keeps the draft on the device, there is no offline send (02, correct), and a "Not sent" list appears. A Rem server outage shows a banner on the doctor app, and reminders catch up within T+60 (M4). | MVP |
| **Doctor refuses voice** | "Typed input stays as the fallback" (01 B1) | **Typed-first mode:** search a medicine by typed letters (02 M13), dose chips, "1-0-1" pattern buttons, duration chips, then the same cards and read-back. The mic test is skippable. Report pilot metrics separately for voice and typed. | MVP |
| **Weekly, SOS, every-8-hours, taper prescriptions** | Not addressed; red card blocks Confirm | B5 | MVP |
| **Patient not on WhatsApp, or WhatsApp on another SIM** | P3 delivery flag later | Use the send-error code (not a WhatsApp user) to show "Ramesh's number is not on WhatsApp" on the consent-status line while the patient is still in the room (01 B4). Offer the per-visit QR from the phone that has WhatsApp, or a family member's number as a shared-phone profile. | MVP |
| **Patient leaflet** | None | A printed half-page per language: what Rem is, the number to save, STOP, privacy link, and the clinic phone. Cheap, and it supports "informed" consent for low-literacy patients. | MVP |
| **Doctor notices a mistake after sending** | 02: 10 s undo, "Correct a sent plan" | Keep the 10 s server-side hold (02 §6.4). After that, B8 sends `plan_update`. | MVP |
| **Lost doctor phone** | 01 F10, 02 M32 | "Log out everywhere" from the web, and the owner can revoke. The devices list is V1. | MVP (log out everywhere) |
| **Follow-up date falls on a clinic holiday** | Not covered | Follow-up reminders check the OPD hours (01 A4) and flag the clinic the day before | V1 |

---

## 6. Over-scope: cut list and minimal MVP

### 6.1 Cut from MVP (target release)

| Item | Source | Move to | Dev-weeks saved (est.) |
|---|---|---|---|
| Server streaming STT, Sarvam/Google bake-off, AudioWorklet, VAD, WebSocket relay | 03 §2.1, M3 | V1 (with Capacitor). MVP keeps Chrome Web Speech plus a week-2 gate (§7) | 2.5 |
| Poster QR check-in, checked-in list, 24 h check-in lifecycle, A9 poster | 01 D5, E1, A9 | V1 | 2 |
| Cross-clinic "full scope", share codes, "Other clinics" section, B11 | 01 D2, §1.3, C5 | V1 (with 2 pilot clinics, overlapping patients are close to zero) | 1.5 |
| Break-glass viewer, WebAuthn step-up, masked support sessions | 01 §5.12–5.13, 03 §6 | V1. MVP has **no** path to health data from the admin side; incidents go through the clinic owner's own screen | 1 |
| Content editors (patient strings, medicine dictionary, safety words) with two-person publish | 02 A12–A14 | V1. In MVP the code is the source of truth (03 §4.3), changed by pull-request review | 1.5 |
| Usage and billing views, plans, dunning, invoices | 01 F7, §5.3–5.4 | V1 (pilot is free) | 1 |
| GCP HA database, Terraform, Cloud Armor/CDN, separate staging project, KMS envelope | 03 §8 | V1. MVP: Cloud Run + zonal Cloud SQL with PITR + Secret Manager (DATA_KEY with an offline backup) | 1.5 |
| pg-boss, leader lock, multi-instance worker | 03 §7 | V1. MVP: node-cron, single worker, overlap guard, outbox rows, webhook inbox table | 1 |
| Monorepo split into `packages/dictation`, `contracts`; mobile bearer tokens; `/v1` versioning; 426 | 03 §3, §10 | V1 (needed only for Capacitor) | 1 |
| Hash-chained audit log; 20k-patient load test; nightly ZAP | 03 §0, §13 | V1 (MVP: append-only audit table; 2k-group smoke test) | 0.5 |
| Streak rules 2–3, silent detection, streak check-in template, "Bot misunderstood", follow-ups list, course ending, pause by patient | 01 §6h, D4, D6 | V1 | 1 |
| "Not all" partial checklist, "Reads: No" Listen button per reminder, pre-recorded audio clips, playable patient voice notes | 01 §3.4, 02 lines 18–19 | V1 | 1.5 |
| Backup templates, `security_notice`, languages beyond the pilot's | 01 C8, 03 §4.3 | V1 | (calendar weeks on the critical path) |
| Multi-doctor clinics, invites for other doctors, roles beyond OWNER (+ front-desk lite) | 02, 03 M1 | V1 | 1 |
| Clinic-owned WhatsApp numbers (Tech Provider) | 03 §4.1 (V1) | **Later**, not V1, unless a paying clinic asks | — |

### 6.2 Minimal MVP per surface

**Doctor mobile (PWA = the same responsive app)**
1. OTP login (WhatsApp `otp`) and a PIN app lock after 5 minutes in the background.
2. Today: the front desk's list, Not-sent drafts, Waiting for consent.
3. Pick or create a patient; dictate (Chrome Web Speech) or type (typed-first mode); green/yellow/red cards; weekly, every-N-hours and "listed, not reminded" items.
4. Read-back showing "Replaces …" lines, then Confirm, then a 10 s undo; "Show to patient" number check; optional per-visit Scan-to-connect QR.
5. Consent status live in the room.
6. Inbox: P0 interstitial, acknowledge, resolve with an outcome, call, 3 quick replies.
7. Patient detail, compact: plan, 7-day doses, messages within the patient's sharing.
8. Stop a medicine or all reminders with a reason (including the silent "deceased"); pause until a date.
9. Web push for P0 alerts plus the `doctor_alert` WhatsApp template; away mode with a delegate number.

**Doctor web**
1. Everything above at desk size (the existing two-pane screen evolved, with the patient preview).
2. Web: 12 h session plus PIN idle lock.
3. Patient list with search and 3 filters (consent pending, open flags, active).
4. Clinic settings: name, phone, OPD hours, languages, default dose times.
5. Front-desk login (T0 only, Today's list).
6. Verification upload.
7. Practice mode: send to my own WhatsApp.

**WhatsApp bot**
1. Safety check first for every sender in every state, 108 line first (B1).
2. Consent per clinic per profile, with neutral "for {name}" wording, [I agree][No][Listen] and a wrong-number follow-up; nudge at 24 h; plan expires at 7 days.
3. Plan in-window plus a TTS voice note; `plan_ready` → View plan when the window is closed.
4. Grouped reminders per clinic and profile, T and T+30, missed silently at T+120, quiet hours 22–07, late report, 👍 reaction.
5. Taken / Remind later buttons. A bare "ok" gets buttons.
6. Partner: the patient approves, then invite with Agree, one check at T+45, partner STOP, patient removes partner.
7. Medical question → P1 and "I have told Dr X"; "Message my doctor".
8. Menu of 9 rows: Today, My plan, Message my doctor, My records, Who can see / stop sharing, Language, My helper, Stop reminders, Help & privacy (with delete my data and clinic contact).
9. STOP/START, where START regenerates doses from the consent record.
10. Unknown number gets a notice; audio, image, sticker and forwarded messages each get one fixed reply.
11. Erasure request with a 48 h cancel window, executed manually by the DPO within 7 days.

**Super admin (very small)**
1. Login through IAP with Google Workspace accounts (no auth code to build).
2. Create a clinic and send the owner invite.
3. Doctor verification queue: checklist against the NMC/state register, then approve or reject.
4. Clinic list with suspend (default: block new plans and keep reminders running, 02 §10.5).
5. Health page: scheduler lag, sends and failures per hour, template status per language (from Meta webhooks), sender quality and tier, count of unacknowledged P0s per clinic (no content).
6. Read-only audit log.
- Everything else is a runbook in MVP: DPDP requests, breach, the global pause (a feature-flag row), and feature flags.

---

## 7. Architecture challenges

1. **PWA + Capacitor + server STT.**
   - PWA for MVP: **yes** (01 §2.2 and 03 agree).
   - Capacitor: **only if the pilot shows a need** (01's position, not 03's automatic V1); iOS Later, since pilot doctors are on Android.
   - Server-side streaming STT in MVP: **no.** It is 03's single largest week-adder on the critical path (M3 "3" weeks, plus Sarvam/Google contracts, plus a 200-utterance corpus in 5 languages). It solves problems the PWA pilot does not have: no WebView, no iOS.
   - **Decision:**
     - MVP keeps Chrome Web Speech on Android Chrome, plus typed-first mode.
     - In week 2, run the pilot doctors' 50–100 recorded test dictations (currentTask items 14–15) through Web Speech and score them on medicine names, numbers and "invented values = 0".
     - If it fails, fall back first to **non-streaming** Google Cloud STT under the GCP data processing agreement (upload each utterance on a pause). That is about 1 week instead of 3.
   - Legal mitigation for Web Speech, which has no processor contract (03 F13):
     - patients are picked from the front desk's list or the QR, so names and phone numbers are rarely spoken;
     - the clinic DPA discloses that speech goes to Google through Chrome;
     - the lawyer confirms the approach (03 owner item 12).
2. **The effort estimate is not realistic for what was specified.**
   - 03's 26 dev-weeks covers 03's own list, not 01's behaviour or 02's screens (M2). For the three plans together, about 45–55 dev-weeks.
   - With §6, about 19 dev-weeks:

     | Area | Dev-weeks |
     |---|---|
     | Foundations | 1.5 |
     | Tenancy-lite + profiles + consent | 4 |
     | Messaging + templates | 3 |
     | Bot behaviour | 2.5 |
     | Doctor app | 4.5 |
     | Server LLM | 0.5 |
     | Admin | 1.5 |
     | Hardening | 1.5 |

   - The calendar critical path is non-engineering: Meta verification, then legal and native review, then template approval, about 5–7 weeks. Start it in week 0.
3. **One shared WhatsApp number: right.**
   - One verification, templates approved once, and 03's multi-sender schema costs almost nothing to keep.
   - Add: display-name approval early; quality and tier webhooks in MVP (cheap); standby number in V1; clinic-owned numbers Later.
   - The risk that one clinic's patients pull down the shared quality rating is real. The answer is the reminder cap (Ruling 2), not more numbers.
4. **pg-boss vs node-cron.**
   - The pilot is at most 200 patients and at most about 300 sends at 08:00.
   - What matters is (a) an outbox row before each send, with retry, (b) persisting the webhook before returning 200 (03 F4, correct), and (c) no overlapping ticks.
   - All three are possible with node-cron plus one worker instance plus an in-process mutex plus `SELECT … FOR UPDATE SKIP LOCKED`.
   - pg-boss is a cheap library. The weeks come from the multi-instance leader-lock design around it. **Keep node-cron for the pilot; pg-boss in V1** when a second worker is needed.
5. **Decisions that add weeks without pilot value:** server STT (2.5), Terraform plus HA plus Armor/CDN (1.5), the monorepo split (1), the break-glass viewer and WebAuthn (1), hash-chained audit (0.5), template submission through the Graph API from the console (0.5; use WhatsApp Manager by hand), 20k load test (0.5), per-clinic `ReminderPolicy` overrides (0.5). That is about 8 dev-weeks in total.
6. **Decisions 03 got right and MVP must keep:**
   - the template redesign as the first engineering task (F1);
   - encrypting `Patient.name`, `Visit.items` and outbound text (F6);
   - the server-side LLM parse that removes the browser key (F8);
   - the webhook inbox (F4);
   - binding `0.0.0.0` and gating dev routes behind `ENABLE_DEV_ROUTES` (F12);
   - the tenant-scoped repository plus an authorization-matrix test (§6), which is the real guard for B2;
   - "no LLM text ever reaches a patient";
   - GCP Mumbai.
7. **Schema fixes before the baseline migration:** `Profile` (B3), language on `Profile` (R10), and the missing statuses, flag priority and plan versioning (M11). 03 §11 says "re-baseline, not migrate", which is only free before real data exists.

---

## 8. Conflicts between 01, 02 and 03, with rulings

| # | Topic | 01 | 02 | 03 | Ruling |
|---|---|---|---|---|---|
| 1 | Sharing unit | Per clinic, two scopes | Per doctor, MVP (line 22, WA-18/18b) | Per clinic, two scopes | Per clinic, with named doctors and a V1 "hide from Dr X" (Ruling 1). Cross-clinic full scope is V1. |
| 2 | Second clinic's first plan | New consent per clinic | Plan sent, then "Can Dr Rao see your history?" (WA-18b) | New clinic consent (F5) | 01/03: service consent first. The history question is V1. |
| 3 | QR | Poster check-in, MVP | "Scan to connect", V1 | Per-visit JOIN QR, MVP | Per-visit QR (with language pick) in MVP; poster in V1 (Ruling 5) |
| 4 | Partner emergency alert | MVP | V1, needs legal check | Silent | V1 with separate opt-in plus confirm-or-timeout (Ruling 3) |
| 5 | Repeat cadence | T, +15, +30, +60; partner +15, +45 | 4 max; partner +15 | Recommends {30, 1, 30, 1, 120} | T and +30; partner +45; missed silently at +120; "persistent" in V1 (Ruling 2) |
| 6 | Quiet hours | 22:00–07:00 | 21:30–07:00 | 22:00–07:00, info deferred to 08:00 | 22:00–07:00, info deferred to 08:00 |
| 7 | Missed message to patient | None | WA-09 "Missed" | — | None in MVP |
| 8 | Grouping across clinics | Merged with "(Dr Rao)" tags | — | Per ClinicPatient | Per clinic (R5) |
| 9 | Partial "Taken" | "Not all", MVP | V1 | V1 | V1 |
| 10 | Patient voice notes | Flag; audio only with own scope | Playable audio in the inbox, MVP | Download + STT, V1 | MVP: flag with no audio and the 108 line; V1: audio + STT |
| 11 | "Reads: No" Listen per reminder | V1 | MVP | — | V1. The plan voice note stays MVP. |
| 12 | Machine translation for the doctor | "Rem never machine-translates" | V1, labelled | — | V1, doctor-facing only, labelled, original always shown; never patient-facing |
| 13 | Doctor app lock | PIN/biometric, MVP | Biometric + FLAG_SECURE, MVP | Biometric, V1 | MVP PIN (PWA); biometric and FLAG_SECURE in V1 (native) |
| 14 | Web session | 30 days rolling | 12 h + 15 min idle PIN lock | 14 days | 12 h web + PIN; 30 days on the PWA + PIN lock |
| 15 | Admin login | Email + TOTP | Workspace SSO + TOTP/key + IP allow-list | IAP + Workspace keys, IP list rejected | 03 |
| 16 | Source of patient strings | Code, editor V1 | Console editors, MVP (A12–A14) | Code; database editing rejected | Code (03); console shows status only |
| 17 | Break-glass approval | Admin self-approval, MVP | Patient scope self-approved, clinic scope second approver | Clinic owner by default | None in MVP; V1 = clinic owner or second admin |
| 18 | Doctors per clinic | 1 in MVP | Owner + Doctor in MVP | OWNER + DOCTOR in MVP | 1 doctor in MVP (+ front-desk lite); multi-doctor in V1 |
| 19 | Pilot size | 2 doctors / 100 patients | — | 5 doctors / 500 patients | 2 doctors / ≤200 patients |
| 20 | P0 escalation | 15 min all doctors; 60 min Ops calls; 2 h console | Re-push at 10 min (max 3, every 5 min); 30 min Ops calls | 15 min → owner; 30 min ops alert | Re-alert at 5 and 10 min; at 15 min owner + all doctors; at 30 min (clinic hours) the named Rem on-call calls the clinic phone. After hours with alerts ON: re-alerts only. |
| 21 | Language owner | Profile (global) | — | ClinicPatient (per clinic) | Profile (R10) |
| 22 | Shared phone | ≤3 profiles | — | Unique per (clinic, contact) | ≤3 profiles; schema fixed (B3) |
| 23 | Consent buttons | I agree / No / Not me | I agree / No / Listen | — | I agree / No / Listen, with a "Wrong number?" follow-up after No (B4) |
| 24 | Plan outside the window | `plan_ready` + View plan | `rem_plan` fallback template | `plan_ready` | `plan_ready`; drop `rem_plan` |
| 25 | Voice confirm phrases | "unchanged" (engine accepts "theek hai") | Bare "okay" / "theek hai" refused | — | 02 (safer for rule 2). The owner signs off, because SPEC line 30 lists "theek hai". |
| 26 | Undo after Confirm | — | 10 s, MVP | — | Keep it, as a server-side hold |
| 27 | Erasure timing | 48 h, then automatic legal hold | "within 7 days" | Manual, clinic decides on legal hold | 48 h cancel window, then 7 days; the clinic decides (Ruling 6) |
| 28 | Main menu | 10 rows | 9 rows (no "Message my doctor") | — | 9 rows as in §6.2 |
| 29 | Unknown-number reply language | English + Hindi | Script of their message, else English | — | Script of their message, else English + Hindi |
| 30 | WhatsApp cost basis | In-window free | — | In-window charged since 1 Oct 2026 | 03 (verified on Meta's page) |
| 31 | Partner added to an already-consented patient | No patient approval | Patient "Allow" (WA-10b) | — | 02 (R4) |
| 32 | Offline health data on the phone | — | Encrypted 7-day cache | — | None in the MVP PWA; V1 with Capacitor secure storage |
| 33 | STT in MVP | Assumes the current engine | "unless on-device STT" | Server streaming STT | Web Speech plus a week-2 gate (§7.1) |
| 34 | Front desk | V1 | Queue, V1 | STAFF, V1 | Lite version in MVP (T0 Today's list), full role in V1 |

---

## 9. Top 12 changes, ranked

1. Fix emergency silence: run the safety check before sender lookup and before any consent gate, in every state; send the 108 line first; add 108 to every media reply (B1).
2. Fix today's cross-doctor leaks (outbound plan text in `/messages`, `existingName` in the 409, the automatic grant) before any real phone gets a message (B2).
3. Cut to the §6 MVP: no server STT, no poster QR, no cross-clinic full scope, no break-glass, no content editors, no billing, no HA/Terraform/pg-boss. About 19 dev-weeks.
4. Freeze one consent text in week 1 (doctor and clinic named, "for {name}", purposes, partner, STOP). Launch only in the pilot's languages, with 7 patient templates (B4, B6).
5. Reminder cadence T and +30, partner +45, missed silently at +120, quiet 22–07. The owner signs off the SPEC change (Ruling 2).
6. Reprice. Meta has charged for in-window messages since 1 Oct 2026, so ₹1,499 for 100 patients with ₹10 overage loses money. Set the cost target to ≤₹18 per active patient (M1).
7. Add `Profile` to 03's schema; put consent, grants and language per profile; make `ClinicPatient` unique per (clinic, profile) (B3).
8. Support weekly, alternate-day and every-N-hours schedules plus "listed, not reminded" items. Every plan says what Rem does not cover (B5).
9. Partner: the patient approves every partner added or changed; partner checks list only that clinic's medicines; the emergency alert moves to V1 with a separate opt-in (R4, R5, Ruling 3).
10. Before go-live: a named on-call person, one P0 SLA and a signed clinic safety sheet, plus a classifier precision pass on 300 labelled messages (B7, M3).
11. Add the week-1 flows: front-desk Today's list, pause for hospital stays, silent stop for "deceased", away mode, the recycled-number check, typed-first entry (§5).
12. Rule fixes: the read-back lists replaced courses (rule 2); a bare "ok" gets buttons instead of "taken" (rule 3); after a revoke, the bot asks before forwarding auto-classified questions (rule 4).
