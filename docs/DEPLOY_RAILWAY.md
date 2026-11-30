# Live demo link on Railway (hackathon)

One Railway project: **Postgres**, **web** (serves the app and the API on one https address) and **worker** (reminders, message queue).
Do not host the frontend separately: login cookies and the origin check need the app and `/api` on the same address.
The production path for real clinics stays [DEPLOY.md](DEPLOY.md) (Google Cloud, Mumbai).

## 1. Project
`railway.json` (in the repo) sets the Dockerfile build, the `/healthz` health check and restarts on failure for both services.

1. railway.com -> New project -> **Deploy from GitHub repo** -> `SathwikPerla/Rem` (branch `main`). Railway finds the `Dockerfile`. This service is **web**.
2. In the project: **+ New -> Database -> PostgreSQL**.
3. **+ New -> GitHub repo** again (same repo) -> name it **worker** -> Settings -> Deploy -> Custom start command: `node_modules/.bin/tsx server/worker.ts`. No public domain.
4. web -> Settings -> Networking -> **Generate domain**. This `https://<name>.up.railway.app` is the live link.

## 2. Variables (Project Settings -> Shared Variables, shared with web and worker)

| Variable | Value | Secret |
|---|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` | yes |
| `DATA_KEY` | new: `openssl rand -base64 32` (keep a copy: losing it makes every record unreadable) | yes |
| `HASH_KEY` | new: `openssl rand -hex 32` | yes |
| `APP_ORIGIN` | `https://<name>.up.railway.app` (no trailing slash) | no |
| `PRIVACY_URL` | `https://<name>.up.railway.app/help` | no |
| `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | any random text (`openssl rand -hex 24`): required in production even with WhatsApp off | yes |
| `DEMO_LOGIN_PHONE`, `DEMO_LOGIN_CODE` | the phone and 6-digit code you give the judges | code: yes |
| `LLM_PROVIDER`, `LLM_MODEL` | `gemini`, `gemini-3.5-flash-lite` | no |
| `LLM_API_KEY` | a new Gemini key | yes |
| `STT_PROVIDER`, `SARVAM_STT_MODE` | `sarvam`, `translit` | no |
| `SARVAM_API_KEY` | a new Sarvam key | yes |
| `RX_CHANNEL`, `SMS_PROVIDER` | `sms`, `mock` | no |

Do **not** set: `WHATSAPP_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` (unset = messages in test mode), `PORT` (Railway sets it), `HOST`,
`ENABLE_DEV_ROUTES` (refused in production), `REMINDER_SPEED`, `TEST_DATABASE_URL`, `OTP_CHANNEL` (the demo phone needs no code).

## 3. Database tables (once, and after any new migration)
Postgres -> Connect -> copy the **public** URL, then on your laptop:
```sh
DATABASE_URL='<public Postgres URL>' npx prisma migrate deploy
```
Optional, demo data (Demo Clinic, owner phone 9000000001, synthetic patients). Use the same DATA_KEY and HASH_KEY as on Railway, or the data is unreadable there:
```sh
DATABASE_URL='<public Postgres URL>' DATA_KEY='<same as Railway>' HASH_KEY='<same as Railway>' npm run db:seed
```
Then set `DEMO_LOGIN_PHONE=9000000001` so the demo login opens that clinic. Redeploy web and worker afterwards.

## 4. Check
- Open the link on a laptop and a phone: log in with the demo phone and code; the first login creates the clinic.
- New prescription: tap the mic (allow the microphone), speak, stop, fill, Send to patient, Confirm & send on WhatsApp.
- web Deploy logs show `api_started` with `"demoLogin":true` and `"whatsapp":"mock"`; worker logs show `worker_started`.
