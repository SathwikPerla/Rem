# DATA_KEY loss or rotation

Everything sensitive (phones, names, medicines, messages) is encrypted with `DATA_KEY`; ciphertext carries a `v1.` prefix. `HASH_KEY` makes phone lookups; changing it breaks every lookup.

**If DATA_KEY is lost** (Secret Manager version destroyed, no copy): the data cannot be recovered. First stop and look: `gcloud secrets versions list DATA_KEY`; a disabled version can be re-enabled (`gcloud secrets versions enable N --secret=DATA_KEY`). Then the offline copies (paper, password manager, safe). Restore the value as a new version: `printf '%s' "$KEY" | gcloud secrets versions add DATA_KEY --data-file=-`, redeploy api and worker, check `/readyz` and open a patient. Only if every copy is gone: tell the owner and the lawyer; data is lost; clinics start again (and the breach runbook's availability part applies).

**If DATA_KEY may have leaked:** treat as a breach ([breach-response.md](breach-response.md)).

**Rotation** (MVP has one key version; the code has no re-encrypt tool yet, KMS envelope encryption is V1). Do not just replace the secret: existing rows would become unreadable. Until a re-encrypt job exists, rotation means: (1) build and test the re-encrypt job in staging (read every `*Enc` column with the old key, write with the new key, version prefix `v2.`); (2) run it in a maintenance window on a Cloud SQL clone first (restore-drill style); (3) back up the new key offline before and after; (4) keep the old key version enabled 35 days (backups use it), then destroy it.

Backup procedure for any new key: see DEPLOY.md section 4 (paper twice, password manager, safe, two people know, checksum compare).
