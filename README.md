# Nyumba

> Current sharing choice: WhatsApp receipts use manual device file sharing or PDF download/attachment. The automatic WhatsApp API sending endpoint is disabled, even when credentials are configured. Landlords select the recipient and press Send in WhatsApp. No API messaging charges are incurred by this workflow; normal data costs apply. Any Cloud API setup described below is historical and is not required.


**Your Properties. Your Peace of Mind.**

Manual rent records and property management for Ugandan landlords. Nyumba does not collect, charge, transfer or reverse money. A landlord records rent already received outside the system.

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

- Register properties with numbered units and single/double room rates; assign tenants to rooms with monthly rent. Existing nonmonthly agreements retain manual period entry.
- Find a tenant by name; verify the matched property/room. New tenants must be registered and assigned a room first.
- Record amount already received and the actual date; calculate whole months upward and show any unpaid balance. First coverage starts on the payment date; returning tenants continue from their previous end. Earlier unpaid periods remain available for top-ups.
- Preview allocation and selected-period balance, including future covered rent. Nil appears only when that selected-period balance is zero. Surplus becomes advance credit that rolls forward.
- Retrieve immutable receipts with short new numbers and blank landlord signature/date spaces. Download A4/58mm/80mm PDFs, reprint or send the actual PDF through configured Meta WhatsApp services; confirmed delivery requires a signed status webhook.
- Correct an erroneous manual record with a mandatory reason. The original receipt remains marked corrected; totals use its replacement. There is no payment reversal feature.
- Edit property/unit/tenant details, archive inactive properties, mark unoccupied units unavailable, end room assignments and set future effective rent changes.
- Filter daily/monthly/annual/property/tenant reports; download CSV/PDF statements. Cash uses actual payment dates; charge balances are current unpaid amounts for the filtered due dates.
- Manage profile/password, export data and use Brevo verification/recovery email. Choose Luganda/English and dark/light settings; receipts stay English. Private tenant documents use configured R2 storage. In-app reminders and billing catch-up are idempotent.

## Android phone app

The signed Android APK is built from [android-app](android-app/README.md). It connects to a hosted HTTPS Nyumba backend through a native Android client, with a server setup screen and native PDF sharing/document pickers. Android 8.0 or newer is required. The APK has been compiled and signature-verified; phone and live-host acceptance remain pending. It does not contain a database or provider credentials and does not provide offline financial writes.

## Verify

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

Missing production settings deliberately block startup. `.env.example` contains names/examples only; use your host's secret settings and never commit real secrets. [Operations and restore guide](docs/OPERATIONS.md) covers backup, migration, rollback and release checks. No deployment or paid provider activation has occurred.

AppDeploy's SDK identity/database contracts differ from this persistent Node/SQLite backend. This backend cannot be submitted unchanged to AppDeploy. A hosted integration must be implemented and tested if AppDeploy is the required host. The Docker candidate is a single-writer persistent service, not a horizontally scaled database architecture.

## Source and privacy

Runtime data, backup keys, encrypted backups, credentials, node_modules and build outputs are ignored. Founder-owned source: https://github.com/mpuugadavis/nyumba-property-management (private).

Private ID uploads, WhatsApp PDF delivery and Brevo email are implemented but require provider configuration and live acceptance checks. See [provider setup](docs/INTEGRATIONS.md) and [feature/technology summary](docs/FEATURE-UPDATE.md). Some longer UI prose remains English and needs translation/native Luganda review. Native Android, physically verified Bluetooth printing and reliable offline writes remain outside this release. The manifest supports online installation conveniences only. Off-device recovery, privacy/legal review and actual-host acceptance still require real configuration and evidence.

Historical planning and the initial audit remain in docs for traceability; the current release record supersedes their earlier implementation statuses.
