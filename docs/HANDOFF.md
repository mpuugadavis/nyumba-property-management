# Nyumba handoff — 30 October 2026

> Historical local handoff. For current production and GitHub Copilot development, read [DEVELOPER-HANDOVER.md](DEVELOPER-HANDOVER.md). The deployment, Android and provider status below is from 30 October and is not current.

## Open the system

Open the **Nyumba** folder on your Windows Desktop, then double-click **Start Nyumba.cmd**. Keep its server window running while using the app. The address is http://127.0.0.1:4173 . The desktop launcher was executed successfully during this handoff.

The desktop copy contains the source repository, installed dependencies, built app, local records and encrypted backups. Three existing manual rent records and their receipts were preserved in a consistent SQLite snapshot. Existing sign-in details were retained. Use the desktop copy as the authoritative local copy from now on; do not enter records in a second development database.

## Your GitHub repository

https://github.com/mpuugadavis/nyumba-property-management

It is private and owned by mpuugadavis. The completed source was pushed and the remote commit verified. Databases, local backup keys, backups, credentials, installed packages and generated builds were excluded from Git. A manually triggered validation workflow is included; no automatic paid service or public hosting deployment was activated.

## What was checked

- 36 automated tests pass after the feature update. See FEATURE-UPDATE.md for monthly calculations, unit numbering, settings and the full technology summary.
- TypeScript/Vite build passes.
- Production-dependency audit reports no known vulnerabilities at this check.
- Financial fixes cover future-period balances, advance credit, schedule alignment, month-boundary billing and audited corrections.
- Security/recovery tests cover owner isolation, private-file denial, production sessions, account verification/recovery logic, encrypted online backup and restore.
- Real A4/58mm/80mm PDFs were generated, rendered and visually inspected, including blank handwritten landlord signature/date spaces.
- Browser reviewed the upgraded dashboard, filtered reports and account settings.
- Desktop launcher, preserved records, encrypted backup creation, app page and private-file denial verified.

## External setup still needed before public launch

Actual HTTPS domain/host, persistent production storage, authorised SMTP sender/credentials, separately protected backup key, off-device backup destination, real-host restore/monitoring tests and the operator's privacy/legal/registration review. The production preflight deliberately fails when these are absent. No production deployment was performed.

The supplied Docker/Node service is a single-writer persistent SQLite deployment candidate. It is not an AppDeploy SDK backend and cannot be submitted unchanged to AppDeploy. AppDeploy-specific hosted identity/persistence integration and testing remain necessary if that host is required.

Private ID uploads (R2), actual WhatsApp PDF attachments and Brevo email are implemented with test transports but require your provider credentials and live acceptance checks. See INTEGRATIONS.md. Native Android, reliable offline financial writes and physically verified Bluetooth printing remain outside this release. See RELEASE-STATUS.md and OPERATIONS.md for operating steps.
