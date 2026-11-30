# Twilio WhatsApp Sandbox provider (demo) — build plan

Decided 2026-11-30: owner refuses any ban risk (no Baileys on any personal or spare number) and Meta is blocked (WABA 141006, business 141010,
#131030). Twilio is an official Meta partner: the sender is **Twilio's shared sandbox number**, so no team number is linked or at risk.
Build it as a third value of the same switch; Meta Cloud API stays the default and unchanged. Synthetic data, test phones only.
docs/BAILEYS_PLAN.md is superseded except where this file points to it.

## Sandbox facts that shape the design (Twilio docs)
- Each tester first sends `join <sandbox-words>` to the sandbox number (or scans Twilio's QR). Join lasts **3 days**, then re-join.
- Only people who joined can be messaged. Free-form text only inside the 24 h window after their last message (Rem's existing `windowOpen` logic
  already does this; outside it Rem's template path has no Twilio templates → existing `window_closed_no_template` skip, visible to the clinic).
- Billed at Twilio's WhatsApp rates from the trial credit. Not for production.
- Sandbox throughput is low: keep >= 3 s between sends to one sandbox.
- New trial "Try out WhatsApp" screen (2026-11-30): "Only one recipient can be active at a time" — one test patient phone at a time on the trial; joining with another phone swaps it. Messages count against "100 free messages".

## Rules (log.txt section 2) — same as BAILEYS_PLAN "Rules that must hold"
Exact approved text only; same outbox + consent + read-back gates; button fallback adds no new words (numbers + existing titles); no secrets or
message text in logs.

## Steps
0. Branch `git switch -c feat/whatsapp-twilio` from current HEAD (feat/prescription-pad-sarvam). Not on PR #2's branch.
1. **Config**: `WHATSAPP_PROVIDER: z.enum(['cloud','twilio']).default('cloud')`; `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
   `TWILIO_WHATSAPP_FROM` (this account: `whatsapp:+17372212163`, join code `join twilio-trial`), `PUBLIC_BASE_URL` (tunnel URL; used for StatusCallback and signature check),
   `TWILIO_MIN_GAP_MS` default 3000. `whatsappLive` true when provider twilio + SID + token + from. Test env in `vite.config.ts`: provider cloud,
   Twilio vars ''. `.env.example`, `docs/ENV.md`. Startup check: provider twilio without the vars → clear error.
2. **Adapter `server/twilio.ts`** (no new npm dependency: `fetch`, form-encoded, Basic auth SID:token).
   - `POST https://api.twilio.com/2010-04-01/Accounts/{SID}/Messages.json` with `From`, `To=whatsapp:+<digits>`, `Body`,
     `StatusCallback=${PUBLIC_BASE_URL}/webhook/twilio/status`. Result `{ok:true,id:sid}`.
   - 429 / 5xx / network → retryable; timeout → `timeout:true` (outbox rules for plans/consent apply). 4xx → not retryable, error =
     `twilio_<code>` (63015 not joined sandbox, 63016 outside window, 21211 invalid number) — no provider message text stored.
   - One serialised queue with `TWILIO_MIN_GAP_MS`.
3. **Transport switch in `server/whatsapp.ts`**: every exported send delegates to Twilio when provider is twilio; signatures + `SendResult` unchanged.
   Buttons/list → `text + "\n\n" + "1. title\n2. title"`. Template / OTP template → `{ok:false,error:'no_templates_on_twilio',retryable:false}`
   (outbox only uses templates when the window is closed; OTP stays on `OTP_CHANNEL=console`). Document / audio → send the caption/text only
   (v1; real media needs a public file URL). `downloadMedia` → null.
4. **Webhooks on the API** (`server/http`, next to `/webhook/whatsapp`; `express.urlencoded` on these two routes only):
   - Verify `X-Twilio-Signature`: base64(HMAC-SHA1(authToken, fullUrl + sorted params key+value concatenated)), `fullUrl` from `PUBLIC_BASE_URL` + path,
     `crypto.timingSafeEqual`. Bad/missing → 403, nothing stored. Unit-test with a known vector built in the test.
   - `POST /webhook/twilio` (incoming): `From` `whatsapp:+91…` → digits, `Body`, `MessageSid`, `NumMedia`>0 → media kind, `ButtonPayload` if present.
     Drop `join …` sandbox messages. Build a Cloud-API-shaped body and call existing `storeWebhook` (dedupe, consent, bot, safety, app inbox unchanged).
     Answer `200` `<Response/>` (text/xml) so Twilio sends no auto-reply.
   - `POST /webhook/twilio/status`: `MessageSid` + `MessageStatus` (`sent`, `delivered`, `read`; `failed`/`undelivered` → failed with `twilio_<ErrorCode>`)
     → `storeWebhook` statuses. Others ignored.
   - Add both routes to the authz matrix test (public, signature-gated).
5. **Numbered replies** `server/numberedReplies.ts`: exactly BAILEYS_PLAN step 4 "Numbered replies" (bare number 1..n or exact title → the latest
   outbound message's `buttonActions[i]`, only if nothing inbound came after it; menu digits otherwise untouched). Applied in the Twilio inbound route
   before `storeWebhook`.
6. **Health/admin**: `server/admin/whatsapp.ts` + log lines show provider `twilio (sandbox)`.

## Tests
Automated: signature valid/invalid/missing; inbound mapping + dedupe (same MessageSid twice → one row); join message dropped; status mapping incl.
undelivered → failed visible on the Message row + existing failure flag; numbered replies (all cases); render of buttons/list; send errors →
retryable / not; provider cloud default → existing suite unchanged (known 7 env failures stay 7).
Real E2E with two test phones that joined the sandbox (record pass/fail honestly): consent arrives → reply "1" → plan + doctor's advice
(eat/avoid/advice) arrive; reply shows in the app chat; Message status reaches delivered/read; reminder at REMINDER_SPEED=60 arrives on time and
once after a worker restart; a number that did not join → failed `twilio_63015` visible to the clinic; invalid number → refused safely.

## Owner steps
1. twilio.com/try-twilio → sign up (email + phone verification). Console → Messaging → Try it out → Send a WhatsApp message → note the
   sandbox number and the `join <words>` code.
2. Each test phone sends `join <words>` to the sandbox number on WhatsApp.
3. Put in `.env` (never paste in chat): `WHATSAPP_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `PUBLIC_BASE_URL`.
4. Sandbox settings → "When a message comes in" = `<tunnel>/webhook/twilio` (POST). Re-paste when the quick tunnel URL changes.
