# SMS runtime correction — 7 November 2026

The first controlled sample exposed a platform-specific defect: the adapter used
Fetch `redirect: error`, which Cloudflare workerd rejects while constructing the
request, before contacting the supplier. Both SendSms and Balance now use manual
redirect handling and never forward credentials to redirect destinations. Added
a landlord connection check that exposes only safe diagnostic categories, not the
shared supplier balance. A bounded, audited correction releases only the known
pre-fix sample reservations on 7 November before SMS_BLOCKED_SAMPLE_CUTOFF; later
unknown outcomes and ordinary reminders remain untouched. No automatic SMS retry
is performed. Explicit HTTP 400 API rejections are also classified as failed.

# Administrator SMS capacity and margins — 6 November 2026

Added a verified-admin-only SMS demand panel, adjustable cost estimates, 20%
capacity buffer, retained purchased-credit commitments, package/verified-sales
margin estimates and a bounded/cached EgoSMS Balance API inquiry. Reused existing
provider secrets, credit/subscription ledgers and administrator verification.
All 22 focused provider/billing/admin tests passed. Customer collections,
automatic supplier purchases and payouts remain disconnected: the owner has no
merchant account/reseller agreement and public provider docs do not establish an
automatic top-up/split-payment API. No money transfer or SMS test was performed.

# SMS packages and billing-cycle balances — 6 November 2026

Reused existing billing, verified-payment, SMS, subscription and audit components.
Added the five requested top-up packages, shared dashboard/billing balance cards,
usage progress, low/empty warnings, billing-anniversary reset windows, accepted
versus reserved usage, multipart segment accounting and credit transaction history.
Purchased credits never expire; unconfirmed sends remain reserved. Additive tables
preserve legacy SMS rows. A one-time migration seeds packages when an older saved
configuration is empty. Existing EgoSMS credentials are unchanged. Online payment
purchases remain explicitly unavailable; no simulated successful purchase or real
SMS was made. All 21 focused billing/SMS/plan tests and the production build passed.
Live provider balance and actual handset delivery still require a controlled test.

# EgoSMS reminders — published 6 November 2026

Published source `f80c66a` with a server-only EgoSMS adapter, personalized tenant
names, one-segment Ugandan reminders, bounded timeouts/responses and explicit
acceptance/rejection/uncertain-send handling. All 132 tests and the production
build passed. All 11 hosted checks passed after publication; live frontend,
Android download and offline assets match the tested build. Sender settings were
published in Worker `e4871363-1ead-4ed0-89ce-916236ed8a13` with `EgoSMS`, live
environment and sending enabled subject to both required secrets being present.
Both API credentials were subsequently verified present as encrypted secrets in
active Worker `33fc314f-f6b3-419e-9ef4-38d3b10ed9db`; the live provider, sender and
enable settings were verified together after the dashboard update. All 11 hosted
checks passed again. No real SMS has been sent. Credential acceptance, provider
balance and a controlled handset test remain unverified; API acceptance is not
handset delivery. No automatic delivery
webhook, scheduled reminders, paid plan or SMS package activation was added.
See EGOSMS-SETUP.md for configuration and operating safeguards.

# Monthly rent collections — published 6 November 2026

Reports now provides a calendar-month selector and a prominent actual-rent-collected total, valid receipt count and distinct units with collections. Cash follows its received date, including advances; deposits, vacant-unit estimates and corrected originals are excluded. Current occupancy is explicitly separate from historical collection dates. Property/tenant filters and PDF/CSV exports remain available. All 126 tests and the production build pass. Source `dbe25ed`, Worker `24772fb9-d950-4286-afa7-59ab5859446a`. See MONTHLY-COLLECTIONS.md. No production financial entries were created or changed.

# Shared interface cleanup — published 6 November 2026

Cleaned landlord, tenant and administrator interfaces while retaining the existing brand and shared Android renderer. Corrected tenant-grid gaps, improved forms/cards/text contrast and phone layouts, simplified page headings and repeated actions, organized administrator section navigation, corrected offline-plan wording and kept the receipt watermark on one line. Source `e393b04`, Worker `ef2bb349-d3e5-47a8-bbab-2e26f4c8f43c`. The full suite passed 125 tests; seven final focused tests, production build and Cloud packaging passed. All 11 hosted checks and live frontend/APK/offline file comparisons passed. See VISUAL-REVIEW-2026-11-06.md for reviewed screens, limits and evidence, and READINESS-REVIEW-2026-11-06.md for remaining operational work. No new APK, paid service or customer-data change.

# Plans, Billing and founding Lifetime — published 4 November 2026

Implemented the dedicated landlord Plans & Billing page, backend prices/entitlements for Free/Plus/Pro/Lifetime, transactional first-100 founding reservations, owner-bound checkout identities, verified-provider notification interfaces, separate purchase receipts/history, monthly and purchased SMS balances, protected paid tenant portal/offline access and optional dashboard-only sponsor content. Additive schema migration 3 and archive columns preserve existing rent/tenant data. Reused authentication, offline sync, admin verification, styling and native Android 0.8 download support; no dependencies were added. All 125 automated tests and 49 Android compatibility checks passed, as did the production build and Cloudflare dry-run packaging. Desktop and phone-width layout review completed using synthetic records.

Published after the user's explicit approval. Source commit `35c7a90` is on GitHub main; Cloudflare Worker version `d2a22f01-8794-4a0e-96de-571377cdc46c` is live. All 11 hosted checks passed, including recent verified backup. Live pricing, four-package catalog, protected billing routes, deployed interface hash, offline assets and Android 0.8 download hash were verified without creating customer checkouts. All 100 founding licenses remain available. No real payment or SMS was sent. Live billing and SMS adapters/credentials are still missing; checkout previews are isolated from real licenses/credits and production test-result actions are disabled. Standard Lifetime pricing and SMS top-up pricing remain unset. See PLANS.md for integration contracts, operating rules and test instructions.

# Plus/Pro offline entry and sync — 4 November 2026

Published source commit `4c74495` to the existing private GitHub repository and Cloudflare Worker version `bbcb0a6f-e906-4ef1-ba99-de132da297e7`. All 11 hosted checks passed after the automatic encrypted backup completed recovery verification. Live JavaScript, offline worker, local font and Android 0.8 download were checked against the tested build; the private offline API rejects unauthenticated access. Physical-phone acceptance remains outstanding.

Added an opt-in encrypted device workspace for properties, rooms, tenant assignments, rent received and deposit entries. Public shell/local fonts are cached for offline launch. Ordered owner-scoped commands sync idempotently, pause on changed financial/room context and retain pending entries on errors. Official receipts are issued after server acceptance. Device passphrases, encrypted backup/restore and stale-tab revision checks protect pending data. Free accounts cannot bootstrap or create offline sync records. Android 0.8 (code 9) adds encrypted backup saving and JSON/CSV picking with the existing signing identity. All 114 automated tests and 46 Android policy checks pass; the production build and signed APK verify successfully. See OFFLINE.md for setup, operating boundaries and physical-phone acceptance steps.

# Nyumba Free, Plus and Pro — 4 November 2026

Added server-enforced unit allowances: Free 5, Plus 100, Pro no upper plan limit. Settings, administrator subscription controls and the public landing page show the new plans with paid pricing to be announced. Full records/receipt access is retained on expiry; only additional unit creation is blocked over the effective allowance. Small advertising placements are reserved for Free accounts but remain inactive pending a provider. No payment collection was added. All 106 tests pass and the production build succeeds. See PLANS.md for enforcement, migration and advertising scope.

# Batch and deposit deletion — 3 November 2026

Added import batch history with tenant review and atomic Delete batch, plus reason-confirmed deposit entry deletion. Batch deletion follows tenant archival and three-month portal retention, preserving financial history. Deposit removals retain original entries, exclude them from held totals and prevent negative balances. Owner checks, confirmation, audit history and safe duplicate retries apply. See DEPOSITS-IMPORT-SUBSCRIPTIONS.md.

# Immediate tenant deletion and portal retention — 3 November 2026

Deleting a tenant from the active list now ends current assignments and cancels same-day/future bookings atomically, making the units reusable immediately. Saved cash, receipts, deposits, original booking dates and audit history remain. Cancelled bookings cannot receive new rent or generate charges. Restoring a tenant does not reopen those assignments. Tenant portal sessions and new sign-ins remain available until Uganda midnight three calendar months after deletion, then expire. Email-code-confirmed personal-detail removal still revokes access immediately. Previously archived records are not assigned a new retention period retrospectively.

All 101 tests and the production build pass, including HTTP deletion, room reuse, immutable receipts, future booking cancellation, saved-session continuity, login before expiry and denial at the exact cutoff. No live customer data was changed during verification.

# Move-out date guidance — 3 November 2026

Move-out forms now default to a valid date bounded by the move-in and any already scheduled end date, show the existing end date, offer a suggested-date shortcut and prevent later dates through the date picker. The server keeps its protection against extending a closed assignment and returns clearer wording. Early move-out still permits tenant archival and preserves financial history. All 100 tests and the production build pass, including scheduled move-out followed by early termination and archival.

# Commercial houses and password visibility — 3 November 2026

Added a separate commercial-house monthly rate to property creation/editing, including mixed-use properties. Commercial houses can be selected for individual units and numbered batches, which inherit the property's commercial rate. Commercial-only property creation uses that rate for its initial units. Existing units and tenancy agreements retain their rates. Password inputs now offer an accessible show/hide icon across landlord, tenant, recovery and administrator forms. All 99 tests and the production build pass; synthetic browser checks verified password visibility and the mixed-use rate field. No live business records were changed during testing.

# Website-only landing and APK download — 2 November 2026

Added a responsive public landing page in Nyumba's existing visual theme, created with MagicPath and a generated Ugandan community image. It summarizes the product and serves the verified signed Android 0.7 APK directly. Native Android, account-entry links and recovery links bypass the landing page. The production build and 98 tests pass. See WEBSITE-LANDING.md for routing, public binary verification, design provenance and asset details.

Published source `03d8919` to the existing free Cloudflare service, Worker version `55de22d6-e3fa-4bac-9b52-25d315531795`. All 11 hosted checks passed afterward. The deployed frontend, public APK and community image match the verified local build and hashes. No business records were changed.

# Deposits, opening balances/import and subscription tracking — 2 November 2026

Added a separate deposit ledger, preview-and-confirm monthly tenant CSV import with opening arrears/deposits, opening arrears settlement receipts, and administrator subscription/fee tracking. No payment collection is introduced. Expired subscriptions retain access and records; allowances are tracked rather than enforced. All 89 tests and the production build pass. Synthetic browser checks verified import confirmation, deposit totals and manual subscription recording. See DEPOSITS-IMPORT-SUBSCRIPTIONS.md for usage and limits.

# Daily-use release — 2 November 2026

Expanded administrator account controls, increased private-document capacity, encrypted independent B2 backups and verified test-business-data cleanup are deployed. First hosted backup verification and cleanup completed successfully. See DAILY-USE-RELEASE.md for evidence, recovery-key handling, schedule and remaining physical/operational checks.

# Administrator dashboard — 1 November 2026

Deployed a read-only Administration tab using the existing website design and Android's shared interface. The verified owner account is the only configured administrator; access additionally requires a session-bound, one-time email code. It shows aggregate landlord/usage counts, readiness, application API performance and administrator audit activity. Backup setup remains explicitly pending. All 62 tests pass, production build passes, and a synthetic browser walkthrough verified the code flow and appearance. See ADMINISTRATION.md. Worker version: `a353d7c7-95eb-454b-83b6-6e6259cd194f`.

# Hosted readiness — 1 November 2026

The owner confirmed Android 0.7 and password reset work on their phone. Launch sizing is 100 landlords; tenants are managed records and do not sign in. Fixed the Cloudflare readiness probe to validate its deployed asset binding and Durable Object; live verification returned HTTP 200 with both checks true. All 60 tests and the production build pass. Independent backup setup and recovery verification remain open; see DAILY-USE-READINESS.md. Earlier release notes below retain their original test-time limitations.

# Android 0.7.0 — exact shared website interface

The Android renderer now uses the actual hosted website, not a second native UI implementation. The wrapper has no extra header, bottom navigation, design tokens, screen layouts or address-entry screen. The production origin is fixed. The website code and styling are unchanged. The signed upgrade retains package ug.nyumba.mobile and the existing signing identity, with version code 8 and minimum Android 7. It supports authenticated file downloads, system document picking, native receipt PDF sharing and PDF printing through Android services. Website changes arrive at fresh launch; native integration changes require APK upgrades. Current checks: 56 regression tests, 46 Android URL-policy checks, Java/native APK build/alignment/signatures, old/new certificate continuity, and phone-width browser review. No physical Android or printer was available for acceptance testing. See ../android-app/README.md.

# Property controls — online update, 31 October 2026

Property cards now provide password-confirmed deletion. This removes a property from the active list and occupancy while retaining owner-scoped historical records, receipts and reports. Current and future room assignments block deletion. Password attempts are rate-limited and passwords are never written to the audit trail. Numbered-unit creation supports explicit first/last references and a count, for example 10 units from S001 to S010. Existing properties can receive additional ranges with a chosen room/house type and monthly rate; duplicates and mismatched counts are rejected atomically. All 56 tests passed. Website build and native TypeScript checks passed; synthetic browser checks confirmed password rejection and range creation. This release uses the existing Android 0.6 native runtime and signed online update channel; no new APK is required. Physical-phone update acceptance is pending.

# Release 0.6.0 — online updates

Android version 0.6.0 (code 7) adds a signed self-hosted Expo Updates client, exact native-runtime matching, background checks, next-launch application, embedded fallback and Settings checks. The public update manifest and immutable hashed assets are served by the existing free Cloudflare Worker. No paid EAS subscription is used. All 51 automated tests pass; physical-phone update acceptance remains pending. See ANDROID-UPDATES.md.

# Release 0.5.0 — 31 October 2026

Android version 0.5.0 (code 6) uses the hosted Nyumba service and opens directly to login. The website and app use the website colour tokens and bundled DM Sans / Manrope fonts.

Cash recording calculates coverage from the monthly rental rate, continuing a returning tenant's previous end date. Registration with a room opens cash recording immediately. Outstanding rent is shown as a tenant count with separate filters and sorting. Properties include full family houses. Early move-out frees a unit while preserving cash records and original receipts.

Estate names are captured at signup and editable in profile. New receipt snapshots use the estate header; historical receipts retain their original details. Receipts have professional English wording, amount in words, coverage dates, balance/Nil and signature space.

Printer setup supports A4, 58 mm and 80 mm through standard print services and PDF sharing to compatible printer apps. Brand-specific drivers are supplied by the printer manufacturer. No physical printer was connected for acceptance testing.

Validation: 47 automated tests passed, web production build passed, Android release build and APK signatures verified. Synthetic browser checks covered registration, cash calculations, house vacancy, receipt layout and balance filters. Physical Android installation, printer output and WhatsApp sending remain device acceptance checks. No real tenant financial records were changed during testing.

Hosting stays on the existing free Cloudflare service. No paid messaging API is used. Internet access is required for shared records.
# Final functional review — 2 November 2026

Completed secret-free business exports, administrator session-expiry handling, scheduled-rate rent calculation/receipt display, calendar-aligned suggestions, current-rent display and unambiguous save confirmations after refresh failures. All 96 tests pass, the production build succeeds and the production dependency audit reports zero known vulnerabilities. Browser and PDF review used isolated synthetic records. See FINAL-FUNCTIONAL-REVIEW.md for scope and operating boundaries.

Deployed Worker `7bd62d90-b685-4c9b-8c2f-8669639db22f`, source `e42fb02`. All 11 hosted checks passed afterward and the deployed frontend asset matched the final build.

# Production wording and consistency review — 2 November 2026

Removed obsolete development and disabled-build notices from the interface, retired the test-data reset mechanism and demo-review endpoint, corrected sign-in and deleted-tenant filtering behaviour, added verification-email recovery and registration password confirmation, improved backup-overdue reporting, corrected multipage receipt typography and refreshed current operating documentation. The final build and 94 tests pass; the production dependency audit has no known vulnerabilities. Review used isolated synthetic records and preserved live data. See PRODUCTION-REVIEW.md for evidence, the read-only hosted check and the remaining recovery-key/hardware operating requirements.

# Tenant continuity and profile refinement — 2 November 2026

Tenant sessions now follow continuing tenancies instead of a fixed 30-day server timer. Existing unexpired sessions are upgraded once. Cookies renew on authenticated requests; ending the last tenancy revokes access while preserving records, and scheduled move-out is enforced at Uganda midnight. A second continuing room assignment preserves access. New assignments cannot revive an already expired session. The dashboard now includes the tenant's full name, phone, estate, landlord and account reference in a read-only profile. Rent coverage expiry does not revoke access.

All 91 tests and the production build passed, including simulated access beyond 30 days, legacy-session upgrade, multiple assignments, scheduled move-out boundaries, direct HTTP move-out revocation and private profile fields. Synthetic desktop browser inspection confirmed the profile card and a 390 px layout check found no horizontal overflow. The cookie storage limits and recovery exceptions are documented in TENANT-ACCESS.md.

# Tenant access release — 2 November 2026

Published source `99bc460` to the existing free Cloudflare service, Worker version `b521e1ca-5ec7-48d4-a761-c38c929f7460`. Tenants now have separate read-only accounts, one-use setup codes on first receipts, password creation, 30-day protected sessions, and landlord-password-confirmed replacement codes. Original receipt snapshots never contain the raw setup code. Website and Android 0.7 share this hosted interface. The earlier landlord-only policy below is superseded by this requested tenant access feature.

All 91 tests and the production build passed, including tenant/receipt ownership denial and one-page first-receipt output for A4, 58 mm and 80 mm paper. Synthetic browser testing confirmed tenant login, private history and persistence after reload, with no horizontal overflow at a 390 px viewport. Live health/readiness returned HTTP 200, deployed assets matched the build, and unauthenticated tenant history returned HTTP 401. No synthetic business data was uploaded to production. See TENANT-ACCESS.md for setup, recovery and backup behavior.

