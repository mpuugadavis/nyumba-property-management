# Nyumba deployment and real-work readiness audit

**Historical initial audit.** The code fixes and new test evidence completed afterward are recorded in RELEASE-STATUS.md. Keep this original audit for traceability; its defect descriptions apply to the audited earlier implementation.

**Verdict: NOT READY for production deployment or authoritative live rent records.**

Audited 30 October 2026, Africa/Kampala. Scope: the current local source, installed dependencies, existing automated tests, database structure/integrity, AppDeploy database contract and four additional isolated financial/date scenarios. Latest founder instructions apply: manual rent records only; tenant-name lookup; continue from prior period end; no public reversal feature. No payment gateway or reversal feature is required for launch.

The four financial/date scenarios used disposable in-memory databases with synthetic records and a simulated date rollover. The existing landlord database was inspected read-only for structural integrity; no personal records were exported. No live rent record was created, edited or deleted during this audit. No deployment or paid service was activated.

## Verified results

| Check | Result | Limit |
| --- | --- | --- |
| Existing automated suite | 15 pass, 0 fail | Domain tests plus one broad HTTP integration test; not a full production security/load/end-to-end suite |
| TypeScript + Vite build | Pass | Builds the frontend; does not make the local Node/SQLite backend AppDeploy-compatible |
| npm security advisory scan | 0 known advisories | Point-in-time installed dependency scan; not a penetration test |
| Local database quick_check | ok | Does not establish backup recoverability or financial correctness |
| Local foreign_key_check | No violations reported | Owner IDs are still enforced mainly in service logic, not composite database foreign keys |
| Manual-record authentication/owner checks | Existing tests pass | Production identity/TLS/proxy configuration untested |
| Tenant lookup / continued period dates | Existing tests pass | Advancing a recorded date does not prove a period is fully paid |
| Duplicate request key and atomic rollback | Existing tests pass | Browser reload/unknown response recovery and multi-instance concurrent writes untested |
| Additional readiness probes | Four material gaps reproduced | See READINESS-PROBES.json; these are unresolved product defects/gaps, not passing acceptance tests |
| Database file exposure | Found and fixed during audit | Unauthenticated /data/nyumba.sqlite returned HTTP 200/SQLite header before fix, HTTP 404/no SQLite bytes after fix |

## Immediate fix completed: private development files

The development frontend served the database file through its static-file route without authentication. This was a serious reason not to expose the development server. The listener was already restricted to 127.0.0.1, so the finding does not establish internet exposure or prove that anyone downloaded data.

Added private-path denial before frontend middleware, including encoded separators and Vite filesystem routes. Added Vite's filesystem deny rules for runtime data and private source directories as a second layer. Regression assertions cover the database, WAL file, encoded path, filesystem URL, backend source and .env. Normal API tests still pass. A direct unauthenticated probe confirmed the original database URL is now denied. Database bytes were not logged or saved by the probe.

Production must serve only built public assets, keep data outside the public/source tree, and verify private-path denial in the actual host. This local fix is not a production security approval.

## Priority 0: financial correctness before real use

### FIN-01 — Receipt Nil can be misleading for future partial rent

Reproduced: a tenant has settled the current UGX 300,000 month, then the landlord records UGX 100,000 for the next month. The receipt shows **Balance: Nil**, with UGX 100,000 as unapplied credit, because that future charge is not posted yet. The following suggested period starts after that future period even though it was not fully covered.

Evidence: backend/ledger.mjs preview calculates `remaining` from posted charges only; receipt uses zero remaining to display Nil. `suggestRentPeriod` uses recorded period end, irrespective of settlement. This follows the recent default-date instruction but must not be presented as proof that rent is fully paid.

Required: distinguish the entered receipt period, amount due for that period, outstanding amount for that period, posted portfolio arrears, and unapplied credit. Nil must mean the clearly labelled balance is actually zero. Preserve automatic date continuation, while visibly showing unresolved earlier/selected-period balances and supporting top-ups without treating them as a new fully paid period.

Acceptance: for UGX 300,000 due and UGX 100,000 received, selected-period balance is UGX 200,000 even if the period starts in the future. A further UGX 200,000 for that same period produces Nil. Existing receipts remain immutable; historical records need an explicit reviewed reconciliation plan.

### FIN-02 — Excess rent credit can become stranded

Reproduced: record UGX 350,000 against a UGX 300,000 month. Advance credit is UGX 50,000. Advance the clock to the next billing date and run billing: new outstanding remains UGX 300,000 and credit remains UGX 50,000. It should reduce the next amount owed to UGX 250,000 if that excess is ordinary advance rent.

Cause: credit is restricted to charges wholly within the original receipt's coverage range. A settled old period cannot consume the surplus.

Required: separate explicit earmarked coverage from general advance credit and define how the latter moves forward. Never silently discard credit, double-allocate it, or rewrite the old receipt.

Acceptance: rollover applies available general credit exactly once; the new balance, cash totals, allocations and remaining credit reconcile across reloads and retries.

### FIN-03 — Edited dates can prevent rent allocation entirely

Reproduced: configured monthly billing begins 30 October, but the entered paid-for range is 31 October–30 November. A UGX 300,000 record is accepted with zero allocations, UGX 300,000 credit and UGX 300,000 outstanding rent.

Cause: only whole posted charges fully contained in the entered date range are eligible. The form permits arbitrary date edits without an actionable mismatch explanation or a proration rule.

Required: use selectable valid periods or validate date alignment. If arbitrary dates are supported, implement an agreed proration/charge policy. Explain the allocation before save and reject ambiguous coverage rather than silently parking the entire amount as credit.

Acceptance: aligned, misaligned, partial, multi-period and future periods each have deterministic and understandable outcomes. Validate paid-for coverage against a tenancy's end or provide an explicit exception policy.

### OPS-01 — Dashboard can miss newly due rent

Reproduced: settle the current month, advance the clock to the next due date, read the portfolio. Balance remains zero. Only after manually running billing does it become UGX 300,000.

Required: reliable idempotent billing on a supported schedule, plus a bounded catch-up before returning authoritative balances. Preserve manual entry of cash; automatic calculation of due rent is not payment processing. Show when balances were last refreshed.

Acceptance: opening the system after a month boundary, missed job or outage shows all due charges once, with correct arrears and carried credit.

## Priority 0: hosting, privacy and recovery before public access

| Item | Current evidence | Required before release |
| --- | --- | --- |
| Production backend | package.json has dev/test/build only; server starts Vite middleware and loopback listener | Build a supported production backend/asset serving path and health checks. Do not publish the dev server. |
| AppDeploy adapter | Local imports are Node SQLite/HTTP; no SDK handler or platform frontend client | Implement SDK router, identity, persistent data and storage adapters; verify SDK contracts and transaction limits; run hosted contract tests after authorization. The local server cannot be deployed unchanged. |
| Production sign-in | Local email/password, no recovery, no email ownership verification | Choose supported hosted identity; implement account recovery and session/security settings. AppDeploy's built-in managed sign-in differs from the local password flow. |
| HTTPS/session protection | Cookie has HttpOnly/SameSite but no Secure; origin check expects http:// | Configure HTTPS, Secure cookies and trusted proxy/origin handling. Current origin comparison would reject legitimate https:// form requests if simply placed behind TLS. Test login/logout/CSRF on the actual host. |
| Authentication abuse protection | In-memory per-IP rate bucket; synchronous password hashing | Persistent/host-supported abuse controls; appropriate account/IP limits; trusted proxy handling; avoid blocking the server under load; verify no unintended public identity exposure. |
| Durable database | Local data/nyumba.sqlite only | Managed durable storage or a deliberately supported persistent disk; versioned migrations and rollback; ownership constraints; no runtime database in public assets/source uploads. |
| Backups and restore | No automated backup/restore tooling or drill | Encrypted off-device backups, retention, access control and tested restore. Validate totals, receipts and audit after recovery; define acceptable recovery window/data loss. A copied live SQLite file alone may omit WAL changes. |
| Monitoring/operations | No health route, alerting, incident or deploy rollback runbook | Sanitised structured logs, error/uptime monitoring, job failure alerts, restore/rollback instructions and named operator. Server errors should not all become raw-message HTTP 400 responses. |
| Privacy and launch identity | Development notice only; sample account and data exist | Real operator/contact information, privacy/terms, data access/export/retention/deletion processes, role and cross-border hosting review, and applicable registration/compliance steps. No real tenant data in shared demo accounts. |

Uganda's Ministry of Finance business portal states that businesses collecting/processing personal data must register with PDPO and renew annually. Confirm Nyumba's and landlords' applicable roles and obligations with the appropriate adviser/PDPO before live processing; the audit is not a legal compliance approval. Source consulted 30 October 2026: https://doingbusiness.finance.go.ug/licensing/pdpo-data-protection-registration . No fees were paid or registrations submitted.

## Priority 1: everyday landlord workflow

- **Move-out and room changes:** no supported edit/end/move-out workflow for an open-ended rental record. An open-ended occupied room cannot be reassigned normally; do not solve this by deleting history.
- **Property, unit and tenant edits/archive:** creation/listing exists, but mistakes in contacts, addresses and unit rates cannot be corrected through normal controls. Historical receipts must retain their original snapshots.
- **Manual-entry mistake handling:** payment reversal was removed as requested. There is currently no approved way to annotate/correct an erroneous amount/date/period. Define an auditable record-amendment policy with the founder; do not restore reversal, silently overwrite data or add deletion by assumption.
- **Rent changes:** effective-dated rates and historical charge preservation are not implemented.
- **Interrupted-save recovery:** stable keys exist on the server, but the browser creates them in component state. Reloading after a committed request with a lost response can lose the key. Preserve/reconcile the in-progress record safely. Also distinguish a successful save from a subsequent portfolio-refresh failure.
- **Receipts:** PDF functionality is browser Print/Save only. Test real A4 PDFs, long names/addresses/notes, 58/80mm pagination and readable blank signature/date spaces. Add direct authenticated PDF download/sharing if required. Reprinting must never save another rent record.
- **Reports:** all-time reconciliation/month buckets and CSV are present. Implement daily/monthly/annual date and property filters, tenant statements and outstanding balances with correct Africa/Kampala boundaries, then verify against source records. PDF reports remain absent.
- **Startup/session failure recovery:** the startup catch suppresses failures; sign-in expiry and server/network failures need clear reauthentication/retry states without losing a draft or showing false success.
- **Scale:** portfolio reads load all records and billing repeatedly scans history; tenant results are capped without continuation. Add bounded pagination/queries/checkpoints and test a realistic portfolio/history size.
- **Accessibility/mobile:** prior visual checks are not a complete keyboard/screen-reader audit. Dialog focus trapping/restoration, Escape handling, labels, empty/error states and printing on affordable Android browsers need acceptance evidence.

## Features that can be deferred from a deliberately smaller web launch

These are still in the original specification, but need not block a restricted manual-rent web release if the scope explicitly excludes them and the UI stays honest:

| Feature | Current state | Boundary |
| --- | --- | --- |
| National ID upload | Disabled | Keep disabled until authenticated private storage, MIME/size/content checks, encryption, retention/deletion and access logs are tested. |
| Automated WhatsApp | Disabled | No provider/consent/templates/webhooks/retries configured; no delivery claims. Manual prepared text is not automated delivery or PDF attachment. |
| Scheduled reminder engine | Partial listing only | 7/3/1-day and overdue reminder generation not implemented; distinguish this from essential billing freshness. |
| Android APK/Bluetooth | Not built/hardware untested | A4/browser print does not prove native Bluetooth support. Real printer/Android evidence required before advertising it. |
| Offline writes/PWA | Not implemented | No reliable offline-recording/sync claim. |
| Deposits | Unsupported | Cannot be entered as rental income; either implement a separate ledger or keep excluded. |
| Subscription plans | Not implemented | Not required to let a landlord record rent; do not activate paid billing as part of deployment prep. |
| Full Figma inventory | Initial concepts only | Full 20-screen desktop/mobile library/prototype is unfinished; evaluate against implemented web UX rather than calling the design system complete. |

Commercial name/domain/trademark checks and founder ownership of production repository/hosting assets are also pending. No commercial availability or release recommendation is made.

## Recommended sequence and release gates

1. **Repair financial semantics first:** resolve FIN-01/02/03 together, add regression tests and a reviewed historical reconciliation plan. Confirm meaning of entered period, partial payment, credit and Nil.
2. **Complete core operational use:** reliable billing freshness, move-out/reassignment, normal edits, effective rent changes, manual-entry amendment policy, lost-response recovery and usable statements.
3. **Prepare production architecture:** implement AppDeploy-compatible backend/identity/persistence; remove all reliance on the development server; production privacy controls, health/monitoring and migration/restore plan.
4. **Prove the release:** full browser workflows on desktop/mobile; multiple landlords; concurrent and repeated saves; date rollover/outage recovery; backup restore; valid PDF/physical receipt checks; security review; production-mode load test.
5. **Assemble founder review package:** exact source/version, known exclusions, production configuration, privacy/legal readiness, operator/rollback plan and test results. Only then request explicit deployment authorization. Authorized staging/hosted verification and final production smoke tests must be recorded separately from local results.

Release decision: all required financial/security gates pass, operational tasks are usable, recovery is demonstrated, and scope exclusions are explicit. A green build and 15 passing tests are insufficient on their own.

## What changed during this audit

- Added this report and isolated reproduction evidence in READINESS-PROBES.json.
- Blocked private database/source paths and added regression assertions plus Vite filesystem deny rules.
- Updated STATUS.md to reflect the current non-release verdict.
- No financial rules, existing receipt snapshots, real records, reversal policy or hosting audience changed.
- No deployment, publication, provider activation or paid purchase occurred.
