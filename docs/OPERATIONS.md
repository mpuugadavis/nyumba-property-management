# Nyumba operating guide

## Current hosted service — 1 November 2026

The live service is https://nyumba-rent.mpuugadavis67.workers.dev on Cloudflare Workers with SQLite-backed Durable Object storage. Android 0.7 uses this same hosted website; the owner has confirmed phone operation and password recovery. `/api/ready` validates durable storage and deployed frontend assets. See [current daily-use readiness](DAILY-USE-READINESS.md) for remaining recovery and capacity gates.

The Node deployment, local backup commands and earlier activation statements below describe the alternative local/Node service and historical acceptance status. They must not be interpreted as Cloudflare backup configuration. Independent automated cloud backups are not yet connected. No physical printer acceptance or unrestricted capacity guarantee is claimed.

Nyumba records rent already received outside the system. It does not move money. Corrections preserve the original record and receipt and require a reason; payment reversal remains unavailable.

## Desktop/local use

Use **Start Nyumba.cmd** in the desktop Nyumba folder. The launcher uses built frontend assets, a local-only server and the local data directory. It opens http://127.0.0.1:4173 . Keep the server window running while using the system. If that port is already used by the original preview, stop that preview before starting the desktop copy.

The desktop data snapshot is independent of the original development copy. Use one copy consistently; do not enter live rent in two separate databases. Create your own account; shared test accounts are for evaluation only. No tenant database, backup encryption key or SMTP credential belongs in GitHub.

## Production configuration

This release includes a Node 24 production service and Dockerfile with persistent database/backup volumes. It serves only built public assets, uses HTTPS-origin validation and Secure cookies, verifies email ownership and supports password recovery through a configured SMTP server.

1. Install with `npm ci`, run `npm test`, then `npm run build`.
2. Configure the variables documented in `.env.example` through the host's secret/settings interface. Do not include secrets in source, command-line arguments, screenshots or chat.
3. Point NYUMBA_DATA_DIR at durable storage; mount BACKUP_DIR separately, preferably off-device. Keep the 32-byte BACKUP_KEY separately recoverable and access-controlled.
4. Configure PUBLIC_ORIGIN as the actual HTTPS site origin, SMTP_HOST/MAIL_FROM and SMTP credentials for your existing authorised email service. Do not use the example domain.
5. Run `npm run check:production`; missing configuration is a release blocker, not a successful setup.
6. Run `npm start` behind a trusted HTTPS reverse proxy, with a persistent volume and a single writer process. The implementation is not a horizontally distributed SQLite service.
7. Configure the host to restart on failure, retain sanitised logs, and monitor `/api/health` and `/api/ready`. Alert on `billing.failed`, `backup.failed` and repeated 5xx events. No external monitoring account has been activated.
8. Verify SMTP delivery, email verification, password recovery, TLS, cookies, origin rejection, save retries, migration and backup restore on the actual host before live use.

No production deployment has been performed. The Node/SQLite container is a concrete production candidate; AppDeploy's SDK uses different database/identity contracts. It cannot host this backend unchanged. AppDeploy-hosted integration remains a separate acceptance gate if that hosting target is required.

## Backups and restore

When BACKUP_DIR and BACKUP_KEY are configured, the service creates an encrypted online SQLite snapshot at startup and daily. Backup files use authenticated AES-256-GCM and include committed WAL data through SQLite's backup API. Keep a second copy off-device. A directory on the same disk alone is not disaster recovery.

Manual backup: `npm run backup`. Restore to a new path with `npm run restore -- backup.nyb NEW-database.sqlite`, with the same key in the environment. Restore refuses an existing destination and verifies database integrity and foreign keys before making the restored file available. Stop the service before switching its database. Keep the old database and backups until restored totals/receipts/audit are checked. Never copy just a live `.sqlite` file and assume WAL changes are included.

The automated restore test checks original receipt and totals, encryption, wrong-key rejection and overwrite refusal. A real off-device restore and host failure drill still require the chosen production destination. Suggested target for approval: at most one day's records lost, restoration within four hours; this is a proposed operational target, not a measured production guarantee.

## Financial migration and historical records

Schema additions are versioned/idempotent. Before upgrading the existing desktop database, retain an online pre-upgrade snapshot. On first financial reconciliation per owner, the new ledger materialises aligned earlier future coverage and applies remaining general credit. It never edits old receipt snapshots or deletes original allocations. Misaligned historical receipt dates are flagged for review. Correct them through the audited correction flow after verifying the actual cash/date/period with the landlord.

Selected-period balances include future covered periods. Nil means the selected period's amount is settled. The total rental balance is separate; future rent and overdue rent are distinguished by due date. Surplus received above the selected period becomes general advance credit and is applied to the oldest outstanding charge when new charges are generated. Partial period date ranges are rejected; this version uses full billing periods rather than implicit daily proration.

## Incident and rollback

Stop public access for suspected disclosure, preserve logs and backups, revoke affected sessions, investigate and follow the applicable notification process. Do not log credentials, reset tokens, tenant documents or database bytes. To roll back an application version, retain its compatible database snapshot; do not run old code against a newer financial schema without checking compatibility. Reconcile any records entered after the snapshot before returning to service.

## Not activated or certified

Email/monitoring providers, public hosting, PDPO registration/legal review, domain/trademark clearance and off-device backup destinations have not been activated or certified. National ID upload and automated WhatsApp remain disabled. No Android APK, reliable offline write synchronisation or physically tested Bluetooth printer integration is claimed. The installable manifest is a convenience for online web use, not offline financial recording.
