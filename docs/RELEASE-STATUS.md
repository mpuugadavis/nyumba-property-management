# Nyumba current release record

31 October 2026 · manual rent records only · free hosted deployment

Current update: standalone React Native Android 0.2.0 built and signed; Cloudflare Free deployment live; 40 backend tests pass and production dependency audit is clear. Three original records/receipts migrated with exact snapshot hash verification. See FREE-HOSTING.md and mobile/README.md for current architecture and remaining phone/email/backup acceptance. Earlier audit entries below describe the original Node release.

## Completed and verified in this change

| Audit item | Result |
| --- | --- |
| FIN-01 future partial Nil | Fixed: selected full periods are valued even before their due date; a UGX 100,000 record against UGX 300,000 leaves UGX 200,000. Future selected charges are materialised atomically on save. |
| FIN-02 stranded advance credit | Fixed: surplus is general advance credit, applied exactly once against oldest outstanding charges, including on period rollover. |
| FIN-03 invalid period ranges | Fixed: dates must follow the rental's calendar schedule; ambiguous partial/misaligned ranges are rejected before financial writes. |
| OPS-01 stale due rent | Fixed: dashboard catch-up plus scheduled billing; checks are idempotent. |
| Database-file disclosure | Fixed: private paths/encoded paths denied; production serves built public assets only. |
| Manual-entry corrections | Implemented after founder approval: reason required, original receipt retained/marked corrected, replacement included in valid totals, stable retry identity, no payment reversal endpoint. |
| Property/unit/tenant changes | Edit/archive/unavailable workflows implemented; occupied-unit/property safeguards preserve history. |
| Move-out/reassignment | End-date workflow and overlap guards implemented; history retained. |
| Rent changes | Effective-dated rate changes at future unbilled period boundaries; posted charges/receipts untouched. |
| Reports/statements | Date/property/tenant filters, day/month/year/property breakdowns, current occupancy, CSV and actual PDF downloads. |
| Receipt PDFs | Actual PDFKit A4/58mm/80mm PDFs tested and rendered; wrapping, amounts, dates, balance and blank signature/date area inspected. Hardware not tested. |
| Account security | Asynchronous password hashing, persistent rate limits, production HTTPS-origin/Secure cookie handling, email verification/recovery, profile/password update and session revocation. Email transport requires real SMTP configuration. |
| Lost-response handling | Pending rent request retained in session storage; resume looks up original request key; unresolved submitted drafts cannot be blindly overwritten; receipt success is not hidden by a subsequent refresh failure. |
| Dialog/report reliability | Focus trapping/Escape/restore, stale report reset on changed filters/failure and explicit loading/error states. |
| Backups | AES-256-GCM encrypted online SQLite backups, database integrity validation, new-path restore, wrong-key/overwrite rejection and restore-total/receipt tests. |
| Local data preservation | Encrypted pre-upgrade backup created; existing three cash records/receipts retained. Old snapshots are never rewritten. Misaligned older receipts are flagged for review. |
| Production candidate | Node 24 built-asset service, Dockerfile, durable volume configuration, health/readiness, sanitised error logs, billing/backup jobs, graceful shutdown and preflight command. |
| Source/desktop | Private GitHub source pushed/verified. Desktop Nyumba folder cloned, dependencies/built app installed, consistent local data snapshot preserved, launcher executed and encrypted desktop backup created. See HANDOFF.md. |

## Test evidence

- 36 automated tests passed, including financial/calendar/bulk-unit tests, real HTTP auth/isolation, provider contracts, production static paths, generated PDFs and encrypted restore. See FEATURE-UPDATE.md for the latest changes and actual stack.
- TypeScript/Vite build passed after the interface changes.
- A4, 58mm and 80mm synthetic receipts rendered with Poppler and visually inspected. No physical printer integration claim.
- Browser checked: upgraded dashboard balance, filtered property reports and profile/password/export controls; existing portfolio was not used to test destructive or financial edits.
- The initial audit and READINESS-PROBES.json are historical evidence of the old defects, not a claim that those defects remain in the new code.

## External release gates still required

The code is a substantially completed local web release candidate. It is **not a certified public production launch**. `npm run check:production` intentionally reports not-ready without the actual deployment environment.

1. Actual HTTPS host/domain, persistent data volume and production secret configuration.
2. Authorised Brevo sender and API key (or SMTP fallback): delivery/verification/reset tested with the real sender and domain. No email provider was activated.
3. Off-device backup destination/key custody, real-host restoration/failure drill and monitoring alerts. Local encrypted backups alone do not cover loss of the computer.
4. Operator privacy/terms/retention process and applicable Ugandan privacy/PDPO and commercial-name review. Software tests do not complete legal registration or certify compliance.
5. Actual-host security/load/rollback acceptance and explicit founder deployment authorisation.
6. If AppDeploy is mandatory: a supported SDK identity/persistence integration and hosted contract tests. This persistent Node/SQLite service cannot be deployed unchanged as an AppDeploy SDK backend. No compatibility claim is made.

Private R2 identity uploads and actual WhatsApp PDF delivery are implemented but remain disabled until configured and live-tested. See INTEGRATIONS.md. Android APK, reliable offline write/synchronisation, deposits/subscriptions, complete Figma screen inventory and physically tested Bluetooth printing remain outside this local release candidate. No public service was deployed or paid integration activated.

See OPERATIONS.md for startup, backup/restore, configuration, migration and rollback steps.
