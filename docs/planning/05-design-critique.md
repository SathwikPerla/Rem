# 05 — Design critique of 02-design.md (Design Critic)

Read: 00-brief.md, 02-design.md (all 1,294 lines), 01-features.md (all 808 lines). Checked against the code: `src/engine.ts`, `src/lib/fuzzy.ts`, `src/data/medicines.ts`, `src/lib/i18n.ts`, `server/strings.ts`, `server/whatsapp.ts`, `server/server.test.ts`, `src/lib/speech.ts`, `src/components/ItemCard.tsx`, `src/components/DoctorPanel.tsx`.
Character counts below were measured with Node (`[...s].length` = code points, `s.length` = UTF-16 units). Where an Indic translation does not exist yet, the count is for a plausible translation and is marked **est.**

---

## 1. Verdict

1. The safety thinking is strong and grounded in the code: every status uses an icon and a word, look-alike names use Tall Man lettering, the send gate is its own sheet, urgent pushes carry no names, and the admin console shows no PHI. It reuses the prototype honestly.
2. It cannot ship as written. The voice-confirm list accepts "haan bhejo", which is what doctors say to call in the next patient. The WhatsApp templates break Meta rules, and the emoji prefixes push existing Telugu/Tamil buttons past 20 characters. No opt-in is recorded before the first message. Two patient messages can cause harm: the ambiguous "has stopped your medicine reminders", and a 2 AM emergency reply that suggests help is on the way.
3. It also disagrees with 01-features on about 15 decisions (QR check-in, per-clinic sharing, consent buttons, missed-dose messages, escalation), and it over-builds the admin console and offline mode for a 2-doctor pilot.

---

## 2. Blockers

### B1. Voice confirm accepts common OPD chatter
- **Problem:** the accepted phrases include ones doctors say to staff all day. "Haan bhejo" ("yes, send [them in]") is the standard way to call in the next patient. Bare "send" is the same in English. One stray utterance while the read-back sheet is open sends the plan before the doctor has finished checking, which breaks rule 2 in spirit. Nothing in the design lets the doctor undo by voice.
- **Where:** §5.3: *"Accepted phrases: "confirm", "send", "okay send", "haan bhejo", "confirm karo" (+ te/ta/kn equivalents)."* §9.6: *"Voice confirm rules (§5.3) and the 10 s undo protect against chatter triggering a send."* M18: undo is a toast tap only.
- **Evidence:** today's engine does **not** accept "send" or "haan bhejo". `engine.ts:195` accepts only `confirm|confirmed|theek hai|thik hai|okay send|ok send|yes confirm|confirm and send`. So the design widens the attack surface while saying it narrows it. Other engine paths that can send or discard still take bare chatter: `confirm_partner` (`engine.ts:509`, accepts "yes", "theek hai") messages a partner, and `confirm_discard` uses `YES_RE` (`engine.ts:32`, includes "ok", "haan", "theek hai") to throw away a prescription.
- **Fix:**
  1. Accept exactly two phrases: **"confirm"** and **"confirm and send"**, plus one native-reviewed phrase per language that is never used for staff instructions. Do not accept anything containing *bhejo/send/okay/theek hai/haan*. Close Q5 as "No" for all of these.
  2. Apply the same list to `confirm_partner`. `confirm_discard` must need "yes, discard" or a tap.
  3. After a voice confirm, Rem says *"Sending to Ramesh, number ending 3 2 1 0, in 10 seconds. Say cancel to stop."* "Cancel", "undo", "ruko" and "stop" undo by voice during the countdown.
  4. The 10 s hold lives **on the server** (state `held_for_undo`), so a killed app or a lost connection cannot lose the undo or double-send.

### B2. No recorded WhatsApp opt-in before the first business-initiated message
- **Problem:** WhatsApp Business policy requires the person's opt-in **before** a business starts a conversation. In the design the first contact is a template (WA-01) sent to a number the doctor dictated. The design has nothing that records an opt-in: it dropped 01-features' attestation and moved QR to V1.
- **Where:** assumptions table: *""Scan to connect" QR … | V1"*. M15 has no opt-in control. WA-01: *"Consent request** (T, first contact)"*.
- **Evidence:** 01-features B3 ("one required tap … 'Patient agreed to get WhatsApp messages from Rem'", MVP) and D5/E1 (QR check-in, MVP) exist for exactly this reason. The brief lists WhatsApp rules as non-negotiable.
- **Fix:** make **QR check-in MVP**: a desk poster, plus the M16 on-screen QR the design already drew, moved from V1 to MVP. Both use the same backend code. For non-QR patients, add a required checkbox to M15's recipient block: *"☐ Patient agreed to get WhatsApp messages from Rem"*. Confirm stays disabled until it is ticked, once per profile, and the tick is stored as the opt-in record (who, when). The patient's "I agree" tap is still the DPDP consent.

### B3. The emergency reply suggests the clinic will respond, even at 2 AM
- **Problem:** at night, *"I have also told Dr. Sharma's clinic"* tells an elderly patient that someone is on it, which can delay a 108 call. The design never collects OPD hours, so it cannot say the clinic is closed.
- **Where:** WA-13: *"⚠️ If this is an emergency, call 108 now. / 📞 108 · free ambulance / I have also told Dr. Sharma's clinic."* M4/W14 profile fields: *"Name as patients see it … clinic, city, clinic phone, patient languages"*. There is no hours field. WA-12 and WA-12b have the same gap.
- **Evidence:** 01-features A4 (OPD hours, MVP), §3.8 "Messages at 3 AM" and flow (c) step 2 require an honest clinic-hours line.
- **Fix:** add "OPD hours per weekday" to M4 and W14 (required). Give WA-13, WA-12 and WA-12b an out-of-hours variant: *"⚠️ If this is an emergency, call 108 now. Sharma Clinic is closed now. It opens at 9:00 AM and will see your message then."* The 108 line always comes first.

### B4. "Stopped your medicine reminders" can be read as "stop your medicine"
- **Problem:** the design has a single doctor action, "Stop all reminders", and a single patient message. An elderly patient (or a translation that compounds "medicine reminders") can read it as "the doctor stopped my medicine" and stop taking antihypertensives. A doctor often stops reminders for non-clinical reasons: too many messages, admission, a pharmacy pack.
- **Where:** M20 ⋮ *"Stop all reminders"*. WA-25: *"*Dr. Sharma* has stopped your medicine reminders. For any question, please call the clinic"*. WA-20 STOP reply: *"You will not get any more messages from Rem."*
- **Evidence:** 01-features B7 (MVP) separates "Doctor stopped this medicine" from "Stop reminders only", each with its own fixed message, and allows stopping a single medicine.
- **Fix:** M20/W9 get a "Stop…" sheet with two choices, per medicine or for all: **"Doctor stopped this medicine"** → *"Dr. Sharma has stopped Amlodipine 5 mg."*, and **"Stop reminders only"** → *"Reminders for Amlodipine have stopped. Your medicines are not changed. Ask Dr. Sharma before changing any medicine."* Add the same "Your medicines are not changed" line to WA-20 (STOP and menu stop) and to the partner-stop message. Each is its own template (see B5).

### B5. The template design breaks Meta rules and the 20-character button limit
- **Problem:** several of the designed T messages would be rejected, or are impossible as one template:
  1. **Emoji prefixes break existing translations.** The rule is *"title ≤ 20 characters including emoji"*, and the scripts prefix every button with an emoji. Measured: `⏰ తర్వాత గుర్తు చేయండి` = **22**, `⏰ பிறகு நினைவூட்டவும்` = **21**, `⏰ बाद में याद दिलाएँ` = 20 (at the limit). The *"existing test"* the design relies on (`server.test.ts:414-418`) checks the raw strings **without** emoji, so it passes. `server/whatsapp.ts` `clip()` then silently cuts to 19 code points + "…", which can break an Indic conjunct and leave a garbled label on the patient's most-used button.
  2. **Variables at the start of the body** (Meta rejects these): WA-10b *"Ramesh, *Dr. Sharma* wants…"*, WA-18b *"*Dr. Rao* (City Hospital) has sent…"*, WA-24 *"*Dr. Sharma* has changed…"*, WA-25 *"*Dr. Sharma* has stopped…"*.
  3. **Variables at the end of the body:** WA-11 ends with the medicine list (`💊 Metformin 500 mg · 💊 Amlodipine 5 mg`), and WA-23 and WA-25 end with the clinic phone.
  4. **One generic `rem_notice` template for four different texts** (WA-09, WA-22, WA-25, WA-29). This is the `Rem · {{1}} · Rem` wrapper the design itself criticises (*"Meta often rejects or downgrades such templates"*).
  5. **Conditional content inside one template:** WA-01 *"• Lakshmi will be asked to confirm your doses ← only if a partner was added"*, and WA-05 *"[🔊 Listen] ← Listen only if Reads: No"*. Template text and button sets are fixed, so each needs a separate template. The A8 matrix lists neither.
  6. **Whole plan as a template fallback:** WA-02 *"T `rem_plan` fallback … the same content with items joined on one line"*. 01-features D8 forbids this, and it hits the 1024 limit and the variable-ratio rule.
  7. **Slot emoji fixed in template text** (🌙 in WA-06 and WA-11) is wrong for morning slots. It must be part of a variable or removed.
- **Fix:**
  - **No emoji in any button title.** Put the emoji in the body line above the buttons. Several BSPs report that Meta rejects emoji in *template* quick-reply text, so verify before submission. Change the length test to check UTF-16 units of the final title (prefix included) in all 5 languages, and to **fail the build** instead of clipping.
  - Every template body starts and ends with fixed text, e.g. *"Hello, {{1}}: {{2}} wants Lakshmi…"* or *"…Clinic phone: {{3}}. Thank you."*
  - One template per purpose: `rem_reminders_stopped`, `rem_med_stopped`, `rem_time_changed`, `rem_course_complete`, `rem_streak_checkin`. Delete `rem_notice`.
  - Replace `rem_plan` with `plan_ready` + **"View plan"** button (01-features D8). Do the same for WA-24: add a "View new plan" button.
  - Remove the partner line from the consent template. Ask about the partner after "I agree", using WA-10b as a session message (free, window open) for every patient.
  - Add `rem_dose_reminder_voice` (with Listen) to the A8 matrix, and list every template × language before submission (see §8a).

---

## 3. Major issues

### M1. Consent has no "Not me", and a wrong number learns a third person's name
- **Where:** WA-01 buttons *"[✅ I agree] [❌ No] [🔊 Listen]"* and the partner bullet. §6.2 step 2: *"[Same person] [Different: check number]"*.
- **Evidence:** 01-features E2/§3.7 make **Not me** the wrong-number exit (P3 flag, number locked for that clinic and name). Without it a stranger can only tap "No", which records "declined" against the real patient. The doctor then believes the patient refused, and the patient leaves believing reminders will come. The partner bullet sends Lakshmi's name to the stranger. The existing-number sheet has no "another person on this phone" option, although shared family phones are common (01-features D4/C3).
- **Fix:** template buttons **[I agree] [Listen] [No / Not me]**. "No / Not me" opens a free session follow-up: *"Is this message for you, Ramesh?" [It's me, no thanks] [Wrong number]*. The existing-number sheet gets three choices: **Same person · Another person on this phone · Wrong number: edit**, compared within this clinic only (01-features C1).

### M2. Missed-dose messages and flags per dose contradict the design's own cap
- **Where:** WA-09 *"Missed (sent once…)"*, which is a 5th message per slot against Q3's *"4 messages max"*. Inbox row *"✗ MISSED · Arjun · 8:30 AM dose"*. W11 *"bulk "mark handled" for missed only"*.
- **Evidence:** 01-features D7: *"A single missed dose is never a flag. Streak rules create one flag."* C6 says today's one-flag-per-miss buries emergencies.
- **Fix:** delete WA-09. A late "Taken" on any earlier message counts for 12 h ("Noted as taken at 10:52 PM"). The Inbox segment becomes **"Missed streaks"** (P2), with the 01-features flow (h) check-in message. Remove bulk handling unless streak flags pile up.

### M3. Sharing is modelled per doctor; the feature plan decided per clinic with two scopes
- **Where:** assumption *"Per-doctor history permission ("Dr Rao wants to see your history…")"*. WA-18 rows *"🚫 Stop: Dr. Sharma"*. WA-18b. M20/W9 locked banners.
- **Evidence:** 01-features D2 and §1.3: grants go to the clinic; *own* scope comes with consent and *full* scope is a separate yes. Directed and safety messages are always visible.
- **Fix:** WA-18 lists clinics, each with Own / Full / Not sharing. WA-18b becomes the in-window question right after consent (*"Do you also want doctors at Rao Clinic to see your medicines from other clinics?"*), so it needs no template. M20/W9 get two locked variants: "Not sharing with Sharma Clinic (adherence and messages hidden; directed messages still arrive)" and "Other clinics' plans hidden".

### M4. One hurried tap keeps an implausible dose
- **Where:** §5.2: *"never "5 mg is unusual"; Rem does not judge doses"*, and *"Yes, 5 mg (keeps the value…)"*.
- **Evidence:** the engine already has a plausibility guard (`engine.ts:111`: *"…is higher than usual. Please say the dose again to confirm."*), and 01-features §8.6 keeps it. It is the main defence against fifteen/fifty and 0.5/5 mishearings. The design keeps a one-tap "Yes" for every yellow.
- **Fix:** keep the guard but make the wording neutral: *"Please say or type the Amlodipine dose again."* For plausibility-triggered yellows, **remove "Yes, keep"**: the doctor must re-say the dose or type the digits on the numeric keypad. Keep "Yes, keep" only for low-confidence yellows.

### M5. The look-alike chooser is still easy to mis-tap and has engine holes
- **Where:** wireframe 5.2 (two buttons side by side, 8 dp apart, in the thumb zone). §5.2 rule 4: *""First one", "second", "haan" or "yes" are refused"*. Rule 3 says alphabetical order.
- **Evidence:** these are **changes to the engine**, but the design does not flag them as such. Today `engine.ts:530` accepts ordinals and `similarity > 0.8`, so the same mishearing can pick the answer. `engine.ts:540` accepts `YES_RE` ("ok", "haan") for a single-candidate *"Did you mean X?"*. `fuzzy.ts:88-91` orders best match first. `fuzzy.ts:93` silently accepts fuzzy matches scoring ≥0.88, and the card shows `heard "…"` only in `text-slate-400` (`ItemCard.tsx:70`).
- **Fix:** stack the options **vertically, full width, 16 dp apart**. Voice answers must be an exact full name, with no fuzzy match and no ordinals. Single-candidate matches use the same chooser plus "Something else". Show `heard "metaprolol"` in slate-600 on any card that was not an exact match, and repeat it in the read-back. List each item as an explicit engine change.

### M6. Patients get the generic name; their strip shows the brand
- **Where:** §7.1: *"Medicine names in Latin script, as printed on the strip"*.
- **Evidence:** this is false today. `i18n.ts:286` builds patient text from `it.name` (the generic). The brand the doctor said is shown only on the doctor's card (`ItemCard.tsx:69` `brand: {item.brand}`). A patient told "Metformin" whose strip reads "GLYCOMET-GP 1" cannot match them, and some brands are combinations.
- **Fix:** the patient-facing name is **what the doctor said**, followed by the generic in brackets: "Glycomet (Metformin) 500 mg". Combination brands show the brand only. The read-back speaks exactly the patient-facing name.

### M7. A patient who cannot read still cannot tell which pill to take
- **Where:** §7.1 "Serving patients who cannot read" and the emoji cue table: *"🍽️➡️💊 after food"* / *"💊➡️🍽️ before food"*, and six time cues 🌅 ☀️ 🌤️ 🌆 🌙 🛏️.
- **Evidence:** the cues encode **time**, not **which strip**. Before and after food differ only by **order** of the same two emoji, which is a look-alike on the patient side. 🌅, ☀️ and 🌤️ look nearly the same on a 6" screen and render differently by vendor.
- **Fix (MVP, low-tech):**
  - The clinic hands a printed **Rem sticker sheet** with 4 slot symbols (☀️ morning, 🌤️ afternoon, 🌙 night, 🛏️ bedtime) that family or the pharmacist sticks on each strip. The reminder shows the same symbol.
  - Cut the cue set to those 4.
  - "Before food" always carries the word plus the voice line, never emoji order alone.
  - When the doctor sets "Reads: No", the patient strip prompts *"Add a family helper?"*.
  - M16 "Show to patient" plays a 20-second in-room explainer clip in the patient's language: "Messages from Rem will come. Press the first button after you take your medicine. Press the speaker button to listen."

### M8. Emergency flags: no acknowledge step, no interstitial, and timings differ from the feature plan
- **Where:** §6.5: *"Not opened in 10 min → push repeats (max 3, every 5 min). Not opened in 30 min → … Rem Ops calls the clinic"*. M25 is the only closing action. M31 *"Urgent (locked on)"*.
- **Evidence:** 01-features D2/§8.3 split **Acknowledge** (stops escalation) from **Resolve** (with an outcome), require a full-screen interstitial until acknowledged (§8.5), and use 15 min re-alert, 60 min Ops call and an after-hours ON/OFF toggle (Q5). Under the design, opening a push by accident counts as handling, while a doctor already on the phone with the patient keeps being escalated.
- **Fix:** add a 56 dp **"I'm on it"** button to the banner, the interstitial and M24. It stops escalation and records who and when. "Mark handled" stays the resolution step. Adopt the 01-features timings. Urgent push is on during OPD hours; after hours it is a toggle, default ON for the owner, with the warning "Patients are told the clinic is closed and to call 108".

### M9. Doctor free-text notes go out in English (rule 5)
- **Where:** WA-02 note: *"Doctor's free-text notes ("sugar report") appear as spoken (existing behaviour)"*.
- **Evidence:** with en-IN dictation, a Telugu-only patient gets `తీసుకురండి: sugar report`. Strictly, that breaks rule 5, and Rem may not machine-translate.
- **Fix:** "Bring" items become a fixed, pre-translated pick-list (sugar report, BP record, blood test report, X-ray, old prescription, all medicines). Anything else shows a read-back line *"This note will be sent in English, as you said it"*, and the doctor must tap to keep it. Fix before the pilot.

### M10. Offline PHI cache and FLAG_SECURE assume a native app, but MVP is a PWA
- **Where:** §9.5: *"Encrypted on-device cache of the last 7 days"*. §9.7: *"Android `FLAG_SECURE` on PHI screens"*. Q4: *"MVP may ship as a PWA"*.
- **Evidence:** a PWA has no hardware keystore, so a lost phone holds 7 days of PHI behind a key in the same storage. A PWA cannot set FLAG_SECURE or lock-screen notification visibility. 01-features recommends a PWA for MVP and puts "offline dictation drafts" in Later.
- **Fix (MVP PWA):** no PHI stored at rest. Cache the app shell only, and show "Needs internet" for patient data. On `visibilitychange`, cover the screen so the recents thumbnail is blank. Keep app lock. A V1 native app adds the keystore cache and FLAG_SECURE.

### M11. Confirm can be tapped before the doctor has seen every item
- **Where:** M15 wireframe: a scrolling item list above a sticky *"[ Change ] [ ✓ Confirm & send ]"*. §6.4 *"Doctor checks visually"*.
- **Evidence:** with 5 or more items, items 5 and 6 sit below the fold on a 360×640 device. The doctor in a hurry taps the sticky button, and Change and Confirm sit next to each other.
- **Fix:** enable Confirm only after every item has been on screen or spoken (scroll-to-end or spoken read-back finished). Make Change a text button **above** the list footer, not beside Confirm. Add the 01-features §8.5 line *"Rem only records what you said. Check every card."*

### M12. Support lookup ties a phone to a clinic with no reason given
- **Where:** A23: *"Exact full phone → pseudonymous ID, clinic, consent, opt-out, last delivery status"*. Rule §10.2.
- **Evidence:** "this phone is a patient of *X Psychiatry*" is sensitive personal data. As designed, any Ops person can run lookups casually, unlike break-glass.
- **Fix:** each lookup requires a ticket ID and a reason category, is written to the audit log, and is rate-limited (about 20 per staff member per day, alert above that). Show the clinic ID, with the clinic name one click away and logged.

### M13. A language with no approved templates is discovered only at Confirm
- **Where:** §5.3: *"If the patient's language has an unapproved template … a rose line replaces Confirm"*.
- **Evidence:** the doctor has already dictated everything. 01-features 6g.4 disables that language for new patients when it is chosen.
- **Fix:** show the warning wherever the language is set (patient strip, picker, Partner sheet, voice "reminders in Telugu"): *"Telugu isn't available yet. Pick another language Ramesh reads."* Keep the Confirm check as a backstop.

### M14. Send failures with an unknown outcome can double-send
- **Where:** §6.4.5: *"Network failure at Confirm → "Not sent. Your draft is saved." … the doctor must open it and confirm again"*.
- **Evidence:** a timeout after the server accepted the plan looks the same as a failure. Re-confirming sends a second plan, or a second consent request.
- **Fix:** every draft carries an idempotency key. On a timeout, show **"Checking whether it was sent…"** and reconcile by draft ID before offering "Confirm again".

### M15. The design leaves out a dozen MVP features from 01-features
QR check-in and the Checked-in list, opt-in attestation, consent live status in the room, repeat last prescription (B5), stop one medicine and change time (B7/B8), follow-ups due (D4), shared-phone profiles (C3), "Bot got this wrong" (D6), usage view (F7), QR poster (A9), sandbox test numbers (A3), OPD hours (A4), and the "Message my doctor" menu row. Details are in §6. Without these, the design does not cover the MVP feature set.

---

## 4. Minor issues

- Inbox urgent and non-urgent counts differ only by colour (*"red count only for urgent items (other counts are grey)"*). Use a siren icon and "!" for urgent (see §8c).
- "Changed" card state is a blue flash, or under reduced motion a static outline. Add a "Changed" text tag for 3 s.
- §5.2 alphabetical order and refused ordinals are engine changes (`fuzzy.ts:89`, `engine.ts:530`) but are not labelled as such. Label them, as was done for Q5.
- WA-14 row *"👁 Who sees my history"* is 22 UTF-16 units in English, and plausible translations run 23–32 (Tamil est. 32, Kannada est. 28, Telugu est. 25). Rename the row "Sharing".
- WA-18 rows *"🚫 Stop: Dr. {name}"* exceed 24 for long names ("🚫 Stop: Dr. Venkataramanan" = 27). Put the name in the row description and use clinic rows (M3).
- *"💊 Today's medicines"* as a **reply button** is exactly 20 UTF-16 units in English. Drop the emoji.
- Voice notes must be sent as OGG/Opus so WhatsApp shows them as playable voice messages, not file attachments.
- Button messages have no typed fallback ("or reply 1"). Old WhatsApp versions, WhatsApp Web and KaiOS clients may not render interactive buttons, so verify KaiOS.
- WA-28 replies "🙏" to thanks. 01-features §3.1.7 says no reply. Follow features.
- WA-14 is sent on "Hi" even when a dose is pending. 01-features E3 resends the pending reminder first. Follow features.
- WA-10 uses the full name "Ramesh Kumar". The partner sees the first name only (01-features §4.3).
- WA-21 says "completed within 7 days" with no cancel. 01-features uses 48 h with CANCEL (see §5).
- Medicine transliteration in brackets (MVP, §7.1) adds a new place to get a medicine name wrong in the patient's script. Move it to V1 after pharmacist and native review.
- M3 *"autofill one-time-code"* does not work for a WhatsApp OTP in a PWA (WebOTP is SMS-only). Rely on the Copy-code button and paste.
- Web idle lock defaults to 15 min. Reception PCs are shared, so default to 5 min (owner can set 5–30).
- The spoken read-back announces name, number ending and medicines in a crowded OPD. Add a "quiet read-back" (visual, plus items spoken without the name and digits).
- Push copy is specified only for urgent alerts. Write PHI-free copy for every category ("2 new patient messages", "Verification approved").
- Mic paused while Rem speaks (`speech.ts:220`) is what stops Rem hearing its own "Say confirm". Keep it as an explicit rule.
- Default dose times: the design has 6 slots (7:30 / 8:00 / 1:30 / 6:00 / 8:30 / 10:00) and 01-features has 8 (adds 13:00 and 20:00, before meals). Use the feature list.
- W15 makes "quiet-hours window" an MVP clinic setting. 01-features F4 makes it V1, within platform bounds.
- The WhatsApp Business profile (display name "Rem", about text, which clinics use it) is not designed. Elderly patients will ask "who is Rem?".
- A sensitive specialty in a clinic name ("Mind Care Psychiatry", "ART Centre") reaches wrong numbers through WA-01. Add a patient-facing clinic name field with guidance, checked by Ops at verification.
- Keyboard `M` toggles the mic on web "when not typing". Accidental room recording is possible, so show a persistent "Listening" bar.
- No voice command for "Reads: No" (e.g. "cannot read", "padh nahi sakte").

---

## 5. Conflicts between 01-features.md and 02-design.md

| # | Topic | 01-features | 02-design | Winner and why |
|---|---|---|---|---|
| 1 | QR check-in | MVP (D5, Q7), "Checked in today" list | V1 ("Scan to connect"), queue V1 | **Features.** It fixes the riskiest input (dictated numbers), records opt-in (B2), and opens the window for free. Keep the design's in-room QR on M16 as a second entry, also MVP. |
| 2 | Opt-in attestation | B3 MVP | Absent | **Features.** Required by WhatsApp policy. |
| 3 | Consent buttons | I agree / No / Not me | I agree / No / Listen | **Neither as is.** Use [I agree] [Listen] [No / Not me] with a free follow-up (M1). Non-readers need Listen and wrong numbers need Not me, and 4 buttons are not allowed. |
| 4 | Sharing model | Per clinic, own/full scopes | Per doctor | **Features.** Covering doctors, consent names the clinic, one revoke. |
| 5 | Partial dose ("Not all") | MVP | V1 | **Design.** Avoids a 4th button when Listen is present, a third template variant, and an unusable checklist for non-readers. Copy: "Tap Taken after you take all of them." |
| 6 | Listen button on reminders (Reads: No) | V1 | MVP | **Design.** Non-readers are a core pilot persona, and outside the window Listen is their only way to hear what is due. Costs one template set (`rem_dose_reminder_voice`). |
| 7 | Missed message to patient per slot (WA-09) | None | Yes | **Features.** Keeps the 4-message cap and avoids spam and blocks. |
| 8 | Single missed dose as Inbox item | Never (D7) | Inbox "Missed" rows + bulk handle | **Features.** Avoids burying emergencies. |
| 9 | Quiet hours | 22:00–07:00 | 21:30–07:00 | **Features.** The 20:30 night dose's +60 repeat lands at 21:30, so a 21:30 start would cut it. |
| 10 | Partner emergency alert | MVP, disclosed at consent | V1, "needs legal sign-off" | **Features,** behind the same pre-pilot legal review as consent (01-features Q6). Disclose it in the consent text, and send no symptom text. |
| 11 | Plan outside window | `plan_ready` + View plan (D8) | `rem_plan` template fallback | **Features.** A whole plan in variables gets rejected. |
| 12 | 10 s undo after Confirm | Absent | MVP | **Design,** with the hold on the server and voice undo (B1). |
| 13 | Doctor role in MVP | One doctor per clinic | Owner + Doctor MVP | **Features.** Smaller MVP. |
| 14 | P0 acknowledge and escalation timings | Ack/resolve, 15/60 min, interstitial | Open = handled, 10/30 min, banner | **Features** (M8). |
| 15 | After-hours urgent push | Toggle, default ON for owner | Locked on, bypasses quiet hours | **Features.** Avoids alarm fatigue for solo doctors. The honest patient line (B3) is the real net. |
| 16 | Content editors (strings, dictionary, safety words) | MVP via code review, V1 editors | MVP editors, two-person publish | **Features.** A pilot team of 1–2 cannot staff two-person publishing. |
| 17 | Break-glass approval | MVP single approver + owner notice; V1 two-person | Clinic scope needs second approver in MVP | **Features.** Same staffing reason. Keep the design's banner and watermark. |
| 18 | Support access in MVP | "Screen-share with the doctor" | No access to patients | **Design.** Screen-share shows full PHI to Rem staff. Add a doctor-side **"Mask patient data"** toggle (initials, last 2 digits) for screen-share and demos. |
| 19 | Unverified doctor testing | Sandbox: own number + 3 OTP-verified test numbers | Practice: own number only | **Features.** Lets a doctor test Telugu with a family member's phone. |
| 20 | Erasure | 48 h with CANCEL | "within 7 days", no cancel | **Features.** Gives a cooling-off period and a clear date. |
| 21 | "Hi" with pending dose | Resend reminder | Menu | **Features.** |
| 22 | Reply to thanks/🙏 | No reply | "🙏" | **Features.** |
| 23 | Remind-later acknowledgement | "in 15 minutes" | Exact time "8:45 PM" | **Design.** Clearer for elderly patients. |
| 24 | Unknown-number notice language | English + Hindi | Script of their message, else English | **Design.** A Tamil speaker gets nothing from Hindi. |
| 25 | Main menu rows | 10, incl. Message my doctor, Help & privacy (grievance officer), My doctor & clinic | 9, incl. Hear my plan, Delete my data at top level | **Features.** "Message my doctor" is the safe channel for questions, and DPDP needs a grievance contact. Fold "Hear my plan" into "My plan" and "Delete" into Help & privacy. |
| 26 | Course completion | One message at plan end | Per-medicine message | **Features** for MVP (fewer messages). The per-item end shows in "Today's medicines". |
| 27 | Stop by doctor | Two kinds, per medicine | One "Stop all reminders" | **Features** (B4). |
| 28 | Flag taxonomy | P0–P3 | Urgent / Questions / Missed / Delivery / Done | **Merge.** Features' priorities with the design's plain labels: Urgent = P0, Questions = P1, Missed streaks = P2, Admin = P3. |
| 29 | Dose plausibility | Keep existing guard | "Rem does not judge doses" | **Both.** Keep the guard with neutral wording, and require re-entry (M4). |
| 30 | MVP app technology | PWA | Specs need native (FLAG_SECURE, keystore cache, OTP autofill) | **Features.** The design must give PWA-feasible versions (M10). |
| 31 | Default dose times | 8 defaults incl. 13:00, 20:00 | 6 slots | **Features.** |

---

## 6. Missing screens, states and messages

### Doctor app and web
1. **Checked-in list** on Today and in the patient picker (name from WhatsApp, last 4 digits, language, check-in time, expires at 24 h). The voice "new patient Ramesh" offers a one-tap match (01-features B2).
2. **QR poster and desk-card print** (web) with **rotate code** (A9). Includes the in-room QR on M16.
3. **Opt-in attestation** checkbox in M15/W6 for non-QR patients (B2).
4. **Consent live-status card** after sending: "Waiting for Ramesh to tap I agree. Ask him to check his phone now." States: agreed ✓ / declined / **Not me** (with "Check number").
5. **Consent lifecycle states** on the patient: nudge sent (24 h), no response (72 h, P3), plan expired (7 days, "Not sent").
6. **Shared-phone profiles:** "Another person on this phone" choice, a "Shares phone with Sita" chip, and the 4th-profile refusal message.
7. **Repeat last prescription** (voice "same as last time" and a button on M20/W9), with cards tagged "from 12 Oct".
8. **Stop… sheet** (one medicine or all; medicine stopped vs reminders only) with patient-message preview (B4). **Change reminder time** flow (one-card read-back).
9. **Correct a sent plan** flow (supersede, fresh read-back, WA-24 preview). M21 has the button but no flow.
10. **Follow-ups due** list: today / this week / overdue (D4).
11. **P0 interstitial** and **"I'm on it"** acknowledge. **Snooze** (1 day) for P2/P3. Assignee shown.
12. **"Bot got this wrong"** on flag detail (D6).
13. **Usage view**, read-only (F7, web).
14. **Sandbox test numbers** (up to 3, OTP-verified) and a Sandbox/Unverified banner.
15. **OPD hours** in M4/W14 (B3). **After-hours alert toggle** with its explanation (M8).
16. **Language-unavailable warning** at language choice (M13).
17. Banners: **WhatsApp delays** (01-features 6g), **break-glass occurred** notice for the owner, **masked support/screen-share mode** (conflict 18).
18. Partner states: invite nudge, "Lakshmi hasn't agreed in 72 h" (P3), declined, stopped, removed by patient.
19. Patient states the doctor must see: **opted out (STOP)** ("Plan will be saved but not sent"), **unreachable** (3 days of failures), **erasure requested** (T1 legal record only), **Not-me-locked number**, and **prescribing to a tombstoned number** ("A fresh consent will be asked").
20. **Delivery failure → Fix** flow: change number → fresh consent to the new number. The old number is never messaged (01-features C4).
21. **Send outcome unknown** state (M14).
22. **Phone reveal** logged, with an OTP step-up after 20 reveals a day (01-features §1.5).
23. **Verification rejected → resubmit** detail screen. M9 says only "reason + fix".

### WhatsApp
24. **QR check-in conversation:** language list → consent → "Type your name or tap Skip" → "Thank you. Show this to the doctor." Plus expiry, and the variant for a known profile.
25. **Consent nudge** (24 h, template) and the **wrong-number follow-up** (M1).
26. **`plan_ready` + View plan**, and the **View new plan** button on WA-24.
27. **Full-scope sharing question** after consent (M3).
28. **Routine reminder** with a single **Done** button, no repeats (01-features §3.6).
29. **Snooze limit reached** (max 2 per slot) and the **"This reminder has closed"** stale variant.
30. **Streak check-in** [Got it] [Message doctor] (flow h).
31. **Message my doctor** flow ("Type your message for Dr. Sharma" → "I have sent this to Dr. Sharma. If this is an emergency, call 108.") and the **"Which doctor?"** chooser.
32. **Help & privacy** (what Rem is, how buttons work, privacy link, **grievance officer contact**, delete) and **My doctor & clinic** (phone, OPD hours).
33. **Multi-profile disambiguation:** "Who took it?", "For whom?", "Whose records?". **Partner of several patients:** "Which person?". **Partner who is also a patient:** "Your medicine or Ramesh's?"
34. **Change reminder time request** ("Dr. Sharma set these times." [Ask clinic to change]) and **corrections** ("wrong name" → type the name; "wrong medicine" → "Only Dr. Sharma can change your plan. I have told the doctor.").
35. Replies to **images, stickers, contacts/location, forwarded and edited messages** (01-features §3.8).
36. **Erasure with CANCEL** and "Your data has been deleted".
37. **Partner removed by patient**, **partner nudge**, and "Lakshmi has not agreed yet. Your reminders continue." to the patient.
38. **START lists what restarted** (01-features C10).
39. **Medicine stopped**, **reminders only stopped**, and **time changed** templates (B4).
40. **Doctor-facing WhatsApp templates:** P0 alert ("Urgent patient message in Rem. Open the app."), verification result, new-device login.
41. **Sandbox "TEST" prefix** on every message to test numbers.

---

## 7. Over-design: cut or move to Later/V1 for the pilot

1. **Admin console:** ship the 01-features MVP list only: login + TOTP, Overview (plain tiles, no 15-minute due/sent sparkline), verification queue/detail, clinic list/detail (manual suspend), template matrix (read-only from webhooks), P0 board, audit log, DPDP queue, single-approver break-glass, flags + pause. **Move to V1:** A9 rotate UI, A10/A11 as separate screens (fold into A2), **A12/A13/A14 editors** (code review in MVP), A17 incident UI (a runbook plus a record in A16), A20 five-role staff management, every two-person approval. **Keep, but gate:** A23 (M12).
2. **Offline encrypted PHI cache and on-device STT:** V1 native / Later (M10).
3. **Live noise meter during dictation:** keep it in the mic test only. Running `getUserMedia` alongside Web Speech competes for the mic on Android Chrome. Use recognition confidence and silence timers for "Too noisy" (the prototype already does this with `onSilence`).
4. **Karaoke highlighting:** only per line (one TTS utterance per line). Word-level boundary events are unreliable on Android.
5. **Native-speaker pre-recorded clip library:** MVP uses 3 clips per language (emergency, voice note received, how to use the buttons) or reviewed TTS. The full library is V1.
6. **Medicine transliteration in brackets:** V1.
7. **Separate M- and W-screen specs:** build one responsive PWA. W-screens are breakpoints of M, plus the existing two-pane web layout (cards + phone preview) for New Rx. The 3-pane layout is V1.
8. **Web adherence heatmap with click-through dose timeline:** MVP is the 7-day symbol strip + per-medicine %. Timeline V1.
9. **WA-29 quick replies as templates:** quick replies answer a patient message, so the 24 h window is open. MVP is session-only, which saves 15 template approvals. After 24 h the doctor sees "Call instead".
10. **Doctor role, multi-doctor clinic UI, staff, access log:** V1 (conflict 13).
11. **W15 clinic quiet-hours setting:** V1 (platform default only).
12. **Image-header picture card:** already V1. Keep it there.

---

## 8. Specific checks

### (a) WhatsApp limits and template rejection risk

**Reply buttons** (≤3 per message: every designed message passes; the conditional third buttons need extra templates, see B5.5):

| Message | Buttons as designed | EN (UTF-16) | Worst Indic | Result |
|---|---|---|---|---|
| WA-01 | ✅ I agree · ❌ No · 🔊 Listen | 9 · 4 · 9 | te `✅ అంగీకరిస్తున్నాను` 19, ta 19 | Passes, near the limit |
| WA-02 | 💊 Today's medicines · 🔊 Hear my plan | **20** · 15 | ta est. `🔊 என் திட்டத்தைக் கேளுங்கள்` **28** | Fails in ta (est.); EN at the limit |
| WA-05/06/27 | ✅ Taken · ⏰ Remind later · 🔊 Listen | 7 · 14 · 9 | **te 22, ta 21** (existing strings + emoji), hi 20 | **Fails today** |
| WA-09 | ✅ I took it | 11 | ta est. 19 | Passes (message should be cut, M2) |
| WA-10 | ✅ Yes, I'll help · ❌ No · 🔊 Listen | 16 | te est. **23** | Fails (est.) |
| WA-10b/18b | ✅ Allow · ❌ Don't allow | 7 · 13 | ta est. 20 | At the limit |
| WA-11 | ✅ Yes, taken · ❌ Not yet | 12 · 9 | te est. **21**, ta est. **24** | Fails (est.) |
| WA-20 | 🛑 Yes, stop · Keep reminders | 12 · 14 | te est. **23** | Fails (est.) |
| WA-21 | 🗑 Yes, delete · ❌ No | 14 · 4 | — | Probably passes |
| WA-23 | 👍 OK · 📞 Can't come | 5 · 13 | — | Passes |
| WA-26 | 🌐 Language | 11 | — | Passes |

**Lists:** WA-14 has 9 rows ✓ (features' set has 10 ✓). The list button "Open menu" is 9 ✓. Row *"👁 Who sees my history"* is 22 in EN and over 24 in te/ta/kn (est.). WA-18 dynamic doctor rows go over 24 with long names. WA-19 (5 native names) ✓. Descriptions ≤72 ✓.

**Template rejection risks:**
- Variables at the start: WA-10b, WA-18b, WA-24, WA-25. At the end: WA-11, WA-23, WA-25, WA-29 #2.
- Generic `rem_notice` used 4 times. Whole-plan `rem_plan`.
- Conditional line (WA-01 partner) and conditional button (WA-05 Listen) inside one template.
- Slot emoji fixed in template text.
- Emoji in template button text (verify).
- Line breaks inside variables: WA-05's " · " join is correct. WA-23's address must be forced to one line.
- **Promotional tone:** WA-01 (*"wants to send your medicine plan and reminders here on WhatsApp, using Rem"* + bullet list) reads like a service sign-up and risks being moved to the **Marketing** category (cost, frequency caps in India). Tie it to the visit: *"After your visit today (27 Nov), Dr. Sharma has a medicine plan for you. To get it and your dose reminders here, tap I agree."*
- WA-26 ("please ask the clinic to add you") is fine as a session reply. Never submit it as a template.
- **Template count:** the full set is about 18 purposes × 5 languages = **90 approvals** plus backups. Cut it to about 10 purposes for MVP (consent, consent nudge, plan_ready, reminder, reminder_voice, repeat, partner_invite, partner_check, followup, plan_update/stop) by keeping WA-29 and acknowledgements session-only.

### (b) Safety-critical moments: can one hurried tap or stray word cause harm?

| Moment | Design today | Verdict | Fix |
|---|---|---|---|
| Look-alike medicines | Tall Man, no preselect, full-name voice, "Metoprolol, not Metformin" in read-back | **Mostly good.** Side-by-side buttons can be mis-tapped. Engine still accepts ordinals, fuzzy and "haan" (M5) | Stack vertically, exact names only, single-candidate uses the chooser |
| Implausible dose | One-tap "Yes, 5 mg" | **Unsafe** | Re-type or re-say required (M4) |
| Misheard phone number | Spoken read-back gives **last 4 digits only**; "Show to patient" optional; QR V1; no Not me | **Weak** at the riskiest step | QR check-in MVP, Not me, live consent status, prompt "Show to patient" for every dictated new number (B2, M1) |
| Voice confirm in a noisy room | Accepts "haan bhejo", "send", "okay send" | **Unsafe** | B1 |
| Confirm with unseen items | Sticky Confirm, items below the fold | **Unsafe** | M11 |
| Stopping reminders | One ambiguous message | **Unsafe** for the patient | B4 |
| Emergency flag | No-name push, banner, tel: links, outcome required | **Good on privacy, weak on loop closure.** No acknowledge; patient told the clinic knows at 2 AM | B3, M8 |
| Undo | 10 s toast, tap only | **Partial** | Server hold + voice undo (B1) |

### (c) Status shown by colour alone
- **Fails:** urgent vs other Inbox counts (*"Inbox carries a red count only for urgent items (other counts are grey)"*). The same applies to the web sidebar "Inbox 3" and the top-bar bell (*"red count = urgent only"*). Fix: urgent count gets a siren icon and "!", e.g. "Inbox ! 1 · 3".
- **Weak:** the "Changed" card state is a flash or outline only (add the word). "Delivered" and "Read" use the same double-tick icon and differ by colour + word, so the word must appear in compact rows too.
- **Passes:** cards (icon + word + stripe), adherence (✓ P L ✗ · ─), template matrix (✓ … ✗ ⏸ ⊘ + words), mic states (text labels), environment badge (word).

### (d) Patient health data leaks
- **Lock-screen pushes:** urgent copy is PHI-free ✓. Other categories are unspecified. Because a PWA's Web Push cannot set private lock-screen visibility, **every** push text must be PHI-free by itself (Minor).
- **Recents and screenshots:** FLAG_SECURE is impossible in a PWA. Cover the screen on `visibilitychange` (M10).
- **Lost phone:** 7-day offline PHI cache with no keystore (M10).
- **Wrong-number consent:** discloses patient first name, doctor, clinic and city, **partner's name**, and that the person takes medicines. Remove the partner name (B5/M1). Clinic names can reveal a specialty (Minor).
- **Partner messages:** medicine names show on the partner's lock screen. This is disclosed and the patient allowed it, but WA-10b must say "Lakshmi will see the **names** of your medicines and the times". Use the first name only.
- **Admin:** no PHI by default ✓. Break-glass is well designed ✓. **A23 lookup** links phone → clinic without a reason (M12). The features' MVP "screen-share with the doctor" would leak everything (conflict 18).
- **In the room:** the spoken read-back reaches other patients and attendants in crowded OPDs (Minor: quiet read-back).
- **Shared PC:** 15 min idle lock is too long at reception (Minor).

### (e) Patients who cannot read
- **Consent:** possible. 🔊 Listen on the consent template → voice note → buttons again. Missing: an in-room explainer, so the patient knows to press the speaker button (M7). Keep Listen as one of the 3 consent buttons (conflict 3).
- **Which pill to take:** **not solved.** Messages name the generic, not the brand on the strip (M6). Emoji tell time, not strip. Before and after food differ by emoji order (M7). Fix: brand-first names, sticker sheet with the same 4 slot symbols, a partner prompt, and Listen on reminders.
- **Mark taken:** yes. ✅ Taken is always the first button and never moves (§7.1 button order rule ✓). Taken must stay first in every template variant. A 👍 reaction also counts (01-features).

### (f) Is the mobile-vs-web split right for Indian OPDs?
- **Mostly right:** phone-first prescribing and urgent handling, web for desk prescribing, review and clinic admin, admin console desktop-only. This matches 01-features §2.2.
- **But:**
  1. Build **one responsive PWA**, not two design systems (Q4 and 01-features agree).
  2. Doctors still write or print the paper prescription, so Rem is extra work on top. Design for "dictate while you write", with the phone **lying on the desk** (one tap starts listening, no holding), and set the usability bar at **≤45 s added per patient**, not 90 s (§11.1 #4 sets 90 s, which is 30–50% of a 3–5 min consult).
  3. In Indian OPDs the receptionist or compounder, not the doctor, captures phone numbers. Until front-desk accounts arrive in V1, QR check-in must do that job in MVP (conflict 1).
  4. Urban OPDs often have a desk PC with an EMR and printer. The web New Rx with a headset is a real primary path for them, not just a fallback, so keep web prescribing in MVP.
  5. "Clinic admin only on web" is right. Printing the QR poster belongs there too.

---

## 9. Top 10 changes, ranked

1. Voice confirm accepts only "confirm" / "confirm and send" (plus one reviewed native phrase); remove "haan bhejo", "send", "okay send" and "theek hai"; add a spoken 10 s server-held countdown with voice "cancel/undo/ruko".
2. Make QR check-in and the opt-in attestation MVP. Consent buttons become [I agree] [Listen] [No / Not me] with a free wrong-number follow-up. Ask about the partner after consent.
3. Rebuild templates to Meta rules: no emoji in button titles (te/ta "Remind later" already exceed 20 with emoji); test UTF-16 length and fail instead of clipping; no variables at the start or end; one template per purpose (delete `rem_notice`); `plan_ready` instead of `rem_plan`; list every variant in A8.
4. Split doctor stops into "medicine stopped" and "reminders only — your medicines are not changed", per medicine, and add the same line to STOP replies.
5. Collect OPD hours and add the honest "clinic is closed, call 108 now" line to emergency, question and voice-note replies. Add P0 "I'm on it" acknowledgement, the interstitial, and the 01-features escalation timings.
6. Delete WA-09 and per-dose missed Inbox items; use streak flags only; quiet hours 22:00–07:00.
7. Patient messages use the medicine name the doctor said (brand) + generic. Give non-readers a 4-symbol strip sticker sheet, a partner prompt, Listen on reminders and an in-room audio explainer.
8. Plausibility yellows require re-typing or re-saying the dose. Stack the look-alike chooser vertically and accept exact names only. Enable Confirm only after every item has been seen.
9. Switch to per-clinic own/full sharing (WA-18, WA-18b, M20/W9) and the 01-features 10-row menu with "Message my doctor" and "Help & privacy" (grievance contact).
10. Cut the admin console and offline mode to the 01-features MVP: no editors, no two-person approvals, no PHI at rest in the PWA. Gate support lookup by ticket, reason and audit.
