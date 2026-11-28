# Template paused or rejected

Sources: Meta webhook `message_template_status_update` (status in the admin Templates matrix) or WhatsApp Manager.

1. Identify: template name, language, reason (Meta shows it). Check the admin console Templates matrix.
2. **Paused or disabled (quality):** the bot cannot send that template outside the 24 h window. Replies inside the window still work. Do not resubmit unchanged. Open WhatsApp Manager, read the quality reason.
3. **Rejected:** fix the wording in `packages/core/src/templates.ts` (never clip: `npm run templates` must pass), regenerate `docs/WHATSAPP_TEMPLATES.md`, get the native-speaker re-review, then resubmit by hand under the **same name and a new version** only if the text changed. Changing the consent text or `PRIVACY_URL` needs a legal sign-off first.
4. A language is offered to doctors only when all its MVP templates are approved. If one of `en`/`hi` is not, remove that language from `PILOT_LANGUAGES` (`gcloud run services update rem-worker rem-api --update-env-vars=PILOT_LANGUAGES=en`). Never fall back to another language.
5. Reminder impact: patients in that language get only session messages (inside 24 h) until it is approved. Tell the affected clinics.
6. After approval: restore `PILOT_LANGUAGES`, send a test to a team phone, record the approval date in the log.
