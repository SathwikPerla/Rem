# Backend on Render, frontend on Vercel

How it fits together: the doctor opens the **Vercel** address. Vercel serves the web app and forwards every `/api/...` (and `/webhook/...`)
request to the **Render** backend (`vercel.json` rewrites). To the browser it is one site, so the login cookie and the origin check just
work, with no CORS setup. The backend runs the API and the worker in one Render service; the database is Postgres (Neon free, or Render Postgres).

```
browser ──> https://<app>.vercel.app ──(static files)
                     └── /api/*, /webhook/* ──> https://<backend>.onrender.com ──> Postgres
```

## 1. Database (Neon, free)

1. neon.tech → create a project (region close to India, e.g. Singapore). Copy two connection strings: the normal one and the one whose host
   has `-pooler` in it.
2. Create the tables and the demo clinic, once, from your laptop, with the string **without** `-pooler`. Pick a `DATA_KEY` and `HASH_KEY` now
   (step 3) and use the same ones here and on Render, or the demo data cannot be read:
   ```sh
   DATABASE_URL='<neon url without -pooler>' npx prisma migrate deploy
   DATABASE_URL='<neon url without -pooler>' DATA_KEY='<same>' HASH_KEY='<same>' npm run db:seed
   ```

**After every update that adds a folder in `server/prisma/migrations/`**, run the `prisma migrate deploy` line again before (or right as)
Render deploys the new code. `20261205000000_sarvam_languages` is one: without it the new code fails when it reads or saves languages.

(Render Postgres works too: Render → New → Postgres → Free, then use its **External** URL above and its **Internal** URL on the service.
Render's free database is deleted after 30 days.)

## 2. Keys to generate (once)

```sh
node -e "console.log('DATA_KEY=' + require('crypto').randomBytes(32).toString('base64'))"
node -e "console.log('HASH_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('WHATSAPP_VERIFY_TOKEN=' + require('crypto').randomBytes(16).toString('hex'))"
node -e "console.log('WHATSAPP_APP_SECRET=' + require('crypto').randomBytes(16).toString('hex'))"
```
Keep them in a password manager. Never commit them or paste them in chat.

## 3. Backend on Render

1. render.com → **New → Web Service** → connect GitHub `SathwikPerla/Rem`, branch `main`.
2. Language **Docker** (it uses the repo's `Dockerfile`), Instance type **Free** (or Starter so it never sleeps), Health check path `/healthz`.
3. Create it and note its address: `https://<backend>.onrender.com`.
4. Before the first deploy finishes, decide the Vercel address too (step 4 gives it; you can come back and set `APP_ORIGIN` after).
5. **Environment** (the service → Environment → Add):

| Variable | Value |
|---|---|
| `DATABASE_URL` | Neon string **with** `-pooler` |
| `DATA_KEY`, `HASH_KEY` | from step 2 (same as used for the seed) |
| `APP_ORIGIN` | `https://<app>.vercel.app` (the **Vercel** address, no trailing slash) |
| `PRIVACY_URL` | `https://<app>.vercel.app/help` |
| `TRUST_PROXY_HOPS` | `2` (Vercel + Render in front: needed so each visitor gets their own rate limit) |
| `RUN_WORKER_IN_API` | `true` (the reminder/outbox worker runs inside the same service) |
| `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | from step 2 |
| `DEMO_LOGIN_PHONE`, `DEMO_LOGIN_CODE` | e.g. `9000000001` and a 6-digit code you choose: how judges log in |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` | `gemini`, `gemini-3.5-flash-lite`, your Gemini key |
| `STT_PROVIDER`, `SARVAM_API_KEY`, `SARVAM_STT_MODE` | `sarvam`, your Sarvam key, `translit` (the key also switches on the machine-translated patient languages) |
| `PILOT_LANGUAGES` | `en,hi,te,ta,kn` to offer all of Rem's own languages |
| `RX_CHANNEL`, `SMS_PROVIDER` | `sms`, `mock` (or `twilio` + the `TWILIO_*` values) |

Do **not** set `PORT` (Render sets it), `ENABLE_DEV_ROUTES`, or `WHATSAPP_TOKEN` (unless you really connect Meta).

6. Deploy. The log should show `api_started` with `"workerInApi":true` and `worker_started`. Check `https://<backend>.onrender.com/healthz`
   answers `{"ok":true}`.

## 4. Frontend on Vercel

1. In the repo, open `vercel.json` and replace both `YOUR-RENDER-SERVICE` with your Render service name (the part before `.onrender.com`).
   Commit and push.
2. vercel.com → **Add New → Project** → import `SathwikPerla/Rem`. Vercel reads `vercel.json`: framework Vite, build `npx vite build`,
   output `dist`. No environment variables are needed on Vercel (the browser calls `/api` on the same site).
3. Deploy, and note the address `https://<app>.vercel.app`. If it differs from what you set as `APP_ORIGIN` on Render, update `APP_ORIGIN`
   and `PRIVACY_URL` there (Render redeploys by itself).

## 5. Check it end to end

1. Open `https://<backend>.onrender.com/healthz` first (the free Render plan sleeps after 15 minutes and needs about a minute to wake;
   until then Vercel's forwarded calls fail).
2. Open `https://<app>.vercel.app`, log in with `DEMO_LOGIN_PHONE` and `DEMO_LOGIN_CODE`.
3. New prescription → speak or paste a consultation → the form fills → confirm. The patient's messages appear on the patient's Messages tab
   (mock mode), and the PDF link in the SMS opens through the Vercel address.

## Good to know

- **Login on the hosted site.** In production the code is never shown on screen and is not printed anywhere unless `OTP_CHANNEL=whatsapp` and
  Meta are set up, so only the demo login works there. Other doctors can sign up once real codes are being sent.
- **Free Render sleeps**: reminders pause while it sleeps. Open the backend link a minute before a demo. Do not keep it awake with a ping
  service on Neon's free plan (the worker queries the database every 2 seconds and uses up the free compute hours).
- **Meta webhook** (only if you connect real WhatsApp): use `https://<backend>.onrender.com/webhook/whatsapp` directly.
- **Custom domain**: add it in Vercel, then set `APP_ORIGIN` and `PRIVACY_URL` on Render to that domain.
- Changing `DATA_KEY` or `HASH_KEY` later makes existing data unreadable. Set them once.
