# Personal data breach (DPDP Act: notify the Board and each affected person; Board report within 72 hours)

Owner (Data Fiduciary contact) leads; lawyer joins at step 3. Time starts when Rem becomes aware.

1. **Contain (now):** revoke what leaked. Rotate the exposed secret ([data-key.md](data-key.md) for keys; `gcloud secrets versions add`, redeploy, disable old version). Sessions: `gcloud sql connect rem-db --user=rem_app --database=rem` then `UPDATE "AuthSession" SET "expiresAt"=now();` to force everyone to log in again. Suspend the affected clinic or admin if needed. Do not delete logs or data.
2. **Preserve:** export Cloud Logging for the window, the audit log, and Cloud SQL backup snapshot name. Note who, what, when.
3. **Assess (within 12 h):** which data (phones, names, plans, messages are encrypted at rest: was `DATA_KEY` exposed?), how many people, which clinics, still ongoing? Phone: lawyer.
4. **Notify (within 72 h):** Data Protection Board of India through its portal (initial report, then the detailed report); each affected person, in their language, plain words: what happened, what data, what to do, who to call (`GRIEVANCE_CONTACT`); the affected clinics first, by phone. Sub-processors (Meta, Google) as their terms require.
5. **Fix and verify:** root cause, regression test, redeploy.
6. **Record:** timeline, decisions, notices sent, in `log.txt` and the incident log. Review within 2 weeks.

Contacts to fill in before the pilot: owner, lawyer, on-call, DPO. Keep this page printed.
