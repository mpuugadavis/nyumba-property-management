# Independent cloud backup setup

Status on 1 November 2026: destination created and replacement B2 credentials verified as encrypted production Cloudflare secrets; automated backups and restore verification are **not active**.

## Destination

- Provider: Backblaze B2, existing owner account.
- Bucket: `nyumba-private-backups-mpuugadavis67`.
- Region: `us-east-005`.
- S3 endpoint: `https://s3.us-east-005.backblazeb2.com`.
- Visibility: private. Default server-side encryption: enabled.
- Object Lock: enabled. This alone does not apply a retention period to uploaded files.
- Backup prefix: `nyumba/`.
- Application key: `nyumba-backup-service-v2`, restricted to this bucket and prefix, read/write. This replaced the first key whose one-time secret was no longer visible to the owner. No access to list all bucket names was requested. The dashboard's read/write preset also grants bucket-management capabilities within its bucket scope; a narrower API-created key should be considered before activating automation. Revocation of any unused first key remains to be checked.

The owner approved creating this key, storing it as protected Cloudflare secrets, and transferring encrypted accounts, tenant records, rent records, receipts, audit history and ID photos to this destination. No public access or paid upgrades were authorized.

## Secret handling

`B2_SECRET_ACCESS_KEY` and `B2_ACCESS_KEY_ID` were saved directly in the production Worker's encrypted secrets, and the dashboard displayed both with “Value encrypted” after deployment. The one-time secret was transferred through memory directly between the provider's page and the protected destination. No plaintext local credential file was created. Secret values must never enter Git, documentation, logs or screenshots. This confirms storage, not a successful B2 authentication or backup upload.

The encryption key for independent backups must be separate from the B2 access credential and must have a recoverable owner-held copy. Server-side B2 encryption is additional protection, not a substitute for encrypting the backup before upload.

## Activation gates

1. Verify protected B2 credentials and the separate backup encryption key are configured.
2. Implement a consistent snapshot including `cloud_files` and `cloud_file_chunks`; the existing migration export omits document data and is insufficient.
3. Keep serialization and encryption bounded in memory, including maximum-size documents, and account for free Worker execution limits.
4. Use authenticated encryption and an authenticated manifest so missing, reordered or altered chunks cannot restore silently.
5. Recover to an isolated database and check integrity, relationships, original receipt snapshots, audit history and actual document bytes.
6. Establish bounded retention within the free allowance, failure alerts and an independently checked last-success time. Never delete the sole verified recovery copy during cleanup.
7. Enable the schedule only after the initial backup and isolated recovery succeed. A created bucket or saved key is not a successful backup.

No live database restore, real-record modification, tenant-data upload or paid-plan activation has been performed during destination setup.
