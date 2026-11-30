# Baileys WhatsApp provider (demo only) — build plan

> **Superseded 2026-11-30:** owner refuses any ban risk. See docs/TWILIO_PLAN.md. Kept for the shared design notes only.

Decided 2026-11-30 by the owner: Meta Cloud API is blocked on Meta's side (WABA 141006 payment method, business 141010 not verified,
own number dropped from the test allowed list, #131030). Hackathon in ~20 h. Build Baileys as a **second provider behind a switch**;
the Cloud API stays the default and is not changed. Synthetic patient data and allowlisted test numbers only. Never real patients.

## Why this shape
Rem already has everything except the transport: outbox (queue, retries, idempotency, rate limit), webhook inbox (`WebhookEvent`, dedupe by
message id, worker processes it), delivery receipts (`applyDeliveryStatus`), reminders (`scheduler.ts`, DB rows, survive restarts), consent and the
doctor's read-back gate. Only `server/whatsapp.ts` talks to Meta, and only the **worker** sends (outbox) and processes inbound (runInbox).
So: swap the transport inside `whatsapp.ts`, feed Baileys inbound/receipts into the existing `WebhookEvent` inbox, change nothing else.

## Rules that must hold (log.txt section 2)
- Never change approved text. Send exactly the stored text (`bodyEnc`). No LLM in this path.
- Nothing new reaches a patient: same outbox, same consent + read-back gates.
- Rule 5 language: the button fallback adds **no new words**, only numbers + the existing (already translated) button titles.
- No secrets or message text in logs. Session files never committed.

## Package
- `npm view baileys dist-tags` first. Pin an exact version (no `^`): prefer `7.0.0-rc14` (current line, handles `@lid` addressing),
  fall back to `6.7.24` if install or import fails. Official `baileys` package only. **No "anti-ban" wrappers** (Apr 2026 lotusbail stole sessions).
- Node >= 20 (we have 24). Project is ESM: fine. Do not run `npm audit fix --force`.

## Steps
0. Branch: `git switch -c feat/whatsapp-baileys` from current HEAD (feat/prescription-pad-sarvam, has the teammate's AI summary). Do not commit to PR #2's branch.
1. **Config** (`server/config.ts`): `WHATSAPP_PROVIDER: z.enum(['cloud','baileys']).default('cloud')`; `BAILEYS_AUTH_DIR` default `server/data/baileys-auth`
   (already gitignored via `server/data/`); `BAILEYS_ALLOWED_TO` (comma-separated digits; when set, any other recipient fails `not_allowlisted`,
   not retryable); `BAILEYS_PAIR_NUMBER` (optional: link by 8-character pairing code instead of QR); `BAILEYS_MIN_GAP_MS` default 1500.
   `whatsappLive` = cloud keys set OR provider is baileys. Log lines `whatsapp: 'live'|'mock'` also report the provider. `vite.config.ts` test env: `WHATSAPP_PROVIDER: 'cloud'`.
   `.env.example` + `docs/ENV.md` rows.
2. **Adapter** `server/baileys.ts` (one file). Only the worker calls `startBaileys()` (from `startWorker`). In the API process every Baileys send returns
   `{ ok:false, error:'baileys_not_in_this_process', retryable:true }` (never happens in practice: only the worker sends).
   - Auth: `useMultiFileAuthState(BAILEYS_AUTH_DIR)`, dir created with mode 0700. Restart = no new QR.
   - Link: on `connection.update.qr` write `server/data/baileys-qr.html` (SVG via existing `qrcode-generator`) and print the ASCII QR
     (`createASCII`) to the worker log; or `requestPairingCode(BAILEYS_PAIR_NUMBER)` and log the code. Never log the session.
   - Reconnect: on close, unless `DisconnectReason.loggedOut`, reconnect with backoff 2 s → 60 s cap. On loggedOut: log `baileys_logged_out`, stop, state `logged_out`
     (owner deletes the auth dir and relinks). Expose `baileysState()` = `connecting|qr|open|closed|logged_out` + `since`.
   - Pino logger at `silent` (or `warn`) so message content never reaches logs.
   - Send: serialise all sends through one queue with `BAILEYS_MIN_GAP_MS` between them (ban-risk reduction). Before the first send to a number,
     `sock.onWhatsApp(jid)`; not on WhatsApp → `{ok:false,error:'not_on_whatsapp',retryable:false}` (cache the answer). Socket not open →
     `{ok:false,error:'baileys_disconnected',retryable:true}` (outbox backs off and retries). Return `{ok:true,id:key.id}`.
3. **Transport switch in `server/whatsapp.ts`**: each exported send (`sendText`, `sendButtons`, `sendList`, `sendTemplate`, `sendOtpTemplate`,
   `sendDocument`, `sendAudio`) delegates to Baileys when provider is baileys. Keep signatures and `SendResult`. Cloud code untouched.
   - Buttons/list → plain text: `text + "\n\n" + rows.map((b,i)=>`${i+1}. ${b.title}`).join("\n")`. No added words.
   - Template → there are no templates on Baileys: send the stored fixed text (`m.text` in outbox). In `outbox.transmit`, treat the window as open when
     provider is baileys (`const open = provider==='baileys' || windowOpen(...)`) so the exact approved text + numbered buttons go instead of a template.
     OTP template → plain text with the code.
   - Document/audio → `sendMessage(jid,{document:buf,mimetype,fileName,caption})` / `{audio:buf,mimetype,ptt:true}`.
   - `downloadMedia` → `null` for Baileys in v1 (voice notes are not transcribed; the existing "could not read" path runs).
4. **Inbound** (`messages.upsert`, type `notify`, `!key.fromMe`, skip groups/broadcast/status). **Sender may be the owner's personal number:**
   when `BAILEYS_ALLOWED_TO` is set, a message from any other number is dropped before storage (not stored, not logged with content, never
   answered — no "unknown number" notice to the owner's friends/family). Log only a count. Then: build a Cloud-API-shaped body
   (`{entry:[{changes:[{value:{messages:[...]}}]}]}`) and call the existing `storeWebhook(body)`, so dedupe, consent, bot, safety check and the app inbox
   all run unchanged. Phone: `remoteJid` digits; if it ends `@lid`, use `key.remoteJidAlt ?? key.senderPn` (v7) — if no phone can be found, drop + log
   `baileys_lid_unresolved` (never guess a patient). Text from `conversation` / `extendedTextMessage.text` / media captions; audio → kind audio, no media id.
   - **Numbered replies** (`server/baileysReplies.ts`, pure + one DB read): if the text is a bare number 1..n, or equals a button title (case/space-insensitive),
     and the latest outbound message to that contact has `buttonActions` and nothing inbound came after it, turn it into
     `type:'interactive'` with that `button_reply {id: buttonActions[i], title}`. Otherwise leave text alone (menu numbers 0-9 keep working).
5. **Receipts** (`messages.update` `update.status`): `SERVER_ACK`→sent, `DELIVERY_ACK`→delivered, `READ`/`PLAYED`→read, `ERROR`→failed; push as
   `statuses` through `storeWebhook` (dedupe `st:id:status` already exists).
6. **Health**: worker health route + `server/admin/whatsapp.ts` show provider and `baileysState()`. Admin "WhatsApp" page shows "Baileys (demo) — open/qr/…".
7. **Seed guard** stays (`seed.ts` refuses while live) — correct for Baileys too.

## Tests (say which kind each is in the handover)
Automated, with a fake socket injected (no network):
- numbered reply → right payload; title match; stale (inbound after) → stays text; no buttons → stays text; menu digits unaffected.
- LID with/without alt phone; group/broadcast/fromMe ignored; same message id twice → one `WebhookEvent`.
- receipt mapping incl. out-of-order (delivered then sent → stays delivered: existing logic).
- allowlist refuse; `not_on_whatsapp` not retryable; disconnected → retryable → outbox requeues with backoff.
- buttons/list render: numbers + titles only. Template on Baileys → stored text, never a template call.
- provider=cloud default: all existing tests unchanged (full suite; known 7 env failures stay 7).
Real end to end (needs the linked phone; record results honestly):
- link once (QR or pairing code); restart worker → still linked, no QR.
- doctor confirms a synthetic prescription for an allowlisted number → consent arrives → reply "1" (I agree) → plan + doctor's advice (eat/avoid/advice lines) arrive.
- reply text appears in the app's patient chat/inbox. Delivery ticks move to delivered/read in the Message table.
- reminder at REMINDER_SPEED=60 arrives on time; stop + start worker before it is due → still arrives once (no duplicate).
- unknown number not on WhatsApp → failed `not_on_whatsapp`, visible to the clinic; Wi-Fi off → `baileys_disconnected` retries, then sends after reconnect.

## Owner steps (only these need a human)
1. Teammate's spare phone with WhatsApp installed and online (not the primary number). Ban risk is on this number.
2. Put in `.env`: `WHATSAPP_PROVIDER=baileys`, `BAILEYS_ALLOWED_TO=<test numbers, digits with country code>` (optionally `BAILEYS_PAIR_NUMBER`).
3. On that phone: WhatsApp → Settings → Linked devices → Link a device → scan the QR (open `server/data/baileys-qr.html`) or "Link with phone number" + code.
4. Test numbers must not be the sender itself.

## Limits to state at handover
Unofficial, against WhatsApp's terms: the sender number can be banned at any time, no SLA. Session files are plaintext under the gitignored `server/data/`
(acceptable for synthetic data only). No real buttons (numbered text). Voice notes not transcribed. One worker only (one socket). Not for real patients:
production = Meta Cloud API (already built) after payment method + business verification.
