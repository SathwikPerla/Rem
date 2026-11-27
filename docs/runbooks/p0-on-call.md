# Urgent (P0) flag: what Rem on-call does

Ladder (automatic): alert doctor at once; re-alert at 5 and 10 min; at 15 min owner and all doctors; **at 30 min during clinic hours, Rem on-call is alerted (`doctor_alert` to `OPS_ALERT_PHONE`) and calls the clinic.** The patient has already been told to call 108.

Rem on-call at 30 minutes:
1. Open the admin Safety board (counts, age, after-hours yes/no; no names or text). Confirm which clinic.
2. **Phone the clinic number** (and the owner's number). Say only: "Rem has an urgent message waiting at your clinic. Please open Rem." No patient details by phone or chat.
3. No answer in 5 min: try the away delegate and the second contact in the clinic's safety agreement. Keep trying every 5 min.
4. Once someone acknowledges the flag ("I'm on it"), the ladder stops. Note the time.
5. Never read, forward or act on the patient's message yourself. Rem on-call has no access to it, and must not give medical advice.
6. After: log clinic, flag age, who answered, why it was late. Repeat misses: review the clinic's alert settings and safety agreement.

Alert `p0_unacked` (10 min) is an early warning to Rem on-call; check the worker (`scheduler-lag.md`) if alerts are not reaching clinics. Monthly drill per clinic: create a test P0 in staging with the clinic's test account.
