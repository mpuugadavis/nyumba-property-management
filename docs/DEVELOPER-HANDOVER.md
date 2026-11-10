# Nyumba development handover

Updated: 10 November 2026. Start here when moving development to GitHub Copilot or another developer. This document supersedes stale implementation/status statements in older notes; code and verified operational evidence remain authoritative.

Final validation update: see [FINAL-VALIDATION-2026-11-10.md](FINAL-VALIDATION-2026-11-10.md). The full 144-test suite, build, 49 Android policy checks, dependency audit and all three hosted origins passed. BrowserStack public-entry review completed on real Galaxy S22 Android 12/Chrome and Windows 11/Firefox; authenticated/native/provider acceptance remains explicitly limited.

The subsequent [final interface release](FINAL-INTERFACE-RELEASE.md) adds populated isolated interface review, final polish and two presentation regressions (146 passing tests). The owner confirmed SMS delivery. Feature development is paused after this cleanup; merchant payment integration remains pending.

Final follow-up: [tenant name sign-in](TENANT-ACCESS.md) lets activated tenants use their recorded full name and password. Duplicate names require the optional recorded phone number, or the receipt's account reference when still ambiguous. Account-reference clients, session/access/retention rules and activation codes remain supported. Do not replace this with name-only access or return matching tenant lists publicly.

## Project and access

Nyumba manages Ugandan rental properties, units, tenants, manual rent receipts and landlord subscriptions. The initial capacity target is 100 landlord users; tenant portals were added subsequently. This is a target, not evidence of a completed current load test.

- Private source: https://github.com/mpuugadavis/nyumba-property-management (owner mpuugadavis; main branch).
- Production: https://nyumba.dev and https://www.nyumba.dev.
- Compatibility origin: https://nyumba-rent.mpuugadavis67.workers.dev. Existing Android installations depend on this origin; retain it.
- Owner/administrator email configuration currently identifies mpuugadavis67@gmail.com. Never treat knowing that address as authentication. Administrator identity is separate from landlord activities.
- Local working copy at handover: `C:/Users/user/Documents/ChatGPT/Nyumba`. Other old desktop copies are not authoritative production data.
- Credentials are held separately in protected service settings/local ignored files. Repository access does not grant Cloudflare, Brevo, B2, Sentry, EgoSMS or APK signing access. Ask the owner to authenticate privately as needed; never request secrets in a chat or commit them.

## Architecture and source map

| Area | Files and responsibilities |
| --- | --- |
| Frontend | `src/main.tsx`, `src/workflows.tsx`, `src/style.css`, `src/interface.css`: React 19/TypeScript/Vite; existing components and responsive theme |
| Public website | `src/landing.tsx`, `src/landing.css`, `src/site-entry.ts`: summarized landing page, plans, Android download, FAQ/workspace links; Android bypasses landing |
| Core API/auth | `backend/server.mjs`, `backend/auth.mjs`, `backend/ledger.mjs`, SQL schemas: owner-scoped APIs, account recovery, ledger and additive migrations |
| Billing | `backend/billing.mjs`, `backend/plan-policy.mjs`, `backend/subscriptions.mjs`, `src/plans.tsx`: subscription purchases, credits, immutable purchase receipts and admin subscription tracking |
| Property business flows | `backend/business.mjs`, `backend/tenant-lifecycle.mjs`, `backend/date-suggestions.mjs`: deposits/import batches, lifecycle and qualifying dates |
| Tenant portal | `backend/tenant-portal.mjs`, `src/tenant-portal.tsx`: code activation, password setup, read-only profile/history/receipts |
| Messaging | `backend/sms.mjs`, `backend/messaging.mjs`, `backend/sms-operations.mjs`, `src/messaging.tsx`: EgoSMS, segments, reservations, schedules and demand/margin estimates |
| Offline | `backend/offline.mjs`, `src/offline-store.ts`, `src/offline.tsx`, public worker assets: encrypted device workspace and ordered idempotent synchronization |
| Cloud runtime | `cloud/worker.mjs`, `cloud/sqlite-adapter.mjs`, `wrangler.jsonc`: Worker HTTP bridge, single durable SQLite ledger and serialized work |
| Private files/backups | `cloud/private-r2.mjs`, `cloud/backups.mjs`, `cloud/backup-format.mjs`, `cloud/b2.mjs`, `backend/documents.mjs`, `backend/storage-policy.mjs` |
| PDFs | `backend/pdf.mjs`, `cloud/pdfkit.mjs`: Node PDFKit and cloud implementation; verify both paths for receipt changes |
| Monitoring | `src/monitoring.ts`, `shared/monitoring-policy.mjs`, `docs/MONITORING.md`: restricted Sentry events, uptime and verified-backup check-ins |
| Android | `android-app/`: current Java/WebView wrapper, package ug.nyumba.mobile, Android 7+; `mobile/` and Expo update files are legacy 0.6 support |

There are two backend execution paths. Standalone Node uses Node 24 SQLite; production Cloudflare uses the Durable Object adapter and cloud PDF/SMTP/file integrations. Test changes on the appropriate path. Do not rename/recreate the Durable Object binding or migrate to a new empty instance accidentally. Do not use multiple independent live databases.

## Product rules that must survive future changes

- Landlords register properties and numbered units (including ranges such as S001–S010). Single rooms, double rooms, family houses and commercial/mixed-use rates must be supported.
- Register and assign a new tenant before recording rent; successful creation leads directly to rent entry. Search existing tenants by name and display matched property/unit.
- Rent entry records money already received externally. Monthly coverage rounds upward: UGX 150,000 at 60,000/month covers three months with UGX 30,000 balance. Preserve allocation/top-up/advance-credit tests and legacy nonmonthly handling.
- First coverage starts from the appropriate initial date; renewals and early payments continue from previous coverage end. Payment date and coverage dates are separate. Suggest qualifying dates for invalid activities.
- Reports show actual cash collected in the selected month, not expected income from vacant rooms. Dashboard identifies/counts tenants with outstanding rent and supports filtering them.
- Financial records use audited corrections with reasons and preserved original receipts. There is no tenant-rent money reversal. Receipts use short numbering from A001, estate header, English wording, amount in words, coverage/payment dates, balance or Nil, watermark and signature space. Do not reintroduce the removed months-covered receipt row.
- Tenants can leave before paid coverage ends; room availability must update correctly. Archive/removal retains financial history. Personal details are removed only after email-code confirmation. Tenant portal continues for three months after archive under existing lifecycle rules.
- Tenant setup codes are single-use; password established on first activation. Long-lived access remains subject to account/tenancy/plan rules. Landlords can regenerate access codes after password verification.
- Admin suspension preserves all landlord records and allows continuation after reinstatement. Admin account remains administration-only; preserve recovery controls and server authorization.
- Imports/opening balances are not cash receipts. Preserve batch deletion safeguards and deposit separation/auditing. Never import sample rows into production to test.
- Plus/Pro/Lifetime support opt-in encrypted offline entry. Initial preparation is online; official receipts follow successful server sync. Conflicts pause safely without discarding pending records. Do not claim every feature works offline.
- WhatsApp uses manual device PDF sharing/download, with the landlord choosing recipient and pressing Send. Automatic paid WhatsApp API sending is disabled. Printing uses standard OS services/PDF, not universal proprietary printer drivers.

## Plans and services as last verified

Code defaults below can be overridden by saved billing configuration; inspect effective configuration before changing business behavior.

| Plan | Units | Price UGX | Included SMS/month | Private documents |
| --- | --- | --- | --- | --- |
| Free | 5 | 0 | 0 | 100 MiB |
| Plus | 100 | 15,000 monthly / 150,000 yearly | 15 | 1 GiB |
| Pro | Unlimited plan limit | 35,000 monthly / 350,000 yearly | 30 | 3 GiB |
| Founding Lifetime | Unlimited plan limit | 300,000 once; first 30 verified purchases | 0 | 3 GiB |

Lifetime reservations/issuance are transactional and replay-safe; never restore the old first-100 offer. Standard Lifetime price is unset. Included SMS expire each cycle; purchased credits do not expire. Check `smsCycle` for actual anniversary-window behavior; older PLANS notes incorrectly describe a universal calendar-month reset.

SMS package defaults: 20/UGX1,000; 50/2,500; 100/4,500; 250/10,000; 500/19,000. No third-party ad provider is active; optional small Free dashboard sponsor spaces exist. Paid plans are ad-free.

- Cloudflare free Worker `nyumba-rent`; assets from `dist`; private R2 binding `DOCUMENTS_R2`; 5 MiB maximum private upload. Legacy database-stored documents remain compatible.
- Brevo SMTP configured for verification/recovery; owner reported password reset working on phone. Inspect live configuration without printing values.
- EgoSMS adapter and protected credentials configured, sender EgoSMS. The owner confirmed successful SMS delivery on 10 November 2026; no additional SMS was sent during the final interface cleanup. Earlier sample requests had unknown/pending outcomes, and a redirect-mode defect was corrected. Never retry uncertain sends blindly or equate API acceptance with delivery. No supplier wallet purchase or automatic revenue split exists.
- Backblaze B2 encrypted independent backups configured; verify current success and restore evidence rather than relying on historical readiness. Backup storage guard is 8 GiB. Cloud schedules include 22:00 UTC backup (01:00 Kampala) and 05:00 UTC processing; inspect worker implementation before edits.
- Sentry EU organization https://davis-francis.sentry.io/, web/backend projects; uptime `/api/ready`, error privacy allowlist and completed-backup check-ins. No source-map upload token configured. Sponsored Team offer expires 9 November 2027, scheduled downgrade; no paid usage authorized.
- Name.com registration for nyumba.dev: first year free; renewal 10 November 2027, last displayed USD22.99/year, auto-renew off. Cloudflare nameservers anahi.ns.cloudflare.com and sage.ns.cloudflare.com. See DOMAIN.md.
- BrowserStack student web Live/Automate benefits verified through 10 November 2027. Native App Live/App Automate are separate limited trials. No BrowserStack phone/browser acceptance run was completed in this handover.

## Current Android release and visual contract

Current public APK: `public/downloads/nyumba-android-v0.8.0.apk`, version 0.8.0/code 9. SHA256 `bb4e94fa27f5dc2b76f8ed907ad252a056c34540f471869cb82064fb19861041`. User reported 0.7 normal operation; do not extrapolate full 0.8 hardware acceptance.

The current app renders the same responsive website and receives compatible UI updates online. No separate mobile design or Expo export is needed for current WebView screens. Native changes require a new APK with the existing private signing identity. Preserve old downloads and origin support. Printing, file picking, encrypted offline backup and sharing need physical-device acceptance for changed native behavior.

Theme: existing teal/soft neutral surfaces, DM Sans body, Manrope headings, consistent text/card colors and spacing. Receipts remain English even in Luganda UI. Recent website FAQ cleanup added a useful workspace panel and reduced horizontal gap. Avoid placeholder/test-looking public copy, while keeping honest feature-unavailability messages.

## Latest unfinished task: pawaPay live billing

Owner requested live pawaPay payments for Nyumba subscriptions and SMS packages. Tenant rent remains external/manual. No pawaPay adapter, live merchant approval or protected token is configured. Only repository investigation and onboarding enquiry preparation were done; no implementation files changed.

pawaPay terms include sole proprietors but exact Ugandan URSB/KYB requirements were not confirmed. Owner has not confirmed business registration. A general-contact enquiry asks about individual/sole-proprietor eligibility, URSB/URA/identity/settlement documents, SaaS eligibility, fees and settlement timelines. Owner reported one prior submission, but the later rewritten submission was NOT confirmed: the form repeatedly rejected its phone field. Do not claim a reply or successful later submission. The owner authorized enquiry contact number +256765636692; do not confuse it with a tenant number.

Integration seam: `createApp(..., {billingProvider})`; Billing expects provider `name`, public `methods`, `createCheckout({id,amount,currency,idempotencyKey,expires_at})`, `verifyNotification(rawBody,headers)`. Notification returns canonical `{event_id,transaction_id,checkout_id,status,amount,currency}` through `/api/webhooks/billing`. Inspect current implementation/tests before extending the contract. Cloud Worker must inject the adapter too; configuring only Node would leave production disconnected.

Next work: confirm merchant eligibility, obtain sandbox access privately, read current official Merchant API v2 docs, implement sandbox adapter/status reconciliation/authenticated callbacks and test all money transitions. Then obtain live approval and securely configure separate live credentials before explicit live acceptance. Verify amount/currency/reference server-to-server; handle duplicate/late/unknown callbacks, timeout after remote submission, reservation expiry and refund/revocation correctly. Browser redirects never prove payment. Do not implement automatic EgoSMS top-ups/split payouts without a supported supplier agreement/API and separate authorization.

## Development, verification and deployment

Use Node.js 24. From repository root:

```sh
npm ci
npm test
npm run build
npm run start:local
```

Local built preview is http://127.0.0.1:4173. `npm run dev` starts the development backend. Never copy production records into fixtures. Tests use Node's built-in runner and isolated data; meaningful regressions cover ledgers, auth/isolation, offline, providers and PDFs.

For authorized releases, finish build before `npx wrangler deploy`. Review exact changes/configuration first and retain existing bindings/secrets. `npm run check:hosted` performs read-only configured-host checks. `npm run check:production` applies to the alternative Node service, not as a replacement for cloud runtime acceptance. `node scripts/test-cloud.mjs` and Android policy tests should be reviewed for relevant changes. CI `.github/workflows/validate.yml` is manually triggered; it does not automatically deploy.

`wrangler.jsonc` must remain strict JSON because hosted checks parse it directly. Avoid a formatter that introduces JSONC syntax. Windows Python edits must explicitly use UTF-8. Never stage unrelated `outputs/`; `work/` diagnostics are ignored. Avoid printing protected environment files.

Last full regression evidence: 144 tests passed during domain release; later FAQ-only changes passed build/live interface checks. Latest source before this handover: c56a29b; deployed Worker f5e59c0e-977e-42f2-aae7-224a5bdfb09f. These are historical baselines, not a claim that a new checkout has been tested. Re-run appropriate checks after actual changes.

## Start a Copilot session

Sign into GitHub Copilot with the account that can access this private repository. In an IDE open this repository; on GitHub Copilot Chat attach/select this repository. Verify `.github/copilot-instructions.md` appears in references. These files supply context; they do not transfer this chat's memory, activate a Copilot Pro subscription or provide deployment credentials.

Suggested first request: Read .github/copilot-instructions.md and docs/DEVELOPER-HANDOVER.md. Inspect the current source and recent commits. Summarize the pawaPay billing integration seam and missing merchant setup, then continue sandbox implementation with regression tests while leaving live collection disabled until approval. Preserve manual tenant rent and existing production data.

For deeper background read DOMAIN.md, MONITORING.md, OFFLINE.md, TENANT-RULES.md, TENANT-ACCESS.md, ADMINISTRATION.md, OPERATIONS.md and EGOSMS-SETUP.md. Older HANDOFF.md, RELEASE-STATUS.md, README statements and Android notes contain historical sections; this document identifies current baselines but does not replace source verification.
