# Mobile polish + live link — build plan (2026-11-30, hackathon)

Planned on Opus; build on Sonnet. Smallest changes that make a phone consultation smooth and give judges a working HTTPS link.
Product rules (log.txt section 2) unchanged: read-back stays, nothing auto-sent, only the doctor's words.

## What the audit found (Playwright, 390x844 phone and 820x1180 tablet, logged in)
- Already responsive: every screen fits the width (no sideways scroll), phone bottom nav with a centre mic, stacked layout, bottom-sheet dialogs, dark mode, PWA manifest present.
- Problems on a phone:
  1. /new is ~2300 px tall. Patient fields sit below the mic and transcript; "Send to patient" is at the very end. Doctors could not find it on a laptop either.
  2. The screen can switch off mid-consultation; mobile browsers stop the mic when the screen locks or the app is left. No warning today.
  3. The centre mic in the bottom nav only links to /new; on /new it does nothing.
  4. Read-back sheet uses `92vh` (jumps with the mobile address bar) and its footer (Confirm) has no iPhone home-indicator padding.
  5. Small tap targets (< 40 px): Clinic 10, Settings 2, /new 1. Placeholders cut off ("Phone (10 digits").
- Hosting blocker: a hosted server runs in production mode, where login codes go only by WhatsApp (blocked) and are never logged. **Nobody could log in on the live link.**

## Build (in this order)
1. **Phone action bar on /new** (`src/rx/LiveRx.tsx`, new `src/rx/PhoneActionBar.tsx`). Below `lg` only, `fixed` just above the bottom nav
   (`bottom-[calc(4.5rem+env(safe-area-inset-bottom))]`), rendered outside the Prescription card (sticky inside the card cannot work: tried).
   Shows the next step only: no patient -> "Add patient" (scrolls to and focuses the name field); patient, no card -> "Add a medicine" (scrolls to
   Medicines); ready -> "Send to patient" (same `endConsultation`). Hidden in the sent phase and while a sheet is open. Add bottom padding to the
   page so the bar never covers the last field.
2. **Keep the screen on while listening** (new `src/lib/wakeLock.ts`, called from `src/mic.ts` listening state): `navigator.wakeLock.request('screen')`
   when listening starts, release on stop, re-request on `visibilitychange` back to visible. If the page is hidden while listening: stop the mic
   and show a banner "Rem stopped listening because the screen turned off or you left the app. Tap the mic to continue." Feature-detect; no-op
   where unsupported.
3. **Centre mic on /new toggles listening** (`src/app/shell/Shell.tsx` ~line 90): on /new call `toggleDoctorMic()` instead of navigating; show the
   listening state (pulse + "Listening" label for screen readers). Elsewhere it still links to /new.
4. **Sheet on phones** (`src/app/ui/kit.tsx` Sheet): `max-h-[92dvh]`, footer `pb-[max(0.75rem,env(safe-area-inset-bottom))]`, Confirm button full width.
5. **Tap targets and text**: min 44 px on Clinic/Settings/new controls found by the audit; patient phone placeholder "Phone"; shorter field hints on
   small screens. No layout rewrite.
6. **Demo login for the live link** (`server/config.ts`, `server/session.ts`, `docs/ENV.md`, `.env.example`): `DEMO_LOGIN_PHONE` (10 digits) +
   `DEMO_LOGIN_CODE` (6 digits). For that phone only, the fixed code is accepted and no message is queued; every other phone unchanged. Allowed
   in production on purpose (log `demo_login_enabled` at startup, never the code). Tests: right code logs in, wrong code counts as an attempt,
   other phones unaffected, nothing enqueued.
7. **Railway deploy notes** `docs/DEPLOY_RAILWAY.md` (steps in the handover below). No change to the Dockerfile.

## Verify
- Playwright at 360, 390, 768, 1280, 1440 wide on Today, /new, Patients, Inbox, Clinic, Settings, Help, login: no horizontal overflow; at phone
  width the action bar is visible on /new in all three states and does not cover inputs; read-back footer visible. Screenshots for the user.
- Unit: wakeLock helper with a fake `navigator.wakeLock` (acquire/release/re-acquire, unsupported = no-op); Shell mic toggles on /new.
- typecheck, lint, full suite (same 6-7 local env failures only), build. Do not click Confirm in Playwright.
- Real phone (user): open the live link in Chrome on Android (and Safari on iPhone if available), dictate with Sarvam, Send to patient.

## Hosting (recommended: Railway Hobby, one project)
Frontend and backend are ONE service: the API serves the built app from `dist/` on the same address, which the cookie and CSRF origin checks
need. Do not split the frontend onto Vercel/Netlify.
- Services: **Postgres** (Railway plugin), **web** (this repo's Dockerfile, default command, public domain `*.up.railway.app`),
  **worker** (same repo + Dockerfile, start command `node_modules/.bin/tsx server/worker.ts`, no public domain).
- Migrations once from the laptop: `DATABASE_URL=<Railway public Postgres URL> npx prisma migrate deploy` (runtime image has no Prisma CLI).
- Variables (Railway "shared variables" for both services): see the table in the handover / DEPLOY_RAILWAY.md.
- Why not others: Render free web sleeps after 15 min (~1 min cold start in front of judges), free Postgres expires in 30 days, workers are paid.
  Google Cloud Run (docs/DEPLOY.md) is the production path: too many steps for tonight.
