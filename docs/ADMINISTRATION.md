# Nyumba administration

The administrator account opens a dedicated workspace using the same Nyumba interface. It cannot manage its own properties, tenants, rent receipts or deposits. The configured verified owner identity is persisted by account ID, so changing the verified email does not grant or remove roles accidentally. Other landlords and tenants cannot use administrator APIs.

## Verification and recovery

An 8-digit email code grants administrator access for 30 minutes and is bound to the current sign-in session. Codes expire after 10 minutes and permit five attempts. Offline recovery codes require the administrator password, work once and can be downloaded only when generated. A new administrator email must be verified before replacing the existing address; the change revokes sign-in sessions.

## Daily controls

- View aggregate landlord, property, tenant-record, receipt and document-storage totals, recent administrator events, hourly request/error counts and response times.
- Search and page through the landlord directory. Suspend, reactivate or force sign-out with a current password and reason. These actions preserve all financial and tenant records. Reactivated landlords sign in again and continue from saved rent periods.
- Track landlord plans, unit allowances, subscription dates, grace periods and fees received outside Nyumba. Expiry is informational and does not automatically suspend an account or delete records.
- Review backup status, the last successful backup and recovery verification, and request a manual backup with the administrator password. A verification older than 36 hours is marked overdue. Failed backups are reported separately from previous successes.

Private document storage is 1 GB shared, 100 MB per landlord and 5 MB per file, with bounded file and upload counts. The dashboard displays usage and warnings. It does not provide other landlords' identity documents, receipt contents, password hashes, account impersonation or arbitrary role assignment.

## Backups and monitoring

Scheduled encrypted backups run at 01:00 Uganda time to the private independent B2 bucket. Consistent snapshots include account and ledger data, receipt snapshots, audit history and document bytes. Downloaded backup chunks are decrypted and verified separately before a successful result is recorded. Active sessions and one-use invitations are excluded from recovery snapshots. The obsolete test-data reset mechanism has been removed from production code.

Metrics aggregate application API requests without request bodies, email addresses, reset codes or private document contents. They exclude network delay, edge assets and failures before the application. Failed tenant sign-ins are included alongside landlord sign-ins. Independent external availability alerts are not configured.

The recovery-key copy on this computer is Windows-profile protected. Keeping a portable, separately protected copy remains an owner operation; do not rely on this computer and the hosting account as the only places holding the key. See PRODUCTION-REVIEW.md and DAILY-USE-RELEASE.md for verification evidence and remaining operational acceptance.
