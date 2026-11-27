# Scheduler lag (alert `scheduler_lag`: oldest due reminder waits more than 2 min)

Reminders are late. Patient-safety impact: a missed first reminder is undelivered after 60 min.

1. Is the worker alive? `gcloud run services describe rem-worker --region=asia-south1 --format='value(status.conditions)'` and `gcloud run services logs read rem-worker --region=asia-south1 --limit=50`. Look for `worker_started`, `job_failed`.
2. Numbers: `curl -H "Authorization: Bearer $TOKEN" https://$DOMAIN/metrics | grep -E 'scheduler_lag|reminders_due|outbox'`.
3. Worker down or crash-looping: redeploy the last good image (`gcloud run services update rem-worker --image=<previous>`); `min-instances` must be 1 and `--no-cpu-throttling` set.
4. Worker up, lag growing: database slow or unreachable (`/readyz`; Cloud SQL CPU, connections). Restart the worker once; if `reminders_due` is large, it drains in batches of 500.
5. Outbox backlog but no lag: WhatsApp side. See [whatsapp-quality.md](whatsapp-quality.md) and `rem_failed_messages_1h` error codes.
6. Recovery: a reminder up to 60 min late is still sent with its original time; older ones become undelivered (and flag the clinic). No manual sends. Never edit rows by hand.
7. If lag lasted over 15 min, tell the pilot clinics (they may see late reminders) and write a note in `log.txt` / the incident log.
