# Production review — 2 November 2026

The later [final functional review](FINAL-FUNCTIONAL-REVIEW.md) records the most recent corrections and 96-test validation. Earlier release identifiers below are retained as history.

The active release uses the shared website interface in Android 0.7. Saved accounts, properties, tenant details, rent records, receipts and audit history were preserved during this review. All browser and write-flow checks used isolated synthetic data; no synthetic records were added to production.

## Completed

The final review passed 94 automated tests, the production build and the hosted dependency/authorization check. Browser checks verified registration wording and password confirmation fields, incorrect-password messaging, verification-email recovery, balance-filter consistency, deleted-tenant document restrictions and the updated About Nyumba content. The production dependency audit found zero known vulnerabilities. No actual emails were sent during synthetic browser checks.

Published source `cfe0cb9` as Cloudflare Worker version `136cadc2-bc47-43e3-a454-d3b27561db9c`. All 11 post-deployment hosted checks passed. The live frontend serves `index-BB6InQK5.js`; obsolete development notices and the old automation-disabled label are absent, and the current About Nyumba text is present.

- Replaced local-development, disabled-build and unfinished-feature notices in registration, empty states, About Nyumba, Notifications and privacy settings with descriptions of the actual available service. Printer calibration is labelled as an alignment page and remains clearly distinct from a rent receipt. Import and rent previews remain intentional review steps.
- Corrected incorrect-password handling so it reports the authentication error instead of claiming that a signed-in session expired. Added registration password confirmation and a way to resend account-verification email.
- Removed duplicate administrator eligibility checks and administrator navigation from the landlord workspace; administration remains a separate, server-authorized role.
- Made deleted-tenant inclusion consistent with search and balance filters. Outstanding-rent links include retained tenant records so displayed totals match the records reachable from the dashboard. Editing or uploading new documents requires an active tenant record.
- Removed the obsolete test-data reset mechanism and demo-review endpoint. Even a leftover legacy reset flag can no longer delete records during backup. Existing audit and historical cleanup metadata are not erased.
- Backup protection now reports verification older than 36 hours as overdue, and a failed backup no longer displays a success message because an earlier backup succeeded. Failed tenant sign-ins are included in administrator monitoring.
- Corrected PDF text-state restoration after watermarks so long receipt notes retain readable type when they continue onto another page.
- Added `npm run check:hosted` for read-only checks of the public service, database/assets, email recovery and verification configuration, private storage, recent verified backup and private-route authorization. The check does not send emails or inspect customer records.
- The production-dependency audit reports zero known vulnerabilities. Automated checks cover ownership, tenant-only access, tenancy-bound sessions, manual cash arithmetic, immutable receipts/corrections, deposits, imports, subscriptions, deletion verification, suspended-account continuity, backup restoration/tamper resistance and PDF output.

## Operating requirements

The application can be deployed for normal daily workflows after the build, automated tests, browser review and hosted check pass. Configured email and storage flags do not replace real-device acceptance: the owner previously confirmed Android 0.7 and password reset work. Each printer and device-sharing service still requires its own hardware check; an application cannot guarantee every printer model.

The existing free services have finite storage, request and email allowances. The administrator should review usage and backup status. Previous local capacity tests used 100 landlords and 1,000 tenant/receipt records without ownership errors; those measurements are not a hosted concurrency or uptime guarantee, and additional tenant sessions add load.

The independent backup destination and scheduled verification are active. A portable, independently protected recovery-key copy remains an owner task: the local recovery file is tied to this Windows profile. Independent external availability alerts are not configured. These operational items are explicitly retained here rather than hidden by changing interface wording.

The earlier deployment/readiness audits are historical. Current account roles, tenant access and storage limits are described in ADMINISTRATION.md, TENANT-ACCESS.md and DAILY-USE-RELEASE.md.
