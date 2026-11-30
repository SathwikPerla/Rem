# Free live link: Render (free web) + Neon (free Postgres)

One Render web service runs the app, the API and the worker (`RUN_WORKER_IN_API=true`). No card needed.
Limits: the service sleeps after 15 minutes without visits and takes about a minute to wake (open the link a minute before a demo);
reminders pause while it sleeps. Do not keep it awake all day with a ping service: the worker queries the database every 2 seconds and
would use up Neon's free compute hours.

1. **Neon**: create a project, copy the connection string (the `-pooler` one is fine for the app).
2. **Tables + demo clinic**, once, from the laptop. Use the string **without** `-pooler` in the host for migrations, and the same
   `DATA_KEY` / `HASH_KEY` as on Render:
   ```sh
   DATABASE_URL='<neon url without -pooler>' npx prisma migrate deploy
   DATABASE_URL='<neon url without -pooler>' DATA_KEY='<same>' HASH_KEY='<same>' npm run db:seed
   ```
3. **Render**: New -> Web Service -> GitHub `SathwikPerla/Rem`, branch `main`, Language **Docker**, Instance type **Free**,
   Health check path `/healthz`. Create it, then copy its `https://<name>.onrender.com` address.
4. **Environment** (Render -> the service -> Environment): `DATABASE_URL` (Neon), `DATA_KEY`, `HASH_KEY`, `APP_ORIGIN=https://<name>.onrender.com`,
   `PRIVACY_URL=https://<name>.onrender.com/help`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (any random text), `DEMO_LOGIN_PHONE=9000000001`,
   `DEMO_LOGIN_CODE`, `LLM_PROVIDER=gemini`, `LLM_MODEL=gemini-3.5-flash-lite`, `LLM_API_KEY`, `STT_PROVIDER=sarvam`, `SARVAM_STT_MODE=translit`,
   `SARVAM_API_KEY`, `RX_CHANNEL=sms`, `SMS_PROVIDER=mock`, `RUN_WORKER_IN_API=true`. Do not set `PORT`, `WHATSAPP_TOKEN`, `ENABLE_DEV_ROUTES`.
5. **Check**: the log shows `api_started` with `"workerInApi":true` and `worker_started`; open the link, log in with 9000000001 and the demo code.
