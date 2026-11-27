# Deploy Rem to Google Cloud (asia-south1, Mumbai)

One image runs everything: `rem-api` (default command), `rem-worker` (`server/worker.ts`) and the migrate job (`--target migrate`). Data, backups and logs stay in India. Variables: [ENV.md](ENV.md). Incidents: [runbooks/](runbooks/).

Run the commands in order. Replace the values in step 0. Do it once for **staging** (synthetic data, Meta test number) and once for **prod** (separate project, real data).

## 0. Variables

```sh
export ENV=staging                      # or prod
export PROJECT_ID=rem-$ENV              # unique project id
export BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX
export REGION=asia-south1
export DOMAIN=rem.example.com           # app: $DOMAIN, admin: admin.$DOMAIN (staging: staging.rem.example.com ...)
export REPO=rem
export IMAGE=$REGION-docker.pkg.dev/$PROJECT_ID/$REPO/rem:$(git rev-parse --short HEAD)
```

## 1. Project, billing, APIs

```sh
gcloud projects create $PROJECT_ID && gcloud config set project $PROJECT_ID
gcloud billing projects link $PROJECT_ID --billing-account=$BILLING_ACCOUNT
gcloud services enable run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com \
  cloudbuild.googleapis.com compute.googleapis.com iap.googleapis.com monitoring.googleapis.com logging.googleapis.com
```

## 2. Artifact Registry and the image

```sh
gcloud artifacts repositories create $REPO --repository-format=docker --location=$REGION
gcloud auth configure-docker $REGION-docker.pkg.dev
docker build --platform linux/amd64 --target runtime -t $IMAGE .
docker build --platform linux/amd64 --target migrate -t ${IMAGE%:*}-migrate:${IMAGE##*:} .
docker push $IMAGE && docker push ${IMAGE%:*}-migrate:${IMAGE##*:}
```

## 3. Cloud SQL Postgres (zonal, PITR, 35-day backups)

```sh
gcloud sql instances create rem-db --database-version=POSTGRES_18 --region=$REGION --availability-type=zonal \
  --tier=db-custom-1-3840 --storage-size=20 --storage-auto-increase \
  --backup --backup-start-time=21:00 --retained-backups-count=35 \
  --enable-point-in-time-recovery --retained-transaction-log-days=7 --deletion-protection
gcloud sql databases create rem --instance=rem-db
export DB_PASSWORD=$(openssl rand -hex 24)
gcloud sql users create rem_app --instance=rem-db --password="$DB_PASSWORD"
```

(21:00 UTC = 02:30 IST. If `POSTGRES_18` is not offered yet, use the newest version and keep Postgres at least as new as local.) Backups cover 35 days: state this in the privacy notice. HA (regional) and a Delhi backup copy are V1.

## 4. Secrets (Secret Manager)

Create every secret once. Never type a real value into chat, a ticket or git.

```sh
mk() { printf '%s' "$2" | gcloud secrets create "$1" --replication-policy=user-managed --locations=$REGION --data-file=-; }
mk DATABASE_URL  "postgresql://rem_app:$DB_PASSWORD@/rem?host=/cloudsql/$PROJECT_ID:$REGION:rem-db"
mk DATA_KEY      "$(openssl rand -base64 32)"
mk HASH_KEY      "$(openssl rand -hex 32)"
mk OPS_METRICS_TOKEN "$(openssl rand -hex 24)"
mk WHATSAPP_VERIFY_TOKEN "$(openssl rand -hex 24)"
# Values you copy from the provider's console (paste into the prompt, do not put them in shell history):
for s in WHATSAPP_TOKEN WHATSAPP_APP_SECRET VAPID_PRIVATE_KEY LLM_API_KEY GOOGLE_TTS_API_KEY; do
  read -rsp "$s: " v; echo; mk $s "$v"; done
```

Skip `LLM_API_KEY` / `GOOGLE_TTS_API_KEY` if you do not use them (then drop them from `--set-secrets` below). Plain (non-secret) values go in `--set-env-vars`.

**DATA_KEY offline backup (do this before any real data exists):**
1. `gcloud secrets versions access latest --secret=DATA_KEY` on your own machine, with nobody watching the screen.
2. Write it by hand on paper, twice. Also store it in the owner's password manager and in a second encrypted offline copy (USB in a safe). Two people know where the copies are.
3. Verify: re-enter the paper copy and compare `sha256` of both. Never email, chat or ticket it.
4. Repeat for `HASH_KEY`. If `DATA_KEY` is lost, all patient data is unreadable and cannot be recovered. Rotation: [runbooks/data-key.md](runbooks/data-key.md).

## 5. Service accounts

```sh
gcloud iam service-accounts create rem-run --display-name="Rem Cloud Run"
SA=rem-run@$PROJECT_ID.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding $PROJECT_ID --member=serviceAccount:$SA --role=roles/cloudsql.client
gcloud projects add-iam-policy-binding $PROJECT_ID --member=serviceAccount:$SA --role=roles/secretmanager.secretAccessor
```

## 6. Migrate job, then the services

```sh
SECRETS=DATABASE_URL=DATABASE_URL:latest,DATA_KEY=DATA_KEY:latest,HASH_KEY=HASH_KEY:latest,OPS_METRICS_TOKEN=OPS_METRICS_TOKEN:latest,\
WHATSAPP_VERIFY_TOKEN=WHATSAPP_VERIFY_TOKEN:latest,WHATSAPP_TOKEN=WHATSAPP_TOKEN:latest,WHATSAPP_APP_SECRET=WHATSAPP_APP_SECRET:latest,\
VAPID_PRIVATE_KEY=VAPID_PRIVATE_KEY:latest,LLM_API_KEY=LLM_API_KEY:latest,GOOGLE_TTS_API_KEY=GOOGLE_TTS_API_KEY:latest
VARS="NODE_ENV=production,APP_ORIGIN=https://$DOMAIN,ADMIN_ORIGIN=https://admin.$DOMAIN,OTP_CHANNEL=whatsapp,PRIVACY_URL=https://$DOMAIN/privacy,\
WHATSAPP_PHONE_NUMBER_ID=XXXX,WHATSAPP_DISPLAY_NUMBER=91XXXXXXXXXX,PILOT_LANGUAGES=en,OPS_ALERT_PHONE=9XXXXXXXXX,VAPID_PUBLIC_KEY=XXXX,LLM_PROVIDER=anthropic"
# (a value with a comma needs a different delimiter: see `gcloud topic escaping`)

# Migrations: a one-off job, run before every deploy that has a new migration (expand-then-contract only).
gcloud run jobs deploy rem-migrate --image=${IMAGE%:*}-migrate:${IMAGE##*:} --region=$REGION --service-account=$SA \
  --set-cloudsql-instances=$PROJECT_ID:$REGION:rem-db --set-secrets=DATABASE_URL=DATABASE_URL:latest --max-retries=0
gcloud run jobs execute rem-migrate --region=$REGION --wait

# API: public, HTTPS, 2 instances in prod.
gcloud run deploy rem-api --image=$IMAGE --region=$REGION --service-account=$SA --allow-unauthenticated \
  --set-cloudsql-instances=$PROJECT_ID:$REGION:rem-db --set-secrets=$SECRETS --set-env-vars="$VARS" \
  --min-instances=$([ $ENV = prod ] && echo 2 || echo 1) --max-instances=10 --concurrency=80 --cpu=1 --memory=512Mi \
  --startup-probe=httpGet.path=/readyz,httpGet.port=8080,periodSeconds=5,failureThreshold=12 \
  --liveness-probe=httpGet.path=/healthz,httpGet.port=8080

# Worker: no public ingress, exactly one instance, CPU always on (node-cron runs between requests).
gcloud run deploy rem-worker --image=$IMAGE --region=$REGION --service-account=$SA --no-allow-unauthenticated --ingress=internal \
  --command=node_modules/.bin/tsx --args=server/worker.ts \
  --set-cloudsql-instances=$PROJECT_ID:$REGION:rem-db --set-secrets=$SECRETS --set-env-vars="$VARS" \
  --min-instances=1 --max-instances=1 --no-cpu-throttling --cpu=1 --memory=512Mi \
  --startup-probe=httpGet.path=/readyz,httpGet.port=8080,periodSeconds=5,failureThreshold=12 \
  --liveness-probe=httpGet.path=/healthz,httpGet.port=8080
```

Rules: migrations first, API next, then the worker (rolling restart; a second worker for a minute during a deploy is safe because queues use `FOR UPDATE SKIP LOCKED`). Roll back with `gcloud run services update-traffic rem-api --to-revisions=PREVIOUS=100`. Never put `BOOTSTRAP_OWNER_PHONE`, `ENABLE_DEV_ROUTES` or `ADMIN_DEV_EMAIL` in production: the server refuses to start.

## 7. Custom domain, HTTPS, load balancer

The app and admin share one external HTTPS load balancer (admin needs IAP, which needs the load balancer).

```sh
gcloud compute addresses create rem-ip --global
gcloud compute network-endpoint-groups create rem-api-neg --region=$REGION --network-endpoint-type=serverless --cloud-run-service=rem-api
gcloud compute backend-services create rem-app-be --global --load-balancing-scheme=EXTERNAL_MANAGED
gcloud compute backend-services add-backend rem-app-be --global --network-endpoint-group=rem-api-neg --network-endpoint-group-region=$REGION
gcloud compute backend-services create rem-admin-be --global --load-balancing-scheme=EXTERNAL_MANAGED
gcloud compute backend-services add-backend rem-admin-be --global --network-endpoint-group=rem-api-neg --network-endpoint-group-region=$REGION
gcloud compute url-maps create rem-map --default-service=rem-app-be
gcloud compute url-maps add-host-rule rem-map --hosts=admin.$DOMAIN --path-matcher-name=admin
gcloud compute url-maps add-path-matcher rem-map --path-matcher-name=admin --default-service=rem-admin-be
gcloud compute ssl-certificates create rem-cert --domains=$DOMAIN,admin.$DOMAIN --global
gcloud compute target-https-proxies create rem-proxy --url-map=rem-map --ssl-certificates=rem-cert
gcloud compute forwarding-rules create rem-https --global --load-balancing-scheme=EXTERNAL_MANAGED --address=rem-ip --target-https-proxy=rem-proxy --ports=443
gcloud compute addresses describe rem-ip --global --format='value(address)'   # point DNS A records for $DOMAIN and admin.$DOMAIN here
```

The certificate becomes active some minutes after DNS resolves (`gcloud compute ssl-certificates describe rem-cert`). Add the HTTP-to-HTTPS redirect (`url-maps import` with `httpsRedirect: true` on a port-80 map) and, in prod, Cloud Armor on `rem-app-be`. To force traffic through the load balancer, set `--ingress=internal-and-cloud-load-balancing` on `rem-api` afterwards. Test: `curl https://$DOMAIN/healthz`.

## 8. Admin subdomain behind IAP, security keys only

The admin console is the same service, reached as `admin.$DOMAIN` through `rem-admin-be` with IAP on. The app checks the IAP JWT itself (`IAP_AUDIENCE`).

```sh
gcloud iap oauth-brands list     # first time: configure the OAuth consent screen (Internal) in the console
gcloud iap web enable --resource-type=backend-services --service=rem-admin-be
gcloud iap web add-iam-policy-binding --resource-type=backend-services --service=rem-admin-be \
  --member=group:rem-admins@YOURDOMAIN --role=roles/iap.httpsResourceAccessor
AUD=$(gcloud compute backend-services describe rem-admin-be --global --format='value(id)')
NUM=$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')
gcloud run services update rem-api --region=$REGION --update-env-vars="^@^IAP_AUDIENCE=/projects/$NUM/global/backendServices/$AUD"
```

Security keys: in Google Workspace Admin, put the `rem-admins` group in an organizational unit with **2-Step Verification enforced, "Only security key"**, no backup codes. Admins are added to `AdminUser` through the seed/script, not by the console. The `PRODUCTION` / `STAGING` badge comes from the environment; check it after each deploy.

## 9. Meta webhook

1. Meta app, WhatsApp, Configuration: callback URL `https://$DOMAIN/webhook/whatsapp`, verify token = the value of secret `WHATSAPP_VERIFY_TOKEN` (`gcloud secrets versions access latest --secret=WHATSAPP_VERIFY_TOKEN`). Meta calls the URL once to verify it.
2. Subscribe to the `messages` field (this carries message statuses) and the `message_template_status_update`, `message_template_quality_update` and `phone_number_quality_update` fields.
3. Test with the Meta test number: send "hi" from your phone; the worker log should show no `job_failed` (no message text is logged, by design).
4. Staging uses a separate Meta app and test number; prod uses the verified business number. Templates are submitted by hand from `docs/WHATSAPP_TEMPLATES.md` (`npm run templates` regenerates it).

## 10. Logs: 30 days, in India, no PHI

The app logs through `server/log.ts`, which redacts phones, names and message text. Keep logs in Mumbai for 30 days:

```sh
gcloud logging buckets create rem-logs --location=$REGION --retention-days=30
gcloud logging sinks create rem-india logging.googleapis.com/projects/$PROJECT_ID/locations/$REGION/buckets/rem-logs --log-filter='resource.type=("cloud_run_revision" OR "cloud_run_job")'
gcloud logging sinks update _Default --add-exclusion=name=no-run-in-global,filter='resource.type=("cloud_run_revision" OR "cloud_run_job")'
```

The `_Required` bucket (admin-activity audit logs, 400 days) is global and cannot be changed; it holds no patient data. Check a request log line once: it must show ids and event names only.

## 11. Alerts

`/ops/alerts?check=<name>` answers 200 when quiet and 503 when firing, behind `Authorization: Bearer $OPS_METRICS_TOKEN`. One uptime check per alert, each wired to a notification channel that reaches Rem on-call (SMS and email; add a phone call in the console).

| `check` | Fires when |
|---|---|
| `scheduler_lag` | oldest due reminder waits more than 2 min |
| `delivery_failure` | more than 2% of at least 20 messages failed in the last hour |
| `webhook_errors` | an inbox event unprocessed for 5 min, or 5+ errors in an hour |
| `p0_unacked` | an urgent flag unacknowledged for 10 min |

```sh
CH=$(gcloud beta monitoring channels create --display-name="Rem on-call SMS" --type=sms --channel-labels=number=+91XXXXXXXXXX --format='value(name)')
TOKEN=$(gcloud secrets versions access latest --secret=OPS_METRICS_TOKEN)
for c in scheduler_lag delivery_failure webhook_errors p0_unacked; do
  ID=$(curl -s -X POST -H "Authorization: Bearer $(gcloud auth print-access-token)" -H 'Content-Type: application/json' \
    https://monitoring.googleapis.com/v3/projects/$PROJECT_ID/uptimeCheckConfigs -d '{
    "displayName":"rem-'$c'","period":"60s","timeout":"10s",
    "monitoredResource":{"type":"uptime_url","labels":{"project_id":"'$PROJECT_ID'","host":"'$DOMAIN'"}},
    "httpCheck":{"path":"/ops/alerts?check='$c'","port":443,"useSsl":true,"validateSsl":true,"requestMethod":"GET",
      "headers":{"Authorization":"Bearer '$TOKEN'"},"maskHeaders":true}}' | sed -n 's/.*"name": ".*uptimeCheckConfigs\/\([^"]*\)".*/\1/p')
  gcloud alpha monitoring policies create --display-name="rem-$c" --notification-channels="$CH" --combiner=OR \
    --condition-display-name="$c failing" --condition-filter='metric.type="monitoring.googleapis.com/uptime_check/check_passed" AND metric.label.check_id="'$ID'"' \
    --aggregation='{"alignmentPeriod":"60s","perSeriesAligner":"ALIGN_NEXT_OLDER","crossSeriesReducer":"REDUCE_COUNT_FALSE","groupByFields":["resource.label.host"]}' \
    --if='> 1' --duration=60s
done
```

Also create one alert on Cloud Run `rem-worker` instance count `< 1` for 3 min and one log-based alert on `jsonPayload.event="job_failed"`. The same numbers are at `/metrics` (Prometheus text). Verify by stopping the worker in staging (`--min-instances=0 --max-instances=0`) and waiting for the `scheduler_lag` page, then restore it.

## 12. After every deploy

```sh
curl -fsS https://$DOMAIN/healthz && curl -fsS https://$DOMAIN/readyz
curl -fsS -H "Authorization: Bearer $TOKEN" https://$DOMAIN/ops/alerts
gcloud run services logs read rem-worker --region=$REGION --limit=20     # expect worker_started, no job_failed
```

Daily staging smoke test: send a test plan to team phones on the Meta test number. Before the pilot: run the restore drill ([runbooks/restore-drill.md](runbooks/restore-drill.md)) and each pilot clinic's safety agreement and on-call name ([runbooks/p0-on-call.md](runbooks/p0-on-call.md)).

## Staging vs prod

| | staging | prod |
|---|---|---|
| GCP project | `rem-staging` | `rem-prod` |
| Data | synthetic only | real |
| WhatsApp | separate Meta app, test number | verified business number |
| Deploy | automatically from `main` (manual `gcloud` for now) | release tag, manual approval |
| API instances | 1 | 2 |
| Domain | `staging.$DOMAIN` | `$DOMAIN` |
