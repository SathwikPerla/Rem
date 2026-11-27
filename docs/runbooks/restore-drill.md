# Backup restore drill (before the pilot, then every quarter)

Goal: prove a backup restores AND that the data is readable with the backed-up `DATA_KEY`. Always restore into a **new** instance, never over production.

1. Pick a point in time: `gcloud sql backups list --instance=rem-db`.
2. Restore to a clone (point in time): `gcloud sql instances clone rem-db rem-drill --point-in-time='2026-01-15T10:00:00Z'` (or `gcloud sql backups restore BACKUP_ID --restore-instance=rem-drill --backup-instance=rem-db` for a snapshot).
3. Connect to the clone: `gcloud sql connect rem-drill --user=rem_app --database=rem`. Check `SELECT count(*) FROM "ClinicPatient";`, the latest `"Message"."createdAt"` and `SELECT count(*) FROM _prisma_migrations;` against what you expect for that time.
4. Readability: start a staging API against the clone with the **DATA_KEY copied from the offline backup** (not from Secret Manager) and log in as a test doctor; open a patient. Names must decrypt.
5. Time it. Record: backup used, time to restore, row counts, readable yes/no, date, who.
6. Delete the clone: `gcloud sql instances delete rem-drill`.
7. Target: restore under 1 hour. Failure of any step is an incident: fix before pilot.
