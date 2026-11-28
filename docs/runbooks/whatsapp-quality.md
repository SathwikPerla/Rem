# WhatsApp quality drop (rating Medium/Low, tier lowered, failure spike)

Signals: admin console WhatsApp health, `delivery_failure` alert, Meta `phone_number_quality_update` webhook.

1. Stop making it worse: do not raise volume or add clinics. Pause new patient joins if the rating is Low.
2. Find the cause: `curl -H "Authorization: Bearer $TOKEN" https://$DOMAIN/metrics | grep failed_messages` (error codes). 131026 = not on WhatsApp, 131047 = outside 24 h window without template, 130429/131056 = rate limit, 131049 = Meta throttling for engagement.
3. Block/report spike: look at which clinic's patients stop (admin usage). Typical causes: reminders to people who never joined, repeats too frequent. Confirm consent state; STOP must still work.
4. Check: opt-out words answered, `OUTBOX_SPACING_MS` >= 6000, repeat cap respected.
5. Contact the clinic that caused it; correct onboarding (QR join, doctor and clinic named first).
6. Rating recovers on its own after about 7 days of good behaviour. If the number is restricted, use Meta Business Support; a standby number is a V1 item.
7. Write down: date, rating, cause, action.
