# 01 — Rem features and behaviour (Feature Thinker)

Scope: what each surface does and how it behaves. UI is mentioned only where behaviour depends on it.
Tags: **MVP** = needed for the first paid pilot · **V1** = about 3 months after · **Later**.
Base: the existing code (Phase 1 engine + Phase 2 server). Where today's code must change, it says so (section 0.3).

---

## 0. Summary

### 0.1 Headline decisions

| # | Decision | One-line reason |
|---|---|---|
| D1 | **The tenant is the Clinic, from MVP.** A doctor who signs up alone owns a one-doctor clinic. The MVP UI supports one doctor per clinic. Multi-doctor clinics and front desk staff arrive in V1. | Adding tenancy later means migrating every row. The pilot only needs one doctor per clinic. |
| D2 | **Sharing grants go to a clinic, never to a single doctor, and come in two scopes.** *Own* scope: the clinic sees adherence and replies for its own plans. It is granted with the service consent and can be revoked. *Full* scope: the clinic also sees other clinics' plans. It needs a separate, explicit yes. | Patients relate to "Sharma Clinic". Colleagues cover for each other on emergencies. Two scopes keep rule 4 specific instead of bundled. |
| D3 | **Service consent is given per clinic. STOP applies to every clinic.** Each new clinic's first plan triggers its own consent request. | DPDP consent must be specific to the purpose and to the fiduciary. |
| D4 | **One phone can hold up to 3 patient profiles** (a shared family phone). Every message carries the person's name. | Today a second person on the same phone is silently merged into the first person's record (wrong name, wrong plan). |
| D5 | **Clinic QR check-in (MVP).** The patient scans a poster at the desk, picks a language and taps "I agree", all before the consult. | It removes dictated-number errors, gives the patient's own opt-in, and makes the first messages free (24-hour window open). |
| D6 | **Reminders are grouped per time slot and capped at 4 per slot** (T, +15, +30, +60), missed at +120, no repeats from 22:00 to 07:00. *This changes the spec's "every 15 min" (owner question Q1).* | Up to 8 pings per medicine leads to blocks and STOPs, drops the WhatsApp quality rating, and is the largest cost line. |
| D7 | **A single missed dose is never a flag.** Streak rules create one flag. | The current behaviour (one flag per missed dose) buries emergencies. |
| D8 | **Templates are rewritten with fixed wording per language.** The full plan is never sent as a template: a "Your plan is ready → View plan" tap opens the window. | The current `Rem · {{1}} · Rem` wrapper is likely to be rejected, and template parameters cannot contain newlines. |
| D9 | **A partner must opt in themselves** before receiving any check. | WhatsApp opt-in policy and DPDP. Today the partner is messaged without ever agreeing. |
| D10 | **Doctors reply to patients only with pre-translated quick replies in MVP.** Free text arrives in V1, and only if the doctor writes it in the patient's script. Rem never machine-translates. | Rule 5 plus the no-MT design of `i18n.ts`. |
| D11 | **Rem staff never see PHI.** Support sessions are masked and need the clinic owner's approval. Break-glass is reason-required, time-boxed to 60 minutes and audited, and the clinic owner is notified. V1 makes it two-person. | DPDP plus rule 4. |
| D12 | **Doctor verification is manual in MVP**, checked against the NMC Indian Medical Register and the state council. An unverified doctor works in a sandbox and can send only to their own number. | There is no reliable open API for the pilot. Ops can check 2–20 doctors by hand. |
| D13 | **The clinic pays (per doctor seat plus active patients).** Patients and partners never pay or see ads. No pharma money and no data sales. | Trust, and rule 1. |
| D14 | **Unknown numbers get one fixed notice per 30 days.** A 108 line is added if emergency words appear. Only a keyed hash is stored. | Today they get silence, even for "chest pain". |

### 0.2 Glossary (used below)
- **Profile**: one patient (person). Identified by phone + name. A phone holds ≤3 profiles.
- **Clinic link**: Profile × Clinic. Holds the clinic's display name for the patient, the service consent state and the sharing scope.
- **Plan**: a confirmed Visit (read-back confirmed by the doctor). **Course**: one item's dated schedule.
- **Slot**: all doses for one profile at one clock time. This is the unit of one reminder message.
- **Window**: the WhatsApp 24-hour customer-service window. Inside it, messages are free-form and free of charge. Outside it, only paid utility templates can be sent.
- **Flag**: an item in the clinic's "Needs action" inbox. Priority P0–P3 (section 2, D2).
- **T0/T1/T2**: data visibility tiers (section 1.2).

### 0.3 Existing behaviour that must change

| # | Where | Today | Change | Release |
|---|---|---|---|---|
| C1 | `routes.ts` `POST /visits` 409 | Returns `existingName` of a patient that may belong to **another doctor's** practice. `confirmName` then attaches the new visit to that record without renaming it, so Ramesh's plan is greeted as "Sita". | Compare names only within the clinic. Never reveal another clinic's data. The doctor chooses "Same person (spelling)" or "Different person on this phone", which creates a new profile. | MVP |
| C2 | `routes.ts` `POST /visits` | Any doctor's visit overwrites the patient's language and companion globally. | Language belongs to the profile. A change by a clinic is confirmed to the patient in the new language. A partner change triggers a fresh partner invite. | MVP |
| C3 | `plan.ts` `onConsentGiven` + `S.consent` | One tap means reminders **plus** full history for that doctor. | Per-clinic consent with *own* scope only. *Full* scope is asked separately (section 1.3). Rewrite the consent text accordingly. | MVP |
| C4 | `inbound.ts` `share_off` | Deletes **all** grants for every doctor. | Per clinic. If several clinics apply, show a list. | MVP |
| C5 | `scheduler.ts` | One message per DoseEvent, repeated every 15 minutes until 2 h (up to 8 per medicine). | Group by profile + time. Cap at 4 messages. Quiet hours (section 3.6). | MVP |
| C6 | `scheduler.ts` missed | One flag per missed dose. Routines (walk) count as missed. | Streak rules (flow 6h). Routines are not flagged. | MVP |
| C7 | `messaging.ts` failure | A delivery failure is flagged as `question`. | New kind `delivery`, priority P3. Front desk can see it in V1. One retry after 5 minutes first. | MVP |
| C8 | `WHATSAPP_TEMPLATES.md` | `Rem · {{1}} · Rem` wrapper carries any text. The plan goes as a parameter (newlines are not allowed in parameters). | Fixed-text templates per language with typed variables. Add `plan_ready` with a "View plan" button. Keep a backup template for consent, reminder and plan_ready. | MVP |
| C9 | `inbound.ts` `findSender` | Silent to unknown numbers. | One notice per 30 days. 108 line if emergency words appear. QR check-in codes are handled. | MVP |
| C10 | `inbound.ts` START | Sets consent `given`, but STOP had deleted the pending doses, so reminders never come back while the message says "your reminders are on again". | Regenerate the remaining doses of still-active courses from now. Say what restarted. | MVP |
| C11 | `helpers.addFlag`, `doctorOf` | Flags and "Please ask Dr X" go to the **most recent visit's doctor in any clinic**, possibly one without consent. | Route to the clinic whose active plan the message concerns. If several clinics are active, ask the patient "Which doctor?". | MVP |
| C12 | `plan.ts` `sendPlan` | A second visit does not retire the earlier visit's pending doses of the same medicine on the server (duplicate reminders). | Port PLAN.md A5 #3 (supersede) to the server. | MVP |
| C13 | `auth.ts` | `DOCTOR_PHONES` env allow-list. | DB-backed doctor accounts with verification states (section 2, A2). | MVP |
| C14 | Live mode | Personal dictionary is browser-local. | Stored on the server, per doctor. | MVP |
| C15 | LLM | Key can sit in the browser. | Server-side parse only (PLAN B9). | MVP |
| C16 | `whatsapp.ts` parse | Images, stickers, reactions, forwards and contacts are all `other`, which triggers the "unclear" reply plus an empty flag. | Typed handling for each (section 3.8). | MVP |
| C17 | Partner intro | Sent without the partner's opt-in. | Partner invite with Agree/No. No checks until the partner agrees. | MVP |
| C18 | Consent pending | Waits forever. | Nudge at 24 h, flag at 72 h, held plan expires at 7 days. | MVP |
| C19 | Flags | Resolve is a boolean only. | Priority, acknowledge, assignee, outcome code, escalation. | MVP |
| C20 | Late button tap | A tap after the dose was marked missed gets "nothing due". | Accepted as "taken (late report)" until the next dose of that item or 12 h, whichever comes first. | MVP |

---

## 1. Roles and permissions

### 1.1 Actors

| Actor | Who | Exists from | Notes |
|---|---|---|---|
| **Platform admin** | Rem founder/CTO | MVP | Full console. Grants console roles. Can read PHI only via break-glass. |
| **Support / Ops** | Rem staff | MVP (same person as admin in pilot) | Verification, onboarding, template status, delivery health, masked support sessions. Never sees PHI. |
| **Billing** | Rem finance | V1 | Plans, invoices, dunning. No clinical data at all. |
| **Content reviewer** | Pharmacist + native-speaker reviewers | V1 (MVP: changes via code review) | Medicine master, brand map, sound-alike pairs, translation strings. Two-person publish. |
| **DPO / Grievance officer** | Named person (published in the bot's help) | MVP (role held by the founder) | Runs the DPDP request queue, executes erasure, runs the breach workflow. |
| **Clinic owner** | The doctor who created the clinic | MVP | Everything a doctor can do, plus settings, team, billing, export and clinic audit log. |
| **Doctor** | Other verified doctors in the clinic | V1 | Prescribe, see clinic patients within the patient's sharing, resolve flags. |
| **Front desk** | Receptionist / assistant | V1 | Check-ins, demographics, follow-up list, delivery failures, wrong numbers. **Never sees clinical content** (no medicines, adherence or messages). Reason it exists: front desk staff, not doctors, handle registration and follow-up calls in Indian OPDs. |
| **Patient** | Data principal, WhatsApp only, no account | MVP | Controls consent, sharing, partner, language, records, erasure. |
| **Guardian** | Phone holder for a minor or a patient unable to consent | V1 | Consent text says "for your child/family member {name}". The guardian acts as the patient. |
| **Partner** | Family or friend who confirms doses | MVP | Sees the minimum (section 4). |

**Console sub-roles: yes**, but in MVP one person holds all hats. The roles are still separate permissions so every action is attributable, and they can be split as the team grows.

### 1.2 Data visibility tiers

| Tier | Contents | Who can see it |
|---|---|---|
| **T0 Identity** | Name, masked phone (last 4), language, consent and sharing status, partner status (named or not), next follow-up date | All clinic members (incl. front desk) of a clinic linked to the profile |
| **T1 Own plans** | Plans this clinic confirmed: items, doses, times, durations, prescribing doctor, date | Clinical members (doctors, owner) of **that** clinic, always, for the retention period. The clinic authored them and they are its legal record. |
| **T2-own** | Dose events and adherence for this clinic's plans, the patient's and partner's replies, the message thread | Clinical members, **only while the clinic has *own* scope** |
| **T2-full** | Other clinics' plans and their adherence | Clinical members, **only with *full* scope** |
| **Directed messages** | A message the patient sends to "my doctor", or a safety message, while that clinic's plan is active | The clinic the message is routed to, **even without sharing**. The bot tells the patient "I have sent this to Dr X", and the patient chose to send it. Past threads stay hidden without *own* scope. |

### 1.3 How rule 4 works with several doctors (sharing model)
1. **Service consent** (per profile × clinic). Tapping "I agree" means: (a) receive this clinic's plans and reminders; (b) this clinic sees whether you took them and what you reply here (*own* scope). Both are stated in the consent text.
2. **Full scope** (per profile × clinic). Offered only when the profile has plans from another clinic: right after consent, the bot asks "Do you also want doctors at Rao Clinic to see your medicines from other clinics?" with Yes / No. The default is **No**. The patient can also say "share with Dr Rao" later, or use a share code (V1).
3. **Grants go to the clinic, not to a doctor.** All clinical members of that clinic see the same thing. Front desk never sees T1/T2.
   - Why per clinic: the consent names the clinic; covering doctors must handle emergencies when the prescriber is away; most clinics have 1–3 doctors; per-doctor grants would break every time a doctor is on leave.
   - What keeps rule 4 honest: the consent says "doctors at {clinic}"; the patient can revoke for the whole clinic in one message; every chart open is in the audit log; the patient can ask "who saw my data" (DPDP access) and get doctor names and dates.
4. **Revoke** ("stop sharing"): T2 disappears for that clinic on the next request, and mobile caches are purged at the next sync. Reminders continue, because service consent is separate. The clinic sees a "Not sharing" chip, never an error.
5. A clinic **cannot grant itself access**. A doctor can only **ask** the patient (V1 "Ask to share", at most once per 30 days per clinic).

### 1.4 Permission matrix

✅ allowed · — not allowed · ◐ conditional (note)

| Action | Patient | Partner | Front desk (V1) | Doctor | Clinic owner | Rem Support | Rem Platform admin | Rem DPO |
|---|---|---|---|---|---|---|---|---|
| Log in to doctor app/web | — | — | ✅ | ✅ | ✅ | — | — | — |
| Dictate and confirm a plan (sends to patient) | — | — | — | ◐¹ | ◐¹ | — | — | — |
| Check in / register demographics | ✅ (QR) | — | ✅ | ✅ | ✅ | — | — | — |
| See clinic roster (T0) | — | — | ✅ | ✅ | ✅ | ◐² | — | — |
| See own clinic plans (T1) | ✅ own | ◐³ | — | ✅ | ✅ | — | ◐⁴ | — |
| See adherence and replies (T2-own) | ✅ own | — | — | ◐⁵ | ◐⁵ | — | ◐⁴ | — |
| See other clinics' plans (T2-full) | ✅ own (PDF) | — | — | ◐⁶ | ◐⁶ | — | — | — |
| Read directed/safety messages | — | — | — | ✅ | ✅ | — | ◐⁴ | — |
| Acknowledge and resolve clinical flags (P0–P2) | — | — | — | ✅ | ✅ | — | — | — |
| Resolve admin flags (P3: delivery, wrong number) | — | — | ✅ | ✅ | ✅ | — | — | — |
| Send quick reply to patient | — | — | — | ✅ | ✅ | — | — | — |
| Stop a medicine / stop all reminders | ◐⁷ | — | — | ✅ | ✅ | — | ◐⁸ | — |
| Change patient phone | — (V1 self) | — | ✅ | ✅ | ✅ | — | — | — |
| Change patient language | ✅ | own only | ✅ | ✅ | ✅ | — | — | — |
| Add partner | V1 | — | — | ✅ | ✅ | — | — | — |
| Remove partner | ✅ | ✅ (self) | — | ✅ | ✅ | — | — | — |
| Grant or revoke sharing | ✅ | — | — | ask only (V1) | ask only (V1) | — | — | — |
| Get own records PDF / who-saw-my-data | ✅ | — | — | — | — | — | — | ✅ |
| Request erasure | ✅ | ✅ (own number) | — | — | — | — | — | ✅ executes |
| Clinic settings | — | — | — | — | ✅ | ◐² | — | — |
| Invite or remove members | — | — | — | — | ✅ | — | — | — |
| Billing | — | — | — | — | ✅ | — | ✅ (Billing role) | — |
| Export clinic data | — | — | — | — | ◐⁹ | — | — | — |
| Clinic audit log | — | — | — | — | ✅ (V1) | — | ✅ metadata | ✅ |
| Verify, suspend or offboard doctors and clinics | — | — | — | — | — | verify | ✅ | — |
| Medicine master / brand map | — | — | — | propose¹⁰ | propose¹⁰ | — | ✅ (Content) | — |
| Strings and templates | — | — | — | — | — | — | ✅ (Content) | — |
| Break-glass PHI access | — | — | — | — | — | request | ✅ approve/execute | ✅ approve |
| Aggregated analytics (no PHI) | — | — | — | own stats | clinic stats | ✅ | ✅ | ✅ |

Notes:
1. Verified doctors only; unverified doctors are in sandbox (own number only).
2. Masked support session only, approved by the clinic owner, 30 minutes, with a banner (section 5.13).
3. Only the medicine name and time of the dose they are asked about.
4. Break-glass only (section 5.12).
5. While *own* scope is active.
6. While *full* scope is active.
7. The patient's STOP stops messages, not the prescription.
8. Suspend-for-cause only (section 5.2).
9. OTP step-up, audited, 24-hour download link.
10. Through dictionary proposals, anonymised and aggregated.

### 1.5 Account rules
- Doctor login: phone OTP (WhatsApp auth template; SMS fallback in V1). Session 30 days rolling. Mobile app lock (PIN or biometric) after 5 minutes in background: **MVP**.
- Re-authentication (OTP step-up) before: export, phone reveal of more than 20 patients a day, team changes, billing changes, approving a support session.
- A doctor can belong to several clinics (V1), for example a morning clinic and an evening clinic. They switch clinic explicitly, and data never mixes across clinics on one screen.
- Doctor states: `unverified → submitted → verified | rejected(reason) → suspended → offboarded`.

---

## 2. Doctor features (mobile app + website)

### A. Account and onboarding

| ID | Feature | How it works | Release |
|---|---|---|---|
| A1 | Sign-up | Phone → OTP → name. Creates a doctor in `unverified` plus a new clinic (owner). During the pilot, sign-up needs an invite code from Ops (Q4). | MVP |
| A2 | Verification | The doctor enters: name as registered, registration number, council (NMC/IMR or one of the state councils, from a dropdown), year, and a photo of the registration certificate. Ops checks it by hand against the NMC Indian Medical Register search and the state council site, within 1 working day. Result is pushed to the doctor. Rejected → reason plus resubmit. Re-check every 12 months (Later). | MVP manual; ABDM HPR lookup Later |
| A3 | Sandbox | Until verified: the full product works, but plans go only to the doctor's own number and up to 3 OTP-verified test numbers. A banner says "Sandbox — patients cannot receive messages". | MVP |
| A4 | Clinic set-up | Clinic name (shown to patients), city, address, clinic phone (the bot gives it to patients), OPD hours per weekday (used for escalation and the "clinic is closed" text), patient languages offered. | MVP |
| A5 | Speech profile and mic test | Pick the dictation profile (en-IN default; native scripts in V1). Read one on-screen sentence ("Metformin 500, after breakfast, for 30 days"). Rem shows what it heard plus a noise meter. Low confidence → tips (closer, headset, quieter). Optional: teach 3 commonly misheard medicine names. | MVP |
| A6 | Default dose times | Review the defaults (7:30 / 8:00 / 13:00 / 13:30 / 18:00 / 20:00 / 20:30 / 22:00, follow-up 09:00). Changes apply to new plans only. Per doctor in MVP, clinic default in V1. | MVP |
| A7 | Test plan to self | Last onboarding step: dictate a sample plan for yourself, receive the consent, the plan and a "test reminder now" on your own WhatsApp. This teaches the patient experience. | MVP |
| A8 | Alert set-up | Allow push. Opt in to WhatsApp alerts on the doctor's own number. After-hours emergency alerts on/off (default ON for the owner, Q5). | MVP |
| A9 | QR poster | Printable A4 poster and desk card in the 5 languages: "Scan to get your medicine reminders on WhatsApp". Encodes `wa.me/<Rem number>?text=Hi <clinic code>`. Owner can rotate the code. | MVP |

### B. Prescribing (reuse the existing engine)

| ID | Feature | How it works | Release |
|---|---|---|---|
| B1 | Voice prescription | The existing flow, unchanged: "new patient …" → dictation → cards green/yellow/red → "done" → read-back → corrections → "confirm". The server rebuilds and refuses anything that is not green (exists). Changes: server-side parse (C15); patient picked from check-ins (B2); opt-in attestation when not checked in (B3); supersede earlier same-medicine courses (C12). Typed input stays as the fallback. | MVP |
| B2 | Pick patient | Three entry points: **Checked in today** list (WhatsApp name, last 4 digits, language, check-in time); **search** the clinic's patients; **new by voice**. Saying "new patient Ramesh" while Ramesh is checked in → "Ramesh checked in at 10:42, use him?" (one tap). | MVP |
| B3 | Opt-in attestation | Only for patients who did **not** check in by QR: one required tap on the confirm screen, once per profile: "Patient agreed to get WhatsApp messages from Rem". Stored as the opt-in record (who, when). | MVP |
| B4 | Consent live status | After confirm, the screen shows "Waiting for Ramesh to tap I agree…" and turns green on consent. The doctor can ask the patient, still in the room, to check their phone. Catches wrong numbers in the room. | MVP |
| B5 | Repeat last prescription | "Same as last time" / "repeat last prescription" loads **this clinic's** last plan for the patient as cards. Durations restart today, and each card shows "from 12 Oct". Read-back and confirm are mandatory (rule 2). Any medicine no longer in the master list → red. Never copies another clinic's plan. | MVP |
| B6 | Favourites | The doctor saves a confirmed set as "BP starter". Saying "use favourite BP starter" loads the cards, then read-back as usual. Rem never offers a favourite unprompted (rule 1). | V1 |
| B7 | Stop medicine / stop reminders | From patient detail: pick a medicine → "Doctor stopped this medicine" or "Stop reminders only" → confirm → pending doses cancelled → fixed patient message in their language ("Dr X has stopped Amlodipine" / "Reminders for Amlodipine are stopped. Ask Dr X before changing any medicine"). "Stop all reminders" works the same way for all items. | MVP |
| B8 | Change dose or time | Changing a dose = a new prescription for that medicine (supersedes the old one, read-back required). Changing a reminder time only = edit time → read-back of that card → confirm → patient gets "Dr X changed the time for Metformin to 9:00 PM". | MVP |
| B9 | Partner (companion) | Exists by voice ("companion mode on, partner Lakshmi…"). Now creates a **partner invite** (section 4). The read-back says "Lakshmi will be asked to agree first". | MVP |
| B10 | Follow-up item | Exists (reminder at 09:00 the day before). It also drives the follow-ups list (D4). | MVP |
| B11 | Other active medicines (read-only) | On the read-back screen, if the clinic has *full* scope: a neutral list "Also taking (other clinics): Metformin 500 — Dr Rao". **No interaction checks or warnings, ever** (rule 1). | V1 |
| B12 | Native-script dictation | hi/te/ta/kn speech profiles understand commands and medicine names (PLAN A5 #5). | V1 |
| B13 | Print or share prescription PDF | A legally formatted prescription with registration number. | Later (it turns Rem into a prescription writer with its own format rules) |

### C. Patients

| ID | Feature | How it works | Release |
|---|---|---|---|
| C1 | Patient list and search | Search by name or last 4 digits. Filters: Active course · Consent pending · Not sharing · Low adherence (<70% over 7 days, own scope only) · Follow-up due · Open flags. Default sort: open P0/P1 first, then last visit. | MVP |
| C2 | Patient detail | Header: name, masked phone ("reveal" is logged), language, consent and sharing chips, partner status. Sections: **Plans** (T1) · **Today** (doses and status, T2-own) · **Adherence** per medicine over 7 and 30 days (T2-own) · **Messages** (T2-own; directed messages always) · **Other clinics** (T2-full). Hidden sections show *why* ("Ramesh has not shared this with Sharma Clinic") and never look like an error. Actions: new plan, repeat, stop medicine, change time, quick reply, call, resend consent, change phone/language, remove partner, ask to share (V1). | MVP |
| C3 | Shared-phone profiles | When a new name is registered on a phone the clinic already knows, the doctor chooses "same person" or "different person on this phone" (≤3 per phone). Detail shows "Shares phone with: Sita". | MVP |
| C4 | Change phone | Front desk or doctor enters the new number → a **fresh consent request goes to the new number** → on "I agree" the profile moves. The old number is never messaged (it may be recycled). | MVP |
| C5 | Share-code entry | The patient asks the bot for a share code (6 digits, valid 30 minutes) and tells the doctor. The doctor enters it → *full* scope for this clinic, even before Rem has a plan from this clinic. | V1 |

### D. Dashboard, inbox, follow-ups

**Flag priorities**: P0 emergency or self-harm · P1 question, directed message, voice note, medicine correction request · P2 missed streak, silent patient · P3 admin (delivery failure, wrong number, consent declined or no response, partner declined, time-change request, erasure notice).

| ID | Feature | How it works | Release |
|---|---|---|---|
| D1 | Dashboard | Top: "Needs action" counts by priority (P0 red, pinned). Then: today's dose board (patients with pending or missed doses, own scope only), consent pending, follow-ups due this week, delivery failures, 7-day adherence trend for the clinic. | MVP |
| D2 | Needs-action inbox | One queue per clinic. Assignee defaults to the prescribing doctor (MVP: the owner); any doctor can take a flag (V1). P0 must be **acknowledged** (stops escalation), then **resolved** with an outcome: Called patient · Sent quick reply · Asked to visit · Patient already handled · No action needed · Other (note). Notes are encrypted and clinic-only. P2/P3 can be snoozed for 1 day. Repeated messages on the same topic within 2 h append to the open flag instead of creating new ones. | MVP |
| D3 | Escalation | See section 8.3. Escalation is driven by acknowledgement, not by resolution. | MVP |
| D4 | Follow-ups due | From follow-up items: due today / this week / **overdue** (no new plan within 3 days after the date). V1: optional one-time patient nudge "Dr X asked you to come back on 12 Dec" (the doctor's own words). | MVP list; V1 nudge |
| D5 | Daily digest | 08:00 WhatsApp or email to the doctor with counts only (no names): "2 questions, 1 missed streak, 3 follow-ups today". | V1 |
| D6 | "Bot misunderstood" | On any flag or message, the doctor taps "Bot got this wrong" and picks the right intent. Only the label pair (predicted → correct) is stored for quality metrics, never the text. | MVP |

### E. Talking to patients

| ID | Feature | How it works | Release |
|---|---|---|---|
| E1 | Quick replies | Pre-translated, reviewed, sent as "Message from Dr X: …" in the patient's language. Set: "I have seen your message" · "Please call the clinic on {clinic phone}" · "Please come to the clinic" · "Please come to the clinic today" · "If this is an emergency, call 108 now". These are the doctor's own words, chosen by the doctor, so rule 1 holds. | MVP |
| E2 | Call patient | `tel:` link. After the call, a prompt asks for the outcome so the flag can be resolved. | MVP |
| E3 | Free-text reply | Allowed only if the text's script matches the patient's language (English patients: Latin). Otherwise blocked with "Use a quick reply or call". Prefix "Dr X wrote:". Rem never translates. | V1 |
| E4 | Clinic notices to patients | For example "clinic closed Monday". Only to patients with a follow-up that day, and only as a utility message. | Later |

### F. Settings and admin

| ID | Feature | How it works | Release |
|---|---|---|---|
| F1 | Profile | Name, registration details (locked once verified; change → re-verify), specialty, languages spoken. | MVP |
| F2 | Personal dictionary | Stored on the server per doctor (C14). List, add (say it plus type the spelling), delete. Existing guards apply (`teachableWord`, no digits). Toggle "Help improve Rem's medicine list (anonymous)", default ON, explained at onboarding. | MVP |
| F3 | Default dose times | See A6. Per-patient override = change time (B8). | MVP |
| F4 | Clinic settings | MVP: name, phone, address, hours, languages, QR code rotate. V1: quiet hours (within platform bounds 21:00–08:00), repeat policy (only *fewer* repeats than platform default), after-hours alerts per doctor. | MVP / V1 |
| F5 | Team | Invite a doctor or front desk by phone → OTP sign-up → doctor goes through verification → joins. Remove a member, transfer ownership. | V1 |
| F6 | Notification preferences | Push categories, WhatsApp alerts, email digest, after-hours emergency. | MVP basic |
| F7 | Usage and billing | MVP: read-only usage (active patients this month, messages sent, estimated cost). V1: plan, invoices with GST, payment (UPI autopay or card), payment failure banners. | MVP / V1 |
| F8 | Data export | Owner only, OTP step-up. CSV/PDF of roster (T0), the clinic's plans (T1), and adherence only for patients with *own* scope. Link expires in 24 h. Audited, watermarked with clinic and date. | V1 |
| F9 | Clinic audit log | Who opened which chart, revealed which phone, exported, changed settings, approved support. | V1 |
| F10 | Devices and sessions | List devices, sign out others, new-device login alert. | MVP |
| F11 | Leave or close clinic | Flows 6e and 5.2. | V1 UI (MVP via Support) |
| F12 | Help | Patient-message preview in any language (keep the phone simulator on web), FAQ, "Contact Rem support" (WhatsApp or email, warned not to include patient details). | MVP |

### 2.2 Mobile vs web

| Feature | Mobile | Web | Reason |
|---|---|---|---|
| Voice prescription | ✅ primary | ✅ | The phone mic is closest to the doctor in a noisy room. Many OPD desks have a PC with a headset, and the existing app is web. |
| Check-ins, pick patient | ✅ | ✅ | Used at the moment of consult on either device. |
| Needs-action inbox, acknowledge/resolve, quick reply, call | ✅ primary | ✅ | Emergencies arrive when the doctor is away from the desk. |
| Push alerts, app lock | ✅ only | — | Only the phone is with the doctor 24 hours a day. |
| Patient list and detail | ✅ (compact) | ✅ (full) | Quick look on the phone, deep review on screen. |
| Dashboard | ✅ counts and today | ✅ full | Tables and trends need width. |
| Onboarding, mic test, test plan | ✅ | ✅ | Either device. The mic test must run on the device used for dictation. |
| Verification upload | ✅ (camera) | ✅ | Photo of certificate. |
| Clinic settings, QR poster print, default times | — | ✅ only | Rare tasks and printing. |
| Team, billing, export, audit log, dictionary bulk edit, favourites management | — | ✅ only | Admin tasks; export must not land on a lost phone. |

Recommendation for the architect: MVP "app" = the existing web app as an installable PWA with Web Push. Go native Android in V1 if push or mic is unreliable in the pilot. iOS comes after Android, because almost all target doctors use Android.

---

## 3. Patient WhatsApp bot

### 3.1 Principles
1. One Rem WhatsApp number for all clinics (MVP). Every message names the doctor and the clinic.
2. **Buttons first, numbers second, keywords third.** Anything that expects an answer carries ≤3 reply buttons or a list (≤10 rows).
3. **The safety check runs first** on every inbound text from patients, partners and unknown senders, before any state handling.
4. One classifier for all 5 languages (patients type in any of them). **Replies always use the profile's set language** (rule 5).
5. Every outgoing text is a fixed, human-reviewed string. **No LLM-generated text ever reaches a patient.**
6. Whatever a human must see becomes a flag, and the bot tells the patient that it did.
7. The bot is not a chat partner. It does not reply to "ok", "thanks" or 🙏 when nothing is pending (saves noise and cost).

### 3.2 Entry points

| # | Entry | Behaviour | Release |
|---|---|---|---|
| E1 | **QR check-in**: "Hi SHM482" from any number | Valid code → language list (5 rows, each in its own script) → consent in that language (I agree / No) → "Type your name, or tap Skip" → "Thank you. Show this to the doctor." The patient appears in the clinic's **Checked in today** list. Check-ins with no plan expire after 24 h (data deleted, unless the profile already existed). Known profile → skip language and name, show "Checked in at Sharma Clinic". Code is rate limited per clinic. | MVP |
| E2 | **Doctor-initiated consent** (patient did not check in) | Template `consent` (patient first name, doctor, clinic) with **I agree / No / Not me**. Nudge once at 24 h. At 72 h, P3 flag "No response — check number". At 7 days the held plan expires. | MVP |
| E3 | **Known patient says "Hi" unprompted** | Reminder pending → resend that reminder with its buttons plus "Type MENU for more". Otherwise → main menu. | MVP |
| E4 | **Reply to a reminder** | Button, text, or a 👍 reaction on the reminder message → intent handling (3.4). | MVP |
| E5 | **Unknown number, no code** | Safety check. Emergency words → 108 reply (English + Hindi). Otherwise one fixed notice per 30 days, in English + Hindi: "This is Rem, a reminder service used by clinics. We don't have your number. If your doctor uses Rem, scan the clinic's QR code or ask the clinic." Message not stored; only a keyed hash + timestamp is kept for 30 days. | MVP |
| E6 | **Partner invite or partner reply** | Section 4. | MVP |
| E7 | **"View plan" tap** on a `plan_ready` template | Opens the window → full plan (free-form) plus voice note. | MVP |
| E8 | **Doctor test number (sandbox)** | Behaves as a patient, with a "TEST" prefix on every message. | MVP |

### 3.3 Main menu (yes, there is one)
Shown on "menu", "0", a greeting with nothing pending, or after one "I didn't understand". It is a WhatsApp list message with titles ≤24 characters per language, checked in the strings console. Typing the row number works too.

| # | Row | What it does | Release |
|---|---|---|---|
| 1 | Today's medicines | Today's slots with status (✅ taken, ⏳ due, ❌ missed), medicine names in Latin script as on the plan. | MVP |
| 2 | My plan | Resends the active plan(s) in full, plus the voice note if voice mode is on. | MVP |
| 3 | Message my doctor | "Type your message for Dr X" → the next text becomes a P1 directed message → "I have sent this to Dr X. If this is an emergency, call 108." Offered only while a plan is active or within 90 days of the last one. With several clinics → "Which doctor?" buttons or list. | MVP |
| 4 | My records | Records PDF (exists), plus "Who can see my history" list: each clinic with Own / Full / Not sharing. | MVP |
| 5 | Sharing | Share or stop sharing per clinic (list). | MVP |
| 6 | My helper (partner) | Shows the partner's name and status. Remove (MVP). Add (V1). | MVP |
| 7 | Language | List of 5. Confirmation is sent in the new language. The clinic sees the change in-app (not a flag). | MVP |
| 8 | Stop reminders | Explains, then asks to confirm "Stop all" (= STOP). V1 adds "Pause 1 / 3 / 7 days". | MVP |
| 9 | Help & privacy | What Rem is, how buttons work, privacy notice link, grievance officer contact, "Delete my data". | MVP |
| 10 | My doctor & clinic | Doctor name, clinic name, clinic phone, OPD hours. | MVP |

Before consent, only consent buttons, Language, Help, Not me and STOP work.

### 3.4 Intent inventory

The **existing** keyword lists in `src/lib/bot.ts` cover taken, later, yes, no, emergency, medical, self-harm, records, share on/off, stop, start. New intents are listed in 3.5.

| Intent | Triggers (behaviour level) | When allowed | Bot does | Clinic sees | Release |
|---|---|---|---|---|---|
| **self_harm** | Existing SELF_HARM list, all 5 languages | Always, any sender | Tele-MANAS 14416 + 108 lines, plus a "clinic hours" honesty line (3.8 row "3 AM"). Partner alert (section 4). | P0 to every clinic with an active plan | MVP |
| **emergency** (incl. overdose) | Existing EMERGENCY / BODY+ACHE / BREATH+TROUBLE / OUT_COLD / OVERDOSE | Always, any sender | 108 line + "I have sent this to Dr X" + clinic-hours line. Partner alert. Not rate limited. | P0 | MVP |
| **medical question / symptom** | Existing MEDICAL list or "?" | After consent | "Please ask Dr X. I have told the doctor." Never an answer. | P1 directed message | MVP |
| **taken** | Taken button, existing TAKEN list, 👍 / ✅ or a 👍 reaction on the reminder | A slot is pending, or a late report ≤12 h | "Noted ✅". All doses in the slot → taken. Partner told only if the partner had been asked for this slot. | Adherence | MVP |
| **taken (some)** | "Not all" button → checklist of the slot's medicines | Slot with >1 medicine | Marks the ticked ones taken, leaves the others pending | Adherence | MVP |
| **later** | Remind-later button, LATER list | Slot pending; max 2 snoozes per slot | "OK, I'll remind you in 15 minutes." Partner timing unchanged (exists). Missed still at +120. | — | MVP |
| **not taken** | NEGATION + taken words ("didn't take", "भूल गया") | Slot pending | "Noted." Status `skipped (patient said)`. **Never "take it now" or "skip it"** (rule 1). | Adherence (counts as missed for streaks) | MVP |
| **yes / ok** (bare) | YES list | Exactly one slot pending → taken. Otherwise → buttons. Nothing pending → no reply. | — | — | MVP |
| **records** | Existing | After consent | PDF in the patient's language (exists). Several profiles on the phone → "Whose records?" | — | MVP |
| **share_on** | "share with Dr X" (existing) | After consent | Match among clinics that have treated this profile. 1 match → confirm button. 0 → "I can share only with doctors who sent you a plan through Rem" (V1: + share code). | In-app notice | MVP |
| **share_off** | Existing | After consent | 1 clinic → confirm. Several → list incl. "All". Reply states that reminders continue. | "Not sharing" chip | MVP |
| **who_can_see** | "who can see", menu 4 | After consent | Per-clinic sharing list | — | MVP |
| **STOP** | Exact "STOP" (any case), "band karo", "बंद" (existing) | Always | Stops all messages from all clinics (patient) or all partner messages (partner). One confirmation text. Pending doses paused (kept, not deleted). | P3 "Patient sent STOP" | MVP |
| **START** | Exact "START", "शुरू" | After STOP | Consent restored per clinic as before. Remaining doses of still-active courses regenerated from now (C10). Reply lists what restarted. | In-app notice | MVP |
| **menu / greeting** | 3.5 | Always | E3 rules | — | MVP |
| **help** | 3.5 | Always | Help text (menu 9) | — | MVP |
| **language** | 3.5 | Always | Language list. Also offered once if 3 messages in a row arrive in another script. | In-app notice | MVP |
| **today** | 3.5 | After consent | Menu 1 | — | MVP |
| **my plan** | 3.5 | After consent | Menu 2 | — | MVP |
| **my doctor** | 3.5 | After consent | Menu 10. "Message doctor" button → menu 3 | — | MVP |
| **message doctor** | "message doctor", "tell doctor" | Active plan or ≤90 days | Menu 3 | P1 | MVP |
| **change reminder time** | 3.5 | After consent | **MVP: the patient cannot change it.** "Dr X set these times." + button "Ask clinic to change" → P3 flag with the requested time. **V1 "My day":** the patient sets breakfast, lunch, dinner and bed times (choices within ±2 h of the defaults). Only **slot-based** doses ("after breakfast") follow. Doses with an explicit clock time from the doctor never move. Clinic sees the change. Reason: "after breakfast" at the patient's real breakfast is still exactly what the doctor said; a clock time is not. | P3 / in-app | MVP / V1 |
| **pause** | "pause", menu 8 | After consent | Buttons 1 / 3 / 7 days. "Your medicine plan is unchanged. Ask Dr X before stopping any medicine." | P3 notice | V1 |
| **partner remove** | 3.5 + menu 6 | Patient | Confirm → partner gets a neutral "You will no longer get messages about Ramesh" → pending partner checks cancelled | In-app notice | MVP |
| **partner add** | Patient sends a contact card or "add helper" | Patient | Partner invite flow (section 4) | In-app notice | V1 |
| **correction** | "wrong name", "wrong medicine", "galat" | After consent | Name: "Type your correct name" → updates the patient-facing name, clinic notified. Medicine or dose: "Only Dr X can change your plan. I have told the doctor." | P3 (name) / P1 (medicine) | MVP |
| **delete my data** | 3.5, menu 9 | Always (incl. partner, for their own number) | Flow 6f | P3 notice | MVP |
| **change number** | "change number" | Patient | V1: "Send your new number" → consent request to the new number → on agree the profile moves. MVP: "Please ask your clinic to update it." | In-app | MVP text / V1 flow |
| **chit-chat / thanks / ok** | "thanks", "ok", 🙏, "good morning" | Nothing pending | No reply, no flag | — | MVP |
| **abusive** | Wordlist per language (V1) | Always | One neutral reply: "I can only help with medicine reminders." After 5 in 24 h, free-text replies are muted for 24 h. Safety check and reminders continue. | Not flagged unless safety words appear | V1 |
| **unclear** | Anything else | — | Slot pending → "Please tap Taken or Remind later" (once per slot). Otherwise → "I didn't understand" + menu. | Free text ≥3 words, or with "?" → one P2 "Unread message" per profile per day (texts appended). Shorter texts are not flagged. | MVP |

### 3.5 Keywords for new intents (examples; final lists live in the strings console and need native-speaker sign-off)
Numbers (`0` = menu, `1–10` = menu rows) and the English words STOP, START, MENU, HELP always work in every language.

| Intent | en | hi | te | ta | kn |
|---|---|---|---|---|---|
| menu / greeting | menu, hi, hello | menu, namaste, मेनू, नमस्ते | menu, namaskaram, మెనూ, నమస్కారం | menu, vanakkam, மெனு, வணக்கம் | menu, namaskara, ಮೆನು, ನಮಸ್ಕಾರ |
| help | help | madad, मदद, सहायता | sahayam, సహాయం | udhavi, உதவி | sahaya, ಸಹಾಯ |
| language | language | bhasha, भाषा | bhasha, భాష | mozhi, மொழி | bhashe, ಭಾಷೆ |
| today | today | aaj, आज की दवा | eeroju, ఈరోజు మందులు | indru, இன்றைய மருந்து | indu, ಇಂದಿನ ಔಷಧಿ |
| my plan | plan, my medicines | meri dawai, मेरी दवाइयाँ | naa mandulu, నా మందులు | en marundhu, என் மருந்துகள் | nanna aushadhi, ನನ್ನ ಔಷಧಿಗಳು |
| my doctor | doctor | doctor, डॉक्टर | doctor, డాక్టర్ | doctor, டாக்டர், மருத்துவர் | doctor, ಡಾಕ್ಟರ್, ವೈದ್ಯರು |
| partner | helper, partner | sahayak, सहायक | sahayakulu, సహాయకులు | udhaviyaalar, உதவியாளர் | sahayaka, ಸಹಾಯಕ |
| change time | change time | time badlo, समय बदलो | samayam marchandi, సమయం మార్చండి | neram maatru, நேரம் மாற்று | samaya badalisi, ಸಮಯ ಬದಲಿಸಿ |
| delete data | delete my data | data delete, मेरा डेटा हटाओ | naa data tolaginchandi, నా డేటా తొలగించండి | en data neekku, என் தரவை நீக்கு | nanna data alisi, ನನ್ನ ಡೇಟಾ ಅಳಿಸಿ |
| cancel | cancel | radd, रद्द | raddu, రద్దు | rathu, ரத்து | raddu, ರದ್ದು |

### 3.6 Reminder behaviour

| Topic | Rule | Release |
|---|---|---|
| Grouping | All tracked doses of one profile at the same clock time form **one message**: "8:30 PM — Ramesh, time for: Metformin 500 mg, 1 tablet, after dinner · Amlodipine 5 mg, 1 tablet". Buttons: **Taken** / **Remind later** / **Not all** (only if >1 medicine). With 2+ clinics, each line ends with "(Dr Rao)". Template variables join items with " · " because parameters cannot contain newlines. | MVP |
| Repeats | Patient: T, +15, +30, +60, so at most 4 messages per slot. Missed at +120. Partner (opted in): +15, +45. | MVP (Q1) |
| Quiet hours | 22:00–07:00 IST: only the first reminder, and only for doses the doctor scheduled in that window. No repeats, no partner checks, no course notices. Missed marking still happens. | MVP |
| Late report | A Taken tap or "taken" text after missed, and before the next dose of that item or 12 h → `taken (late report)`. Counts as taken; the adherence view marks it late. | MVP |
| Routines (walk, diet) | One reminder, **Done** button, no repeats, never missed or flagged. Adherence is shown separately. | MVP |
| Follow-up | 09:00 the day before (exists). | MVP |
| Course ending | For courses ≥30 days: 3 days before the last dose, "Your Amlodipine course from Dr X ends on 12 Dec. Contact {clinic} on {phone} if you have questions." Never says "refill" or "continue". | V1 |
| Course complete | The day after the last dose of the last item: "Your medicine plan from Dr X is complete." (+ the follow-up date if one exists). | MVP |
| Window and cost | Inside the window, session messages are free. Outside it, a utility template is paid. Once a patient taps, the rest of that day's reminders are usually free. A new plan outside the window → `plan_ready` template → "View plan" tap → full plan free-form. | MVP |
| Template missing in the language | **Never fall back to another language** (rule 5). Window open → send as a session message. Window closed → try the backup template of the same purpose and language → else hold the message and raise a batched P3 for the clinic (flow 6g). | MVP |
| Delivery failure | One retry after 5 minutes on transient errors → P3 `delivery` flag. 3 days of total failure → profile `unreachable`: reminders paused, flag raised, reminders resume on the next inbound. | MVP |
| Voice mode | Plan voice note on by default for every patient (TTS required in MVP). V1: per-patient "voice mode" (doctor sets "cannot read") also sends a short voice note with each in-window reminder. Templates cannot carry audio, so out-of-window reminders stay text. | MVP plan / V1 reminders |

### 3.7 Patient lifecycle (per profile; per-clinic consent shown inside)

```
             QR "Hi <code>"                 doctor confirms plan (no check-in)
 unknown ───────────────► checked_in ──┐    ┌──────────────────────────────┐
    │                     (24h expiry) │    │                              ▼
    └──────────────────────────────────┴────┴──────────────────► consent_pending(clinic)
                                                       │  I agree        │ No / Not me / 72h / 7d
                                                       ▼                 ▼
                       new plan ┌──────────────► active ◄───┐   declined | wrong_number | no_response | expired
                     ┌──────────┤                 │  ▲      │
                     │          │   last dose done│  │START │ deliveries fail 3 days
                     │          ▼                 ▼  │      ▼
                     └──── course_complete    opted_out    unreachable ──(any inbound)──► active
                           (dormant)          (STOP)
   any state ──"delete my data"──► erasure_pending (48 h, CANCEL possible) ──► erased (tombstone hash only)
```

| State | Can send to patient | Inbound handled | Exit |
|---|---|---|---|
| unknown | Notice (≤1 per 30 days) + safety | Safety, QR code | QR → checked_in; consent request → consent_pending |
| checked_in | Language, consent, name prompt | Those + safety | Plan within 24 h → active; else data deleted |
| consent_pending | Consent + one nudge | Consent buttons, Not me, language, help, STOP, safety | I agree → active; No → declined (P3); Not me → wrong_number (P3, number locked for this clinic and name); 72 h → P3; 7 days → expired |
| active | Everything | Everything | Courses end → course_complete; STOP; erasure; failures → unreachable |
| course_complete | Follow-up reminder, quick replies, plan_ready | All. Directed messages to the clinic for 90 days; emergency flagged to the last clinic for 1 year. | New plan → active |
| opted_out | Only the STOP confirmation and replies to START or erasure requests | START, delete, safety (108 reply still sent) | START → previous state |
| unreachable | Nothing until inbound | Everything | Inbound → active |
| erasure_pending | Erasure confirmation | CANCEL, safety | 48 h → erased; CANCEL → previous |
| erased | Nothing (re-adding needs fresh consent) | Treated as unknown | New consent → new profile |

### 3.8 Edge cases (decided behaviour)

| Case | Decided behaviour | Release |
|---|---|---|
| **One phone, several patients** (≤3 profiles) | Every message starts with the person's name. Consent is asked per profile ("for Ramesh"). Buttons carry the slot id, so taps are unambiguous. Free-text "taken" with 2+ profiles pending → "Who took it?" with name buttons. Menu items ask "For whom?". A 4th profile on the same phone is refused; the doctor is told to use another number. | MVP |
| **Partner for several patients** (≤5) | Every check names the patient. Buttons carry the slot id. Ambiguous free text → name buttons. | MVP |
| **Partner who is also a patient** | Labels "Your medicine:" vs "About Ramesh:". An ambiguous "yes" while both are pending → "Your medicine or Ramesh's?" | MVP |
| **Patient seeing several doctors** | Each clinic has its own consent and scope. Slots merge across clinics with "(Dr Rao)" tags. Questions → "Which doctor?". Emergencies → P0 to every clinic with an active plan (DPDP s.7(d) medical-emergency ground). | MVP |
| **Patient changes number** | MVP: the clinic updates it and a fresh consent goes to the new number; the old number is never messaged. V1: self-service from the old number with consent on the new one. | MVP / V1 |
| **Wrong number given by the doctor** | The consent shows only the first name, doctor and clinic, **never medicines**. "Not me" → wrong_number, P3, number locked for that clinic and name. No reply in 72 h → P3 "check number". Consent live status (B4) catches it in the room. | MVP |
| **Patient voice notes** | MVP: reply "I can't listen to voice messages yet. Please tap a button or type. **If this is an emergency, call 108 now.**" (the 108 line is always added, because the audio cannot be screened), plus a pre-recorded audio version of that reply in the patient's language. P1 "Voice note received" flag; the clinic can play the audio only with *own* scope. V1: speech-to-text in 5 languages → same classifier, transcript plus audio for the doctor. | MVP / V1 |
| **Images** | Not downloaded or stored. "I can't read photos. Please show it to Dr X at your visit." Later: photo uploads (lab reports) with consent. | MVP |
| **Stickers** | Treated as unclear if a slot is pending; otherwise ignored. | MVP |
| **Reactions** | 👍 / ✅ / ✔️ on a reminder → taken for that slot. All other reactions are ignored. | MVP |
| **Contacts / location** | MVP: "I can't use this yet." V1: a contact card = add partner. | MVP |
| **Messages at 3 AM** | The bot answers normally. Safety replies add an honest line: "Rem is not watched at night. Sharma Clinic will see your message when it opens at 9:00." No outbound repeats in quiet hours. | MVP |
| **Replies after a course ends** | "taken" → "No medicine is due. Your plan from Dr X ended on 12 Dec." Questions ≤90 days → P1 to that clinic, labelled "course ended". >90 days → "Please contact {clinic} on {phone}", no flag. Emergency → 108 always, plus P0 to the last clinic within 1 year. | MVP |
| **24-hour window closed** | Templates only. `plan_ready` + "View plan" for plans. A reply opens the window. | MVP |
| **Patient cannot read** | Plan voice note (MVP, default on). Buttons always in the same order (Taken first), and the voice note explains "press the first button after you take your medicine". Partner suggested by the doctor's own choice. Voice reminders in V1. IVR Later. | MVP / V1 / Later |
| **Unexpected language** | All 5 languages are classified regardless of setting. Replies stay in the set language. After 3 messages in another script → offer a language change once. Unsupported language (e.g. Marathi) → safety check (partial coverage), "unclear" reply, P2 for a human to read. Known gap documented. | MVP |
| **Abusive messages** | See intent "abusive". | V1 |
| **Forwarded messages** (webhook `context.forwarded`) | Never treated as a command, consent or dose confirmation. The safety check still runs (108 reply; flag marked "forwarded"). Otherwise: "I can't act on forwarded messages. Type your own message or tap a button." | MVP |
| **Edited messages** | Ignored for dose status. Safety check runs on the edited text. | MVP |
| **Stale or old button** | Slot already taken → "Already noted". Missed and late-report window passed → "This reminder has closed." | MVP |
| **Taps on another profile's buttons** | Rejected (button tied to the sender's number and profile; exists). | MVP |
| **Minor patient** | The doctor ticks "Under 18" → consent addressed to the parent or guardian for the child; the guardian's number is the patient number. | V1 |
| **Patient dies or is admitted** | The doctor uses "Stop all reminders" (B7) with an optional reason. Nothing is sent to the patient when the reason is "deceased". | MVP (stop) / V1 (reason) |
| **Group chats** | Rem never joins or posts in groups. | MVP |

### 3.9 The bot NEVER
- Answers a medical question, interprets a symptom, or says "take it now", "skip", "double" or "it's fine" (rule 1).
- Changes a dose, medicine or doctor-set clock time (rule 1). Only the doctor can.
- Sends anything to a patient before the doctor's confirm (rule 2) or before the patient's consent.
- Guesses: an ambiguous reply gets buttons, never an assumption (rule 3).
- Shows one clinic's data to another without the patient's grant, or shows any data to a partner beyond 4.3 (rule 4).
- Writes in a language other than the profile's set language, or falls back to English when a template is missing (rule 5).
- Sends machine-generated or machine-translated text.
- Sends marketing, ads, health tips or "wellness" content.
- Messages an old number after a number change, or a number that tapped "Not me".
- Treats a forwarded message as the patient's own instruction.
- Promises that a doctor will reply within a set time.
- Stores images or unknown senders' message text.

---

## 4. Accountability partner

### 4.1 Lifecycle

| Step | Behaviour | Release |
|---|---|---|
| Who adds | The doctor, by voice ("companion mode on, partner Lakshmi, 91234…"), for serious conditions (as in the spec). V1: the patient can add one too (contact card or "add helper"). | MVP / V1 |
| Patient side | The patient's consent message says "Lakshmi will also be asked to confirm your doses. If you send an emergency message, Lakshmi will be asked to check on you." The patient agrees to both with the same tap (it's their data). | MVP |
| Invite | After the patient's consent → template `partner_invite` to Lakshmi in her language (defaults to the patient's language): "Hello Lakshmi. Ramesh (patient of Dr X, Sharma Clinic) has asked Rem to message you if he does not confirm a medicine dose. You will only see the medicine name and time. Do you agree?" Buttons: **I agree / No**. The patient is told "We have asked Lakshmi." | MVP |
| Partner consent (required) | No partner checks until "I agree". One nudge at 24 h. At 72 h, P3 "Partner has not agreed" to the clinic, and the patient is told "Lakshmi has not agreed yet. Your reminders continue." "No" → P3 + patient told neutrally. | MVP |
| Active | Partner checks at +15 and +45 after a pending slot (none in quiet hours). Yes → taken (confirmedBy partner), stops both (exists). No → reminders continue (exists). | MVP |
| Partner stops | "STOP" (or "stop for Ramesh" when partnering several patients → list) → partner link ends. The patient is told: "Lakshmi will no longer get messages about your medicines." Clinic notified in-app. | MVP |
| Patient removes partner | Menu 6 → confirm → partner gets a neutral "You will no longer get messages about Ramesh." No reason is given. Pending checks are cancelled. Partner phone deleted from the profile (keyed hash kept 30 days to stop accidental re-invite loops). | MVP |
| Doctor changes partner | New invite to the new partner. The old partner gets the neutral removal message. | MVP |

### 4.2 Emergency alert to partner (decided: yes, disclosed upfront)
When the patient sends an emergency or self-harm message and has an opted-in partner, the partner gets: "Ramesh sent an urgent message to Rem at 2:07 AM. Please check on him now. If it is an emergency, call 108." **No symptom text.** Legal basis: DPDP s.7(d) (medical emergency). The patient was told at consent. Owner question Q3.

### 4.3 What the partner sees (minimum needed)

| Sees | Never sees |
|---|---|
| Patient's first name | Diagnosis, notes, other medicines not due now |
| Medicine name + dose + time **for the slot they are asked about** | Adherence %, history, records PDF, plans |
| "Ramesh took it" for a slot they were asked about (exists) | The patient's messages or questions |
| Emergency "please check on" alert (4.2) | Anything after removal |

Partner commands: Yes/No, STOP (per patient), language (own), help, delete my data (own number). If the partner sends medical text → "Please ask Dr X" + P1 labelled "partner of Ramesh". If the partner sends emergency text → 108 reply + P0.

---

## 5. Super admin console

| ID | Feature | How it works | Role | Release |
|---|---|---|---|---|
| 5.1 | **Doctor verification queue** | List of `submitted` doctors with the entered details + certificate image. Ops opens the NMC IMR search and the state council site, records "checked on <source> at <time>", then Verify or Reject with a reason (fixed list + note). SLA 1 working day. Re-verify on registration-number change. Certificate image deleted 90 days after the decision (the verification record is kept). | Support | MVP |
| 5.2 | **Clinic lifecycle** | States: trial → active → past_due → suspended → offboarded. **Non-payment:** 14-day grace, then new plans blocked; **active courses run to their end** (stopping someone's reminders mid-course is a harm); then read-only. **Suspend for cause** (fake doctor, misuse): new plans and pending consents cancelled at once, active reminders stopped with a neutral patient message ("Reminders from {clinic} have stopped. Please contact your doctor."), open flags closed. Needs the platform admin (+ a second admin in V1). **Offboard:** export offered → active courses run to end → 90 days read-only → data deleted except legal-hold records (encrypted, only reachable through a DPDP or legal request). | Platform admin | MVP (manual) / V1 (UI) |
| 5.3 | **Plans and billing** | Plan catalogue (seat price, included active patients, overage), trials, coupons for pilots, GST invoices, payment gateway status, dunning (day 0 / 7 / 14 emails + in-app). | Billing | V1 (MVP: pilot is free, usage only) |
| 5.4 | **Usage and WhatsApp cost per clinic** | Per clinic per day: active patients, messages by category (session vs utility template vs auth), estimated cost (editable rate card), templates per active patient, TTS characters, STT minutes, LLM tokens per visit. Alert when cost per active patient exceeds a threshold. | Support / Billing | MVP |
| 5.5 | **WhatsApp numbers and templates** | Numbers: status, quality rating, messaging-limit tier, throughput errors. Template matrix (template × language): status (approved / pending / rejected / paused / disabled), category, version, rejection reason, last status change (from Meta webhooks). A **language is offered for new patients only when all core templates in it are approved** (consent, reminder, partner_invite, partner_check, plan_ready, followup, notice). Submit or resubmit goes through the strings workflow. | Support / Content | MVP (status view) / V1 (submit from console) |
| 5.6 | **Medicine master and brand map** | Generics (name, aliases, native-script aliases, form, allowed units; **no default doses**), brands → generic, combination brands, **risky sound-alike pairs** (always asked). Every change needs a proposer + reviewer (pharmacist), is versioned, ships to all doctors, can be rolled back. Starting size: ~300 generics + top ~2,000 brands from the pilot doctors' lists. A licensed drug database in V1. | Content | MVP via code review / V1 editor |
| 5.6b | **Dictionary → global proposals** (no PHI) | Each doctor's opted-in entries (heard → correct) are filtered **on the clinic side** before leaving: drop the entry if heard or correct matches any patient name in that clinic, contains digits, or is under 3 letters. The server only aggregates pairs taught by **≥3 different doctors**. The proposal shows the pair + count, **never doctor or clinic ids**. The reviewer accepts as alias, as new medicine, or rejects. | Content | V1 |
| 5.7 | **Translation strings** | Every patient-facing string by key × 5 languages. Status: draft → native-speaker reviewed → clinical-meaning reviewed (medicine and health phrases) → live. Reviewer names are recorded. Validators: button ≤20, list row ≤24, template body ≤1024, no newlines in variables, placeholders intact. Phone-mock preview. Strings tied to a template are flagged "needs Meta re-approval". Nothing goes live without native review (README known limit). | Content | MVP read-only (strings in code + review checklist) / V1 editor |
| 5.8 | **System health** | Scheduler lag (oldest due-but-unsent slot; alert >2 min), reminders sent vs due per hour, delivery failure rate by error code (alert >2% per hour), webhook 4xx/5xx and signature failures, queue depth, window ratio (cost), OTP delivery success, STT/LLM/TTS latency and error rate, P0 reply latency (alert >60 s). Alerts to on-call via email + WhatsApp. | Support | MVP |
| 5.9 | **Safety oversight** (no content) | P0 SLA board: clinic, flag age, acknowledged yes/no, after-hours yes/no. **Never the text, patient name or phone.** Breach (section 8.3) → Ops task: call the clinic phone with a script ("Your Rem inbox has an urgent patient message waiting"), log the outcome. Monthly safety summary per clinic (counts, median ack time). Bot quality: misclassification label pairs from D6, plus a synthetic test set run on every classifier change. | Support (safety hat) | MVP |
| 5.10 | **Audit log** | Append-only. Covers: logins, chart opens, phone reveals, exports, settings, consent and sharing changes (from patients), console actions, break-glass, support sessions, master and strings changes. Searchable by actor, clinic, action. Retained 3 years. | Platform admin, DPO | MVP |
| 5.11 | **DPDP requests** | Queue of: access (records PDF / who-saw-my-data), correction (name → patient directly; clinical → the clinic), erasure (flow 6f), grievance (free text from the bot's help → ticket). SLA timers: acknowledge 48 h, resolve 30 days, erasure executed ≤7 days. The DPO **triggers** actions but never reads PHI; exports go straight to the patient's WhatsApp. Breach workflow: incident record, affected profiles per clinic, patient notices (in their language) and clinic notices, Data Protection Board report within 72 h. Grievance officer name + contact published in the bot's help and the privacy notice. | DPO | MVP |
| 5.12 | **Break-glass** | Request: scope (one clinic or one profile), reason (incident or ticket id required), duration ≤60 min. MVP: platform admin approves (self-approval allowed only with a mandatory reason, auto-flagged for review). V1: a second person (DPO or another admin) must approve. During the session: banner, read-only, every view logged. The clinic owner gets an in-app + email notice within 24 h with reason and duration. Monthly review of all break-glass sessions. | Platform admin, DPO | MVP / V1 two-person |
| 5.13 | **Support tools** | **No silent impersonation, ever.** A support session = Support requests → the clinic owner approves in-app (30 min, revocable) → Support sees the clinic's screens with **PHI masked** (names → initials, phones → last 2 digits, no medicines, transcripts or messages). The doctor sees a banner "Rem support is viewing your account (masked) until 14:30". Support cannot act as the doctor (no confirm, no reply, no resolve). Unmasked data needs break-glass. Other tools: resend OTP, unlock account, re-run a failed delivery, view message *metadata* (status, error code, template, time) without text. | Support | V1 (MVP: screen-share with the doctor) |
| 5.14 | **Announcements** | In-app banner + email to doctors, targeted by plan, city or language. Never WhatsApp marketing. Scheduled, with an expiry. | Support | V1 |
| 5.15 | **Feature flags** | Per clinic, per doctor, % rollout: LLM parser, native-script STT, patient voice STT, QR check-in, voice reminders, favourites. Kill switch for each. | Platform admin | MVP (per-clinic toggles) |
| 5.16 | **Aggregated analytics (no PHI)** | Active clinics, doctors and patients; plans per day; time-to-confirm; yellow/red rate and corrections per visit; consent acceptance; STOP rate; window ratio; adherence distribution; P0 ack times; churn. **Cohort minimum 10**: any cell under 10 is hidden. No row-level export. | All console roles | V1 (MVP: core counters) |
| 5.17 | **Console security** | Separate login (email + TOTP; hardware key in V1), 8 h sessions, roles per person, every page view audited. | — | MVP |

---

## 6. End-to-end flows

### (a) New doctor signs up → first patient reminder
1. **Doctor** opens the web app or PWA → phone → OTP (`rem_otp` WhatsApp auth template) → enters the pilot invite code.
2. Creates profile (name, registration no., council, year, certificate photo) → state `submitted`. Creates the clinic (name, phone, hours, languages).
3. Mic test (A5) → reviews default times (A6) → allows push, opts in to WhatsApp alerts (A8).
4. **Sandbox test**: dictates a plan for themselves → read-back → confirm → their own WhatsApp gets `consent` → taps I agree → plan + voice note → "Send test reminder now" → taps Taken → dashboard shows it.
5. **Ops** (console 5.1) verifies against NMC IMR → doctor gets push + WhatsApp "You are verified". Sandbox banner goes away. Prints the QR poster (A9).
6. **Patient** at the desk scans the QR → WhatsApp opens with "Hi SHM482" → bot: language list → taps తెలుగు → consent in Telugu (I agree / No) → taps I agree → "Type your name or tap Skip" → "Ramesh" → "Thank you. Show this to the doctor."
7. **Doctor** sees "Ramesh · …3210 · Telugu · 10:42" under Checked in → taps it (or says "new patient Ramesh" → one-tap match) → dictates → "done" → read-back → "confirm". No attestation is needed (the patient opted in).
8. **Server** re-validates all cards are green → stores the plan → window is open, so the plan goes **free-form**: greeting + numbered plan + Telugu voice note → partner invite if companion mode is on.
9. Doses are scheduled. At the next slot, a grouped reminder goes out (session message, free, while the window is open).
10. **Patient** taps వేసుకున్నాను → "Noted ✅" → the doctor's dashboard shows taken.
- *Fallback without QR:* in step 7 the doctor dictates the phone number → ticks the attestation (B3) → confirm → `consent` template (I agree / No / Not me) → consent live status (B4) → on I agree, the plan is sent free-form.

### (b) New patient, full course (30 days, 2 medicines, follow-up)
1. Day 0: consent → plan + voice note (window open).
2. Day 0, 20:30: grouped reminder (Metformin + Amlodipine). Taken → both taken.
3. Day 1, 08:00: window still open → free reminder. No reply → +15 → +30 → +60 (templates if the window has closed). Patient taps Taken at 08:50 → taken.
4. Day 3, 20:30: no reply at all → partner (opted in) asked at +15 and +45 → Lakshmi taps Yes → taken (by partner); patient reminders stop.
5. Day 9: three slots missed in a row → `missed` each at +120 → **P2 streak flag** + patient check-in message (flow h).
6. Day 13: follow-up item "come back in 2 weeks" → reminder at 09:00 → visit on day 14 → doctor says "repeat last prescription" → read-back → confirm → old courses superseded, new courses start (plan_ready if the window is closed).
7. V1, day 41: course-ending notice 3 days before the end.
8. Day 45: last dose → next day "Your plan from Dr X is complete" → state `course_complete`. Questions route to the clinic for 90 days.

### (c) Patient reports chest pain at 2 AM
1. 02:07 Ramesh types "seene mein dard ho raha hai".
2. The safety check runs first → `emergency`. Within 60 s the bot replies in Telugu (his set language): "If this is an emergency, call 108 now." + "I have sent your message to Dr Sharma. Sharma Clinic is closed now and will see it when it opens at 9:00."
3. **Partner** (opted in): "Ramesh sent an urgent message to Rem at 2:07 AM. Please check on him now. If it is an emergency, call 108." No symptom text.
4. **P0 flag** created for Sharma Clinic (and for any other clinic with an active plan). The message text is visible to them even if sharing is off (directed message).
5. **Doctor alert**: after-hours emergency alerts ON → push + WhatsApp alert to the doctor ("Urgent patient message in Rem. Open the app." — no PHI). OFF → queued and shown as a P0 interstitial when the clinic opens.
6. Escalation (alerts ON): no acknowledgement in 15 min → re-alert + all clinic doctors who have after-hours alerts ON. At 2 h, the console safety board shows "P0 >2 h, Clinic X, after hours" (no content). If still unacknowledged 30 min after opening time → Ops calls the clinic phone.
7. Every further message from Ramesh gets the 108 line again (never rate limited) and is appended to the same flag.
8. **Doctor** acknowledges (escalation stops) → reads → calls Ramesh → resolves with "Called patient – advised hospital" (+ optional note). Optional quick reply.
9. If Ramesh is admitted, the doctor uses "Stop all reminders" (B7). Otherwise morning reminders continue as normal.
10. Audit: flag created, alerts sent, acknowledgement, chart opened, resolution.

### (d) Patient revokes sharing, then shares with a new doctor
1. Ramesh: "stop sharing" → he has one clinic → "Stop sharing with Sharma Clinic? Your reminders will continue." [Yes] [No] → Yes → "Sharma Clinic can no longer see whether you took your medicines or your messages. Reply STOP to stop reminders."
2. Sharma Clinic: patient chip becomes "Not sharing". T2 is hidden with the reason. Missed-streak flags stop for this patient (that is adherence data). Directed and safety messages still arrive.
3. Weeks later Ramesh sees **Dr Rao** at Rao Clinic → Rao dictates and confirms → `consent` names Rao Clinic → I agree → Rao gets *own* scope.
4. Because Ramesh has plans at Sharma Clinic, the bot asks: "Do you also want doctors at Rao Clinic to see your medicines from other clinics?" [Yes] [No] → Yes → Rao gets *full* scope → Rao sees Sharma's plans + adherence (B11 list at his next read-back).
5. Sharma's access does not change (still Not sharing).
6. Alternative before any plan from Rao (V1): Ramesh types "share code" → bot sends a 6-digit code (valid 30 min) → Ramesh tells Dr Rao → Rao enters it → *full* scope for Rao Clinic.
7. Sharma can tap "Ask to share" (V1) → Ramesh gets a request [Share] [Don't share]. Limit once per 30 days.

### (e) A doctor leaves a clinic (V1, multi-doctor)
1. Owner removes Dr Kumar, or Dr Kumar taps Leave. The confirmation shows counts: active patients where Kumar prescribed, open flags assigned to him.
2. At once: Kumar's sessions for this clinic are revoked, and he can no longer see clinic patients.
3. Open flags are reassigned to the owner (or a doctor the owner picks).
4. Active plans continue unchanged. Patient-facing lines that named Kumar now say "doctors at Sharma Clinic" (for example "Please ask the doctors at Sharma Clinic").
5. Patients are **not** messaged (nothing changes for them, and a message would disclose staff changes).
6. Kumar keeps his personal dictionary and favourites (his own data, no PHI). He takes no patient data with him. If he joins another clinic, patients must consent to that clinic (rule 4).
7. An owner cannot leave without transferring ownership. A single-doctor clinic leaving = offboarding (5.2).
8. All steps are audited.

### (f) Patient asks to delete all data
1. Ramesh: "delete my data" (or Menu → Help & privacy → Delete my data). With several profiles on the phone → "Whose data?" [Ramesh] [Sita] [All].
2. The bot explains in Telugu: what will be deleted (messages, reminders, helper link, your number and name in Rem); what clinics must keep by law (the prescription record, for 3 years, visible only to the clinic that wrote it); reminders stop now. [Delete] [Cancel].
3. Delete → STOP behaviour now → "Your data will be deleted on 29 Nov at 10:15. Reply CANCEL before then to keep it." The DPO queue records the request.
4. Clinics with a link get a P3 notice: "Patient requested erasure. Reminders stopped."
5. At 48 h: delete messages, dose events, flag texts, transcripts, partner link, check-ins and consent records' contact data. Plans are reduced to the legal record (date, doctor, confirmed items, patient name) in **legal hold**, hidden from lists and search, and reachable only through a clinic-owner legal request (audited). The phone is replaced by a **tombstone** (keyed hash + date) so no one can re-add the number without fresh consent.
6. Just before the phone is removed: "Your data has been deleted." Done.
7. The DPO queue marks it completed (SLA ≤7 days). Backups expire within 30 days (stated in the notice).
8. Partner's erasure of their own number = partner removal + deletion of their number.

### (g) Template rejected, or number rate-limited
**Template rejected, paused or disabled**
1. A Meta template status webhook → the console matrix turns red → alert to Ops and Content.
2. The console computes the impact: language, purpose, and the patients whose next out-of-window message needs it.
3. Sending rules: window open → session message (fine). Closed → **backup template** of the same purpose and language. None → the message is held and marked `undelivered:template`, with a **batched P3 per clinic** ("12 patients did not get today's Telugu reminders because WhatsApp paused a message. Rem is fixing it."). **Never another language.**
4. If the consent or partner_invite template is missing in a language, that language is disabled for new patients and the doctor sees a warning at language choice.
5. Content edits the string → native review → resubmit → approved → held messages resume (skipped if their dose time is more than 2 h past).

**Rate-limited or quality drop**
1. Signals: messaging-limit reached, quality rating Yellow/Red, throughput or spam error codes.
2. Priority queue: P0 safety replies → replies to inbound (session) → first reminders → partner checks → repeats → consent requests → course notices. **Repeats are dropped first.**
3. New consent requests are throttled (they open new conversations).
4. If delays exceed 15 min, a clinic banner says "WhatsApp delays — reminders may arrive late". The console raises an incident.
5. V1: a warm standby number is used only for **new** patients while the primary is restricted. Existing conversations never switch numbers (that would confuse patients and need new opt-in).
6. Afterwards: review STOP and block rates per template and adjust wording or cadence.

### (h) Missed-dose streak
1. Slot 20:30 is unconfirmed → T, +15, +30, +60 (+ partner +15, +45) → at 22:30 `missed`. No flag.
2. **Streak flag (P2)** when any of these holds: 3 consecutive missed or skipped slots · 2 consecutive for a patient with a partner (the doctor judged it serious) · <50% taken over the last 3 days with ≥4 slots due. **Only if the clinic has *own* scope.**
3. The patient gets one check-in (at most once per 7 days), at the next non-quiet hour: "Ramesh, I have not heard from you about your medicines since Monday 8:30 PM. Tap 'Got it' if you are getting these messages. To tell Dr X something, tap 'Message doctor'." [Got it] [Message doctor]. No advice about the missed doses.
4. No inbound for 48 h while messages show *read* → profile marked "silent" (P2). Not delivered → `unreachable` (P3 delivery).
5. The doctor sees "Missed 3 in a row: Metformin + Amlodipine, Mon 20:30, Tue 08:00, Tue 20:30" → calls, sends a quick reply, or stops the plan → resolves with an outcome.
6. "Got it" from the patient is appended to the flag. Adherence data does not change. The streak counter resets on the next taken slot.

---

## 7. Notifications matrix

Language: patients and partners always get their set language. Doctor UI and alerts are English in MVP (Hindi UI Later). Console is English. SMS: doctor OTP fallback only (V1); **no SMS to patients** in MVP.

| Event | Recipient | Channel | Timing | Release |
|---|---|---|---|---|
| Check-in language, consent, name prompt | Patient | WhatsApp (session) | Immediately | MVP |
| Consent request | Patient | WhatsApp template | On doctor confirm | MVP |
| Consent nudge | Patient | WhatsApp template | +24 h, once | MVP |
| Plan + voice note | Patient | WhatsApp session | On consent or confirm, window open | MVP |
| Plan ready ("View plan") | Patient | WhatsApp template | Confirm with window closed | MVP |
| Full-scope sharing question | Patient | WhatsApp session | Right after consent, if other clinics exist | MVP |
| Dose reminder + repeats | Patient | WhatsApp (session or template) | T, +15, +30, +60. Quiet hours: first only. | MVP |
| Partner invite / nudge | Partner | WhatsApp template | After patient consent; +24 h | MVP |
| Partner check | Partner | WhatsApp (session or template) | +15, +45 | MVP |
| "Ramesh took it" | Partner | WhatsApp | When the patient confirms a slot the partner was asked about | MVP |
| Emergency "please check on" | Partner | WhatsApp | Immediately | MVP |
| Safety reply (108 / 14416) | Patient, partner, unknown | WhatsApp session | <60 s | MVP |
| Directed message acknowledgement | Patient | WhatsApp session | Immediately | MVP |
| Doctor quick reply | Patient | WhatsApp (session or template `doctor_message`) | When sent | MVP |
| Plan changed / medicine stopped / time changed | Patient | WhatsApp template | On doctor confirm | MVP |
| Follow-up reminder | Patient | WhatsApp template | 09:00, day before | MVP |
| Streak check-in | Patient | WhatsApp template | Next non-quiet hour, ≤1 per 7 days | MVP |
| Course complete | Patient | WhatsApp | Day after the last dose, 10:00 | MVP |
| Course ending | Patient | WhatsApp | 3 days before, 10:00 | V1 |
| Sharing, language, partner change confirmations | Patient | WhatsApp session | Immediately | MVP |
| Records PDF | Patient | WhatsApp document | On request | MVP |
| Erasure scheduled / done | Patient | WhatsApp | Immediately / at 48 h | MVP |
| Unknown-number notice | Unknown | WhatsApp session | ≤1 per 30 days | MVP |
| P0 emergency | Assigned doctor → all clinic doctors | Push + WhatsApp alert (no PHI) + in-app interstitial | Immediately (after hours only if ON); re-alert 15 min | MVP |
| P1 question, voice note | Assigned doctor | Push (batched every 30 min) + in-app | Clinic hours | MVP |
| P2 streak / silent | Clinic | In-app + daily digest | Next morning | MVP (digest V1) |
| P3 delivery, wrong number, declined, no response | Clinic (front desk in V1) | In-app | Batched hourly | MVP |
| New check-in | Clinic | In-app live list | Immediately | MVP |
| Consent given (live status) | Prescribing doctor | In-app | Immediately | MVP |
| Sharing granted or revoked | Clinic | In-app | Immediately | MVP |
| Verification approved / rejected | Doctor | Push + WhatsApp + email | On decision | MVP |
| New device login | Doctor | WhatsApp + email | Immediately | MVP |
| Support session request / break-glass notice | Clinic owner | In-app + email | Immediately / ≤24 h | V1 / MVP |
| WhatsApp delays banner | Clinic | In-app | While the incident is open | MVP |
| Trial ending, invoice, payment failed | Clinic owner | Email + in-app | −7 days / monthly / day 0, 7, 14 | V1 |
| Announcements | Doctors | In-app + email | Scheduled | V1 |
| Daily digest | Doctor | WhatsApp or email (counts only) | 08:00 | V1 |
| Template status change, quality drop | Ops, Content | Console + email + WhatsApp | Immediately | MVP |
| Scheduler lag, failure spike, webhook errors | On-call | Email + WhatsApp | On threshold | MVP |
| P0 SLA breach | Ops (safety) | Console + WhatsApp | 2 h; opening + 30 min | MVP |
| Verification submitted | Ops | Console + email | Immediately | MVP |
| DPDP request / SLA nearing | DPO | Console + email | Immediately; at 80% of SLA | MVP |
| Break-glass request | Approver | Console + WhatsApp | Immediately | MVP |

---

## 8. Safety and compliance features (product level)

### 8.1 Consent records
- Each consent event stores: profile, clinic, purpose and scope (service / own / full / partner / emergency-partner-alert), **text version id + language shown**, method (button tap + WhatsApp message id · QR check-in · doctor attestation with doctor id), timestamp, and later changes (who, when, how).
- The patient can ask "my consents" (inside menu 4) and get each clinic + scope + date.
- Privacy notice is versioned. A material change triggers a re-consent prompt at the next inbound. Old consents stay valid until then only if the purpose has not widened.
- Doctor attestation (B3) is recorded as an opt-in, not as DPDP consent. The patient's own tap remains the consent.

### 8.2 Retention (decided numbers; legal sign-off in Q6)

| Data | Keep for | Then |
|---|---|---|
| Confirmed plans (items, doctor, date) + dose events | 3 years after the patient's last plan at that clinic (IMC regulations: 3 years) | Delete |
| Dictation transcript | 1 year | Delete (the confirmed cards remain the record) |
| Dictation audio (if server STT) | Not stored; deleted after processing (≤24 h) | — |
| Patient/partner inbound messages, flag texts, doctor notes | 1 year after the related course ends | Delete |
| Outbound message text | 1 year | Delete text, keep metadata (status, template, cost) 3 years for billing |
| Consent records | Relationship + 3 years | Delete |
| Audit log | 3 years (DPDP Rules require ≥1 year of logs) | Delete |
| Check-ins without a plan | 24 h | Delete |
| Consent never answered | Phone + held plan text: 30 days | Phone deleted; plan kept as the clinic record |
| Erasure tombstone (keyed phone hash) | 3 years | Delete |
| Unknown-number hash | 30 days | Delete |
| Certificate images (verification) | 90 days after the decision | Delete |
| OTP codes | 24 h | Delete |
| Doctor sessions | 30 days rolling | — |
| Backups | 30 days rolling | Erasure propagates on rotation |
| Offboarded doctor profile | 3 years (audit) | Dictionary deleted at 90 days |

### 8.3 Escalation SLAs

| Priority | Patient gets | Doctor notified | Acknowledge / resolve | Escalation |
|---|---|---|---|---|
| **P0** emergency / self-harm | 108 (+14416) at once + honest clinic-hours line | Push + WhatsApp alert at once (after hours only if ON), in-app interstitial on every screen | Acknowledge ≤15 min (clinic hours) | 15 min: re-alert + all clinic doctors → 60 min: Rem Ops calls the clinic phone (clinic hours) → 2 h: console safety board. After hours with alerts OFF: the clock starts at opening. |
| **P1** question, voice note, directed message | "I have told Dr X" | Push (batched every 30 min) + in-app | Resolve ≤1 working day | Day 1: re-notify owner. Day 3: counts in the monthly safety summary. |
| **P2** streak, silent, unread | Streak check-in | In-app + digest | Resolve ≤2 working days | Owner digest |
| **P3** admin | — | In-app | Resolve ≤3 days | None |

### 8.4 Emergency handling rules
- The safety check runs before everything, for every sender, in every state, including opted-out and unknown numbers.
- The emergency reply is never rate limited, never waits for the scheduler, and never depends on templates (an inbound message always opens the window).
- A false positive is acceptable. A false negative is not: the word lists err wide, and voice notes always get the 108 line.
- Rem never triages or tells someone "it's not serious". It never promises a doctor callback time.
- Every P0 creates an audit trail: inbound time, reply time, alerts, acknowledgement, resolution.

### 8.5 What must be visible on screens where a human must act
- A **global "Needs action" bar** on every doctor screen, with counts by priority. Any open, unacknowledged P0 shows a **full-screen interstitial** when the app opens or comes to the foreground, until it is acknowledged.
- Patient rows and cards with an open P0/P1 show a coloured strip.
- The read-back and confirm screen always shows: "Rem only records what you said. Check every card." The confirm button stays disabled while any card is yellow or red (exists). The patient's language and last 4 digits of every recipient are shown (exists).
- Hidden data is shown as "Not shared by patient", with the reason, never as an empty list.
- Banners: Sandbox · Unverified · Support viewing (masked) until hh:mm · Break-glass access occurred (owner) · WhatsApp delays · Payment overdue (V1).
- Delivery-failure and wrong-number badges on the patient row.
- Console: P0 SLA board pinned on the home page. A template-rejected language shows red on every template screen.

### 8.6 Other compliance features
- Breach workflow in the console (5.11). **MVP**
- Minors and guardians (3.8). **V1**
- Clinical safety guards stay as they are: risky-pair list, yellow/red gating, dose plausibility, server rejects non-green. **MVP (exists)**
- Every plan is immutable once confirmed. A change creates a new version linked to the old one, with doctor id, time, read-back text and device. **MVP**
- Test suite: "the bot never generates medical text". Every outbound string comes from the reviewed string table (assert in tests). **MVP**

---

## 9. Business model (short)
- **Who pays:** the clinic. Patients and partners never pay. No ads, no pharma sponsorship, no data sales.
- **Pricing shape:** a monthly doctor seat that includes N active patients, plus an overage fee per extra active patient, with an annual discount. *Active patient* = at least one reminder delivered in the month. Suggested starting point (Q4): **₹1,499 per doctor per month, including 100 active patients, then ₹10 per extra active patient**. Front desk seats are free (V1).
- **Trial:** pilot clinics free for 90 days. Later self-sign-ups get 30 days or 25 active patients, whichever comes first.
- **Cost drivers** (per active patient per month; check current rates): WhatsApp utility templates outside the window (about ₹0.12 each; roughly 30–60 a month, so ₹4–7), TTS for the plan voice note (<₹1), server STT for dictation (₹1–2 per visit), LLM parse (₹1–3 per visit), hosting (small). **Target gross margin >60%.**
- **Cost levers built into the product:** grouping, repeat cap, QR check-in and "View plan" (window opens), no reply to chit-chat, partner checks only after opt-in, dropping repeats first under pressure.
- **Billing features this needs:** metering of active patients and messages by category per clinic (5.4), GST invoices, UPI autopay or card, dunning, grace rules (5.2).

---

## 10. Release plan

### 10.1 Doctor mobile app

| MVP | V1 | Later |
|---|---|---|
| PWA install, OTP login, app lock | Native Android app (if PWA push or mic is weak) | iOS app |
| Voice prescription (existing engine) + server-side parse | Native-script dictation (hi/te/ta/kn) | Offline dictation drafts |
| Checked-in list, pick patient, attestation, consent live status | Favourites | Printed prescription |
| Repeat last prescription; stop medicine; change time | Free-text reply (script-matched) | |
| Patient list and detail (tiers enforced) | Share-code entry; Ask to share | |
| Needs-action inbox: acknowledge, resolve, quick replies, call | Clinic switcher (multi-clinic doctor) | |
| Push alerts incl. after-hours P0 | Front desk mode | |
| Profile, dictionary (server), default times, sandbox | Daily digest | |

### 10.2 Doctor website

| MVP | V1 | Later |
|---|---|---|
| Everything in the app's MVP column | Team: invite doctors and front desk, roles, transfer ownership | Clinic-level adherence analytics |
| Dashboard (full) | Billing, invoices, payments | ABDM / EMR integration |
| Verification upload, clinic settings, QR poster | Data export; clinic audit log | Clinic notices to patients |
| Usage view (read-only) | Quiet hours and repeat policy settings | Hindi doctor UI |
| Patient-message preview (phone simulator) | Favourites and dictionary bulk management | |

### 10.3 Patient and partner WhatsApp bot

| MVP | V1 | Later |
|---|---|---|
| QR check-in; consent (I agree / No / Not me); per-clinic consent | Voice-note understanding (STT, 5 languages) | IVR calls for patients without WhatsApp |
| Plan + voice note; plan_ready → View plan | "My day" meal times (slot doses only) | Photo uploads (lab reports) |
| Grouped reminders, cap 4, quiet hours, late report, reactions | Pause 1 / 3 / 7 days | More languages (mr, bn, ml, gu) |
| Taken / later / not all / not taken; streak check-in | Share code; patient-added partner | SMS fallback |
| Safety (emergency, self-harm, overdose) for every sender + partner alert | Course-ending notice; follow-up overdue nudge | |
| Menu: today, my plan, message doctor, records, sharing, helper (remove), language, stop, help, my doctor | Abuse handling; minors/guardian flow | |
| Partner opt-in, checks, stop, removal | Self-service number change | |
| Unknown-number notice; voice note, image, forward, sticker handling | Voice reminders for non-readers | |
| Delete my data (48 h), records PDF, who-can-see; START regenerates doses | | |

### 10.4 Super admin console

| MVP | V1 | Later |
|---|---|---|
| Console login + TOTP, audit of every view | Sub-roles enforced (Billing, Content, DPO split) | Per-clinic WhatsApp numbers |
| Doctor verification queue (manual) | Billing and invoices, dunning | ABDM HPR auto-verification |
| Clinic list: approve, suspend, offboard (manual steps) | Strings editor with review workflow; template submit | Hospital-chain hierarchy |
| Usage and WhatsApp cost per clinic | Medicine master editor + dictionary proposals | Licensed drug DB sync automation |
| Template × language status matrix (from Meta webhooks) | Two-person break-glass; masked support sessions | |
| System health + alerts; P0 SLA board | Announcements; analytics (cohort ≥10) | |
| Audit log; DPDP request queue; breach workflow | Standby WhatsApp number | |
| Break-glass (single approver + owner notice); per-clinic feature flags | | |

### 10.5 Pilot success metrics (2 doctors, ~100 patients, 8 weeks)

| Area | Metric | Target |
|---|---|---|
| **Safety gate** | Wrong medicine, dose or time delivered to a patient (doctor-reported + weekly audit sample of plan vs transcript) | **0**, otherwise stop the pilot |
| Safety | Emergency messages answered with 108 within 60 s | 100% |
| Safety | P0 acknowledged within 15 min in clinic hours (median) | ≤15 min |
| Doctor speed | Mic start → confirm, plans with ≤5 items (median) | ≤90 s |
| Doctor accuracy | Plans needing a post-send change within 24 h | ≤3% |
| Consent | Consent within 24 h (QR / non-QR) | ≥90% / ≥70% |
| Delivery | Plans delivered after consent | ≥98% |
| Engagement | Slots with any patient or partner response | ≥60% |
| Adherence | Confirmed-taken slots, weeks 1–2 vs weeks 7–8 | Stable or rising |
| Opt-out | STOP rate | <5% |
| Ops | Scheduler lag p95 / delivery failure | <2 min / <2% |
| Cost | WhatsApp cost per active patient per month | ≤₹8 |
| Adoption | Share of each pilot doctor's chronic-disease patients put on Rem, by week 4 | ≥50% |
| Satisfaction | Doctor would pay at the suggested price (exit interview) | 2 of 2 |

---

## 11. Open questions for the owner (with recommended defaults)

| # | Question | Recommended default |
|---|---|---|
| Q1 | The spec says repeat every 15 minutes until 2 h (up to 8 messages per slot). May we cap it? | **Cap at 4** (T, +15, +30, +60), missed at +120, no repeats 22:00–07:00. Protects the WhatsApp quality rating and halves the main cost. |
| Q2 | Sharing grants per clinic or per doctor? | **Per clinic**, with two scopes (own / full). Patient can revoke a whole clinic. |
| Q3 | Should an opted-in partner get a "please check on him" alert when the patient sends an emergency message? | **Yes**, with no symptom text, disclosed in the patient's consent (DPDP s.7(d)). |
| Q4 | Pricing, pilot terms, and open self-sign-up vs invite-only? | Pilot **invite-only, free for 90 days**. Then ₹1,499 per doctor per month incl. 100 active patients, ₹10 per extra. |
| Q5 | Should doctors get after-hours emergency alerts on their phone by default? | **ON for the owner, can be switched off.** The patient is always told to call 108 and that the clinic is closed. |
| Q6 | Retention numbers (3 years records, 1 year messages and transcripts, 48 h erasure cooling-off) — who signs them off? | Adopt as written. A DPDP lawyer reviews them before the pilot, together with the consent wording. |
| Q7 | QR check-in in MVP (needs posters and a front-desk habit)? | **Yes.** It fixes wrong numbers, gets the patient's own opt-in, and makes the first messages free. Dictated numbers stay as the fallback. |
| Q8 | One Rem-branded WhatsApp number for all clinics, or each clinic's own number? | **One Rem number** in MVP and V1. Per-clinic numbers Later as a paid add-on (each needs its own Meta verification and templates). |
