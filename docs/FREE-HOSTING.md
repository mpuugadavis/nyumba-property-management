# Current hosting status

The shared website and Android 0.7 use the existing free Cloudflare service. Document limits are now 1 GB shared, 100 MB per landlord and 5 MB per file. Encrypted independent B2 backups and recovery verification are enabled, and the owner has confirmed Android and password reset work. See [PRODUCTION-REVIEW.md](PRODUCTION-REVIEW.md) for current checks.

The following is the original 31 October migration record; its initial quotas and acceptance statements are historical.

# Free hosted Nyumba

31 October 2026. Live: https://nyumba-rent.mpuugadavis67.workers.dev

Cloudflare Workers Free serves the built React frontend and API. One SQLite-backed Durable Object persists the ledger and enforces serialized changes. The Cloudflare account dashboard showed the Free plan at $0; no upgrade or paid service was enabled. The plan has usage caps, including 100,000 Worker requests/day. This is a capped service, not unlimited storage or traffic.

Private tenant documents are owner-authorized, consent-based, private SQLite BLOB chunks. Limits: 5 MB per upload, 50 MB total, 2,000 files and 100 successful uploads/day. This deployment does not use billable R2 storage. Existing R2 buckets were left untouched.

Brevo SMTP credentials are encrypted Cloudflare secrets. SMTP uses certificate-verified STARTTLS and authenticates only after TLS. Live connection/authentication verification passed without sending an email. Delivery and password-reset completion still need a real mailbox acceptance check. The owner's requested real sign-in address has replaced the test address through an audited one-time correction. The password was preserved; prior sessions/reset tokens were revoked. The new email requires verification through Resend verification on the login screen before signing in.

## Migration and desktop cutover

The authoritative Desktop Nyumba database was backed up with AES-256-GCM before migration. One landlord, three rent records and three receipts were imported. Counts and the SHA-256 hash of immutable receipt snapshots matched exactly. No active document uploads existed. Sessions and reset tokens were not migrated. Temporary migration authorization is removed after verification.

Desktop launcher uses NYUMBA_HOSTED_URL in its private .env.local to open the hosted system. Its local database remains a backup and must not be used as a parallel live ledger. The standalone Android APK has the same HTTPS address compiled in.

## Operations still requiring acceptance

Cloudflare SQLite point-in-time recovery is available subject to provider retention (currently 30 days). Arrange a separate recurring off-device encrypted export/backup and perform a restore drill; provider recovery alone is not an independent backup. Check an actual phone install, tenant PDF sharing/printing and the complete recovery-email flow. Free services have caps and no paid availability guarantee. No payments are processed and no paid WhatsApp API is enabled.
