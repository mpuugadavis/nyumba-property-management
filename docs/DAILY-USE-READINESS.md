# Historical readiness audit

This is the earlier setup checklist, retained for traceability. Its setup blockers and storage limits have been superseded. See [the current production review](PRODUCTION-REVIEW.md), [daily-use release](DAILY-USE-RELEASE.md) and [tenant access](TENANT-ACCESS.md).

# Daily-use readiness — 1 November 2026

Launch target clarified by the owner: **100 landlords**. The subsequent tenant-access release also permits restricted tenant sign-in for their own financial history. Tenant account and session counts are additional to the original landlord sizing target. Concurrent sessions and the number of tenant records still need representative sizing; this target is not an unlimited free capacity guarantee.

## Accepted and verified

- Owner reports Android 0.7 works normally on their phone and password reset succeeds.
- All 60 automated tests pass and the production website builds successfully.
- Cloudflare readiness now checks the Durable Object and deployed HTML/JavaScript/CSS through the ASSETS binding. It no longer incorrectly depends on a local Node dist directory.
- Live `/api/ready` returned HTTP 200 with database and frontend checks true after deployment. This checks availability, not financial reconciliation or backup recovery.
- Deployed Worker version: `3ea335c1-e1ea-4b8a-a958-6383ed657b89`.

## Still required before wider daily use

1. Complete the owner's Backblaze B2 email verification and account setup. The owner completed signup; the confirmation page requests email verification. No billing activation or tenant-data upload has been performed by the agent.
2. Connect a private backup destination and implement scheduled, encrypted, independent cloud backups. Include accounts, ledger, immutable receipt snapshots, audit history and private document chunks. The migration snapshot script is not a complete document backup.
3. Store the recovery key separately, alert on failed/missing backups, and prove recovery into an isolated environment, including a private document and receipt. Do not restore over the live database for a drill.
4. Review the current global document allowance (50 MB total, 5 MB per file) against the 100-landlord target and their tenant records. Do not raise limits without checking memory, provider quotas and free allowances.
5. Complete representative capacity checks and establish operational monitoring. Local tests alone cannot establish hosted concurrency or uptime guarantees.
6. Physically verify the intended printers and receipt sharing on the owner's devices.

Hosting remains on the existing free Cloudflare service. B2 has a free storage allowance, not unlimited free storage; do not enable paid upgrades or billing without the owner's authorization. No unrestricted-production-readiness claim is made while recovery and capacity gates remain open.

References: [Cloudflare SQLite storage and recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), [B2 pricing](https://www.backblaze.com/cloud-storage/pricing), [B2 Object Lock](https://help.backblaze.com/hc/en-us/articles/360052973274-Object-Lock-FAQs).
