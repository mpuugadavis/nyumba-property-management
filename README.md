# Nyumba

**Developers and GitHub Copilot:** start with [the current development handover](docs/DEVELOPER-HANDOVER.md) and [.github/copilot-instructions.md](.github/copilot-instructions.md). Older sections below contain historical setup/release information; the handover identifies current production, Android, storage and provider status.

Latest checks: [10 November final validation](docs/FINAL-VALIDATION-2026-11-10.md), including BrowserStack public-interface results and remaining payment, SMS and hardware acceptance.

Final published cleanup: [interface release](docs/FINAL-INTERFACE-RELEASE.md). All 146 tests and the live release checks passed; SMS delivery was confirmed by the owner. Development is paused following this release. Live subscription/SMS-package payment collection remains pending merchant integration.

Final follow-up: [tenant name sign-in](docs/TENANT-ACCESS.md) is live. Activated tenants use their full name and password, with recorded phone number or account reference available for duplicate names. All 147 tests and live release checks passed.

> Current sharing choice: WhatsApp receipts use manual device file sharing or PDF download/attachment. The automatic WhatsApp API sending endpoint is disabled, even when credentials are configured. Landlords select the recipient and press Send in WhatsApp. No API messaging charges are incurred by this workflow; normal data costs apply. Any Cloud API setup described below is historical and is not required.


**Your Properties. Your Peace of Mind.**

The public website now opens with a landing page and a direct Android download. Choose **Use Nyumba online** or open `/?view=login` to enter the account interface. The Android app continues opening directly to sign-in or its saved session. See [website and app download notes](docs/WEBSITE-LANDING.md).

Manual rent records and property management for Ugandan landlords. Nyumba does not collect, charge, transfer or reverse money. A landlord records rent already received outside the system.

Tenants can now choose **Tenant** on the same sign-in screen to activate private, read-only rent and receipt access using the one-use code on their first receipt. Landlords can replace lost codes after confirming their password. See [tenant access](docs/TENANT-ACCESS.md).

## Open locally

Requires Node.js 24. In the project directory:

```text
npm ci
npm run build
npm run start:local
```

Open http://127.0.0.1:4173 . The desktop **Start Nyumba.cmd** automates local setup/startup. Use `npm run dev` only for development. Local mode is restricted to this computer and uses built assets; it does not require a public domain or SMTP. Email recovery is explicitly unavailable until an email service is configured.

Create your own landlord account. Existing evaluation accounts and records are local runtime data and are never included in this repository. Keep one authoritative database; do not enter live rent in multiple separate copies.

## Workflows

- Register properties with numbered units and single/double room and family-house rates; assign tenants to rooms with monthly rent. Existing nonmonthly agreements retain manual period entry.
- Find a tenant by name; verify the matched property/room. New tenants must be registered and assigned a room first.
- Record amount already received and the actual date; calculate whole months upward and show any unpaid balance. First coverage starts on the payment date; returning tenants continue from their previous end. Earlier unpaid periods remain available for top-ups.
- Preview allocation and selected-period balance, including future covered rent. Nil appears only when that selected-period balance is zero. Surplus becomes advance credit that rolls forward.
- Retrieve immutable receipts with short new numbers and blank landlord signature/date spaces. Download A4/58mm/80mm PDFs, reprint or manually share the actual PDF through WhatsApp. Paid API messaging is disabled.
- Correct an erroneous manual record with a mandatory reason. The original receipt remains marked corrected; totals use its replacement. There is no payment reversal feature.
- Edit property/unit/tenant details, archive inactive properties, mark unoccupied units unavailable, end room assignments and set future effective rent changes.
- Filter daily/monthly/annual/property/tenant reports; download CSV/PDF statements. Cash uses actual payment dates; charge balances are current unpaid amounts for the filtered due dates.
- Manage profile/password, export data and use Brevo verification/recovery email. Choose Luganda/English and dark/light settings; receipts stay English. Private tenant documents use private SQLite-backed storage on the free hosted service, with a 1 GB shared allowance, 100 MB per landlord and 5 MB per file; the alternative Node service supports R2. In-app reminders and billing catch-up are idempotent.

## Android phone app

The current Android app is version 0.7.0 (code 8), built under [android-app](android-app/README.md). It opens the fixed hosted Nyumba website directly, using the exact shared frontend, fonts, colours, spacing, cards and mobile navigation. No website address is entered. Android 7+ and internet are required. The signed APK can update the existing app without uninstalling; sign in again with the same account. Website UI updates appear on the next fresh app launch. Native Android/hardware changes still require an APK. The older 0.6 React Native source is retained under mobile for existing clients.

## Verify

Run `npm run check:hosted` for read-only checks of the deployed service, private-route protection, email/storage configuration and recent verified backups. The latest review is in [PRODUCTION-REVIEW.md](docs/PRODUCTION-REVIEW.md).

```text
npm test
npm run build
npm audit --omit=dev
```

The test suite includes financial rollover/future partial rent, duplicate request keys, owner isolation, audited corrections, move-out/reassignment, rent changes, real PDF generation and encrypted online backup/restore. See [current release record](docs/RELEASE-STATUS.md) for measured results and external setup still required.

## Production candidate

The project includes a Node 24 production service, Dockerfile, HTTPS-origin/session hardening, built-asset-only serving, health checks, SMTP account verification/recovery, automatic billing and encrypted daily backups. Configure real hosting, persistent storage, an email service, backup key and off-device backup destination, then run:

```text
npm run check:production
npm start
```

Missing production settings deliberately block startup. `.env.example` contains names/examples only; use your host's secret settings and never commit real secrets. [Operations and restore guide](docs/OPERATIONS.md) covers backup, migration, rollback and release checks. The free Cloudflare deployment is live; see [free hosting](docs/FREE-HOSTING.md). The Node/Docker instructions above describe the alternative self-hosted service. No paid plan was activated.

AppDeploy's SDK identity/database contracts differ from this persistent Node/SQLite backend. This backend cannot be submitted unchanged to AppDeploy. A hosted integration must be implemented and tested if AppDeploy is the required host. The Docker candidate is a single-writer persistent service, not a horizontally scaled database architecture.

## Source and privacy

Runtime data, backup keys, encrypted backups, credentials, node_modules and build outputs are ignored. Founder-owned source: https://github.com/mpuugadavis/nyumba-property-management (private).

Private ID uploads, WhatsApp PDF delivery and Brevo email are implemented but require provider configuration and live acceptance checks. See [provider setup](docs/INTEGRATIONS.md) and [feature/technology summary](docs/FEATURE-UPDATE.md). Some longer UI prose remains English and needs translation/native Luganda review. Native Android is now built; physical phone acceptance, physically verified Bluetooth printing and reliable offline writes remain outstanding. The manifest supports online installation conveniences only. Off-device recovery, privacy/legal review and actual-host acceptance still require real configuration and evidence.

Historical planning and the initial audit remain in docs for traceability; the current release record supersedes their earlier implementation statuses.
