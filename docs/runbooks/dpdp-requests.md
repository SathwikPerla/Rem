# DPDP requests: access, correction, erasure, grievance

Respond within 30 days (target 7). Requests arrive as: a WhatsApp message (menu "Delete my data" / data request flag), `GRIEVANCE_CONTACT` email, or a clinic. Verify the person: the request must come from the same WhatsApp number, or the clinic confirms.

**Access** ("send my records")
1. The patient can self-serve: WhatsApp menu, "send my records" (PDF in their language, built in memory).
2. Otherwise: with the clinic owner, export that person's plans, dose summary and consent history. Send to the same number or by the clinic. Log it.

**Correction**
1. The clinic owner corrects a plan by making a new version (never edit history). For the patient's own name or language: through the menu or the clinic.
2. Reply with the fixed text. Log it.

**Erasure** (the patient asks "delete my data")
1. The bot raises a `data_request` flag and a `DataRequest` row; the worker erasure job (every 10 min) runs it after the confirm step. A tombstone (no PHI) is kept 60 days so a restore cannot bring the person back.
2. Check: `SELECT status FROM "DataRequest" WHERE ...` is done; Contact `erasedAt` is set; no reminders go out.
3. Confirm to the person. Backups age out in 35 days (the privacy notice says so). Retention law (e.g. prescriptions kept 3 years by the clinic) is for the clinic to decide; tell the patient what the clinic must keep.

**Grievance**
1. Acknowledge within 48 h, answer within 30 days. Record who, what, outcome. If it concerns a clinic, involve the clinic owner. Escalate unresolved cases to the Data Protection Board information.

Always: no patient data in tickets or chat; use the admin console DPDP queue and record the decision.
