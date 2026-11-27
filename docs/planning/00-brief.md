# Rem — full product planning brief (shared by every planning agent)

## The ask (user's words, typos kept)
"plan everuthing for the app and website for the doctor(admin) and the whatsap chat bot for the patient and there shoudl be the super admin also plan everything make multiple agents like featurer thinker designer , feature crituce and design and descide the feature how eveything should work and how every thing should be used and all JUST PLAN EVERYTHING"

This is PLANNING ONLY. Nobody writes product code in this round.

## Hard rules for you (the agent)
- The repo at /Users/ananthadatta/Desktop/Rem is READ-ONLY for you. Do not edit, create or delete files there. Do not run git commands that change state (no checkout, merge, commit, push, stash). Do not run npm install, migrations, or servers.
- Write your output ONLY to the file path your task names, inside /private/tmp/claude-501/-Users-ananthadatta-Desktop-Rem/46b615a4-81c9-4866-ad4d-51cfb8b895bb/scratchpad/plan/
- Do not spawn other agents.
- Be concrete and decisive: pick one answer and give the reason in one line. No "you could do A or B" lists unless you then pick one.
- Tag every feature with a release: **MVP** (needed for the first paid pilot), **V1** (within ~3 months after), **Later**.

## What Rem is
Voice-first prescription reminders for doctors in India. The doctor speaks the prescription once (English/Hindi/Telugu/Tamil/Kannada, often mixed). Rem reads it back; only after the doctor confirms does the patient get the plan and dose reminders on WhatsApp, in the patient's language. An optional "accountability partner" (family member) is asked to confirm doses for serious conditions.

## Product rules — NEVER break (from the owner)
1. Only record what the doctor says. Never add or suggest medical advice, doses or medicines. (Applies to the WhatsApp bot too: it must never answer medical questions; it flags them to the doctor. Emergency words → "call 108".)
2. Nothing reaches the patient until the doctor confirms the read-back.
3. Never guess an unclear value. Ask, or mark it.
4. The patient decides who can see their history.
5. Every message to patient/partner is in the language set for them.
Also: India's DPDP Act 2023 applies (consent, purpose limitation, right to erasure, breach notice). WhatsApp Business Cloud API rules apply (approved templates outside the 24-hour window, ≤3 reply buttons, button title ≤20 chars, opt-out).

## What already exists (read the code; do not re-plan what is done, plan how it evolves)
Read in this order: `docs/SPEC.md` (original build prompt), `README.md`, `docs/PLAN.md`, `server/prisma/schema.prisma`, `docs/WHATSAPP_TEMPLATES.md`.
Project log and open items live on an unmerged branch — read them with:
  `git -C /Users/ananthadatta/Desktop/Rem show origin/docs/tasks-and-log:log.txt`
  `git -C /Users/ananthadatta/Desktop/Rem show origin/docs/tasks-and-log:currentTask.md`

Summary:
- Phase 1 (done): React 19 + Vite + TS + Tailwind single-page app. Left = doctor panel (mic, live transcript, prescription cards green/yellow/red, read-back, Confirm). Right = a simulated WhatsApp phone. Rule-based parser + optional LLM parser, fuzzy medicine matching (50 generics + brands), risky sound-alike pairs always asked, 5-language fixed templates, Simulate menu with 15 scenarios. `src/engine.ts`, `src/lib/*`.
- Phase 2 (done, mock WhatsApp only): Express 5 + Prisma 7 + SQLite (Postgres-ready). Doctor phone-OTP login (allow-list via `DOCTOR_PHONES` env), AES-256-GCM encryption of phones/transcripts/inbound texts, WhatsApp Cloud API client with mock mode, webhook (signature check, dedupe), node-cron scheduler (15-min repeats, partner check, missed at 2h), consent-first plan sending, sharing grants ("share with Dr X", "stop sharing", STOP), "send my records" PDF, optional Google TTS voice notes, basic doctor dashboard (missed doses, flags, adherence). Server re-validates and refuses any non-green card. 209 tests.
- Data model today: Doctor, OtpCode, AuthSession, Patient, SharingGrant, Visit, DoseEvent, Message, Flag. No Clinic, no roles, no super admin, no staff, no audit log, no billing.
- Not built / open: native-script speech, server-side LLM parsing, patient voice replies, Postgres, real Meta account + approved templates, any mobile app, any super-admin console, multi-clinic accounts (the original spec listed "clinic accounts", "refill reminders", "photo uploads", "IVR" as Later — the user is now asking to plan the whole product, so you may plan them, but tag honestly).

## The four surfaces to plan
1. **Doctor mobile app** ("app") — the doctor is the admin of their own clinic/practice.
2. **Doctor website** (web app / dashboard) — same doctor, bigger screen.
3. **Patient WhatsApp chatbot** — patient and accountability partner; no app, no account.
4. **Super admin console** — the Rem platform operator (the company running Rem).

## Starting assumptions (challenge them if wrong, and say so)
- Users: doctors at small clinics/OPDs in India, 2–5 min per patient, noisy rooms; patients often elderly, many read only their own language, some cannot read.
- A "clinic" becomes the tenant. A doctor who signs up alone is the owner/admin of a one-doctor clinic. Super admin = Rem staff.
- Super admin must NOT see patient health data by default (DPDP + rule 4). Any access is break-glass, time-boxed, reason-required, audited.
- WhatsApp is the only patient channel for MVP.
- The existing codebase is the base; plans should reuse it, not restart it.

## Output files (one per agent)
- 01-features.md — Feature Thinker
- 02-design.md — Designer
- 03-architecture.md — Architect
- 04-feature-critique.md — Feature Critic
- 05-design-critique.md — Design Critic
