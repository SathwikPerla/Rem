# Environment variables

Every variable the code reads (`server/config.ts`, `server/admin/config.ts`, plus the few read elsewhere). **Secret** = goes in Secret Manager in production, never in git, chat or logs. The server counts as production when `NODE_ENV=production`, when it runs on Cloud Run (`K_SERVICE`), or when `NODE_ENV` is unset and `APP_ORIGIN` is a real address; in production it refuses to start without the "Required" group and with any "Dev only" setting.

## Required for production

| Variable | Purpose | Example | Secret |
|---|---|---|---|
| `NODE_ENV` | `production` (the image sets it) | `production` | no |
| `DATABASE_URL` | Postgres connection (Cloud SQL socket or private IP). The password is inside it | `postgresql://rem_app:...@/rem?host=/cloudsql/PROJECT:asia-south1:rem-db` | **yes** |
| `DATA_KEY` | 32 bytes base64; encrypts phones, names, medicines, messages. **Loss = all data unreadable.** Offline backup: see DEPLOY.md and runbooks/data-key.md | `openssl rand -base64 32` | **yes** |
| `HASH_KEY` | Keyed hash for phone lookups. Changing it breaks every lookup | `openssl rand -hex 32` | **yes** |
| `WHATSAPP_APP_SECRET` | Meta app secret; verifies webhook signatures | from Meta app settings | **yes** |
| `WHATSAPP_VERIFY_TOKEN` | Random string you choose; Meta echoes it when you register the webhook | `openssl rand -hex 24` | **yes** |
| `PRIVACY_URL` | Link inside the frozen consent text. Changing it needs new Meta template review | `https://rem.example.com/privacy` | no |
| `APP_ORIGIN` | Web app origin for CORS, cookies and the CSRF origin check | `https://app.rem.example.com` | no |
| `PORT` | Listen port. Cloud Run sets it (8080); default 8787 | `8080` | no |
| `HOST` | Bind address, default `0.0.0.0` | `0.0.0.0` | no |
| `OTP_CHANNEL` | `whatsapp` in production (`console` prints codes to the log: dev only) | `whatsapp` | no |
| `OPS_ALERT_PHONE` | Rem on-call number (10 digits); gets `doctor_alert` when a P0 is unacknowledged at 30 min | `9XXXXXXXXX` | no (personal data: keep out of git) |
| `OPS_METRICS_TOKEN` | Bearer token for `/metrics` and `/ops/alerts` (min 24 chars). Unset = both return 404 | `openssl rand -hex 24` | **yes** |
| `GRIEVANCE_CONTACT` | Where a privacy complaint goes (shown in Help & privacy). Default `grievance@rem.health` | `grievance@rem.example.com` | no |
| `PILOT_LANGUAGES` | Languages whose templates are approved and may be sent outside the 24 h window. Default `en,hi` | `en,hi` | no |
| `UNDO_HOLD_MS` | Server-held undo window, default `10000`. Leave it | `10000` | no |

## WhatsApp

| Variable | Purpose | Example | Secret |
|---|---|---|---|
| `WHATSAPP_TOKEN` | Permanent system-user token. **Unset (with the next) = mock mode**: messages are stored as sent, nothing leaves the server | `EAAG...` | **yes** |
| `WHATSAPP_PHONE_NUMBER_ID` | Sender number id from WhatsApp Manager | `1234567890` | no |
| `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | See Required | | **yes** |
| `WHATSAPP_GRAPH_VERSION` | Graph API version, default `v23.0` | `v23.0` | no |
| `WHATSAPP_TEMPLATE_PREFIX` | Prefix of approved template names, default `rem_` | `rem_` | no |
| `WHATSAPP_DISPLAY_NUMBER` | Digits with country code, no `+`; the connect QR opens `wa.me/<number>?text=JOIN <code>` | `919XXXXXXXXX` | no |
| `OUTBOX_SPACING_MS` | Min gap between two messages to one person, default `6000` | `6000` | no |
| `WHATSAPP_MAX_PER_SECOND` | Per-sender send rate, default `80` | `80` | no |

## Voice / LLM

| Variable | Purpose | Example | Secret |
|---|---|---|---|
| `LLM_PROVIDER` | `none` (rule parser only, default), `gemini` (consultation notes after listening; Google's terms forbid clinical use, demo data only), `anthropic` or `openai` (unclear medicine names while dictating). Server side only | `gemini` | no |
| `LLM_API_KEY` | Provider key | | **yes** |
| `LLM_MODEL` | Model id, default `claude-sonnet-5-5` | `claude-sonnet-5-5` | no |
| `LLM_BASE_URL` | Another endpoint for an OpenAI-compatible provider or for Gemini (testing) | `https://api.openai.com/v1` | no |
| `STT_PROVIDER` | `browser` (Chrome's built-in speech, default), `wispr` (Wispr Flow) or `sarvam` (Sarvam AI, Saaras v4). With `wispr` and a key, the Live Rx mic records each utterance and the server transcribes it (`POST /api/transcribe`, owner only), and patients' WhatsApp voice notes are transcribed (known patients only; the words get the same safety check as text and are never a command) | `wispr` | no |
| `WISPR_API_KEY` | Wispr Flow API key (bearer). Server only: never sent to the browser, never logged. Unset = `/api/transcribe` answers 503 `stt_not_configured` and the app uses Chrome speech | | **yes** |
| `WISPR_API_URL` | Wispr Flow API base URL, default `https://platform-api.wisprflow.ai/api/v1/dash` | | no |
| `SARVAM_API_KEY` | Sarvam AI key (`api-subscription-key` header). Server only, never logged. Used when `STT_PROVIDER=sarvam`. No language is sent: Sarvam detects it. Clips over 30 s are split | | **yes** |
| `SARVAM_STT_MODE` | `translit` (default: any Indian language in Latin letters, which the parser reads), `codemix`, `transcribe`, `verbatim` or `translate` | `translit` | no |
| `GOOGLE_TTS_API_KEY` | Optional Google Text-to-Speech key for patient voice notes. Unset = no voice notes | | **yes** |

## Push

| Variable | Purpose | Example | Secret |
|---|---|---|---|
| `VAPID_PUBLIC_KEY` | Web push public key (`npx web-push generate-vapid-keys`). Unset = push off | | no |
| `VAPID_PRIVATE_KEY` | Matching private key | | **yes** |
| `VAPID_SUBJECT` | `mailto:` or `https:` contact for push services, default `mailto:support@rem.health` | `mailto:ops@rem.example.com` | no |

## Admin / IAP

| Variable | Purpose | Example | Secret |
|---|---|---|---|
| `ADMIN_ORIGIN` | Origin of the admin console; mutating admin requests must come from exactly this origin. Default `http://127.0.0.1:5176` | `https://admin.rem.example.com` | no |
| `IAP_AUDIENCE` | IAP audience `/projects/<number>/global/backendServices/<id>`. **Unset in production = the admin API refuses everything** | `/projects/123/global/backendServices/456` | no |
| `WA_RATE_UTILITY_PAISE`, `WA_RATE_SERVICE_PAISE`, `WA_RATE_AUTH_PAISE` | Estimated WhatsApp price per message in paise for usage metering, default `13` each. Check against Meta's rate card | `13` | no |

## Dev only (refused or ignored in production)

| Variable | Purpose | Example |
|---|---|---|
| `BOOTSTRAP_OWNER_PHONE` | This number may log in without an invite and gets its own clinic. **Server refuses to start in production if set** | `9000000001` |
| `ENABLE_DEV_ROUTES` | Mounts `/api/dev/*`. **Refused in production** | `true` |
| `ADMIN_DEV_EMAIL` | Act as this admin without IAP. Needs `ENABLE_DEV_ROUTES=true`; never honoured in production | `me@example.com` |
| `REMINDER_SPEED` | Compresses reminder timing for live tests (60 = repeat every 15 s). Keep `1` | `1` |
| `TEST_DATABASE_URL` | Database for `npm test` (name must contain `test`; it is wiped) | `postgresql://rem:rem@localhost:5432/rem_test` |
| `REM_API_URL` | Where the Vite dev server proxies `/api` and `/webhook` | `http://127.0.0.1:8787` |
| `REM_PG_PORT`, `REM_API_PORT` | docker-compose host ports | `5432`, `8080` |

`K_SERVICE` is set by Cloud Run itself and is only read to detect production. `.env` is loaded automatically for local runs (existing environment variables win).

Speech to text needs `ffmpeg` on the server only for patients' WhatsApp voice notes (Ogg/Opus to 16 kHz WAV); the Dockerfile installs it. Wispr Flow is billed by usage: `/api/transcribe` allows 40 clips per doctor per minute, at most 60 s each.
