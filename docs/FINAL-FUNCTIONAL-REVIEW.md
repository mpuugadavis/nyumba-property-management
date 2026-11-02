# Final functional review — 2 November 2026

Published source `e42fb02` as Cloudflare Worker `7bd62d90-b685-4c9b-8c2f-8669639db22f`. All 11 post-deployment hosted checks passed; the live interface serves the verified `index-C0Pp8C0f.js` build. No synthetic accounts or financial records were uploaded.

This release preserves saved accounts, tenant data, financial records, original receipts and audit history. Verification writes used isolated in-memory databases and synthetic accounts, with no real emails or messages sent.

## Corrections

- Account data exports now use an explicit business-table allowlist. Tenant account references and activation dates remain available, but tenant password hashes, sign-in sessions, invitation codes, administrative recovery material, pending import data and future unreviewed tables cannot be included automatically. Private document exports contain descriptive metadata rather than storage object keys. This does not change encrypted disaster-recovery backups, which must retain account credentials for restoration.
- An expired administrator sign-in returns to the normal sign-in screen; an expired verification step returns to verification. Session messages mention a pending rent record only when one actually exists.
- Automatic coverage now totals the applicable rent month by month, including scheduled increases or decreases. For example, UGX 180,000 covers two months when the first month is UGX 60,000 and the next is UGX 120,000. UGX 150,000 covers those same two months with a UGX 30,000 balance. Constant monthly rates keep the existing round-up rule. Both previews and new receipt snapshots show grouped rate changes; existing snapshots remain untouched.
- Date suggestions preserve the original month-end anchor through leap February. Deposit and opening-arrears date errors now include valid date suggestions where available. Tenant cards and rent-change forms show the currently effective rent rather than an outdated starting rate.
- Confirmed deposit, import, opening-arrears and subscription writes remain visibly successful even if the subsequent list refresh fails. Partial arrears payments are labelled as cash recorded rather than implying all arrears have been settled. Recovery text and several count labels were corrected.

## Verification

- All 96 automated tests pass, including owner isolation, restricted tenant access, tenancy-bound sessions, archival/personal-removal controls, administrator verification/recovery, suspended-account continuity, manual cash arithmetic, deposits, imports, subscriptions, idempotent rent replay and encrypted-backup restoration.
- New checks cover secret-free business exports, unknown-table exclusion, scheduled rent increases/decreases, partial balances, untrusted rate-metadata rejection, leap-year calendar anchors and variable-rate first receipts with real-length website/setup details.
- The production build passes. The current production dependency audit reports zero known vulnerabilities.
- Synthetic browser review confirmed landlord-only and administrator-only workspaces, displayed rate changes on a receipt, administrator verification and automatic return to sign-in after forced session expiry. No live session or account was expired during testing.
- PDF review confirmed readable A4, 58 mm and 80 mm output. A normal first receipt containing two applicable rates and tenant setup instructions fits a single page in each format. Long notes can legitimately continue onto additional pages.
- `npm run check:hosted` checks the deployed database/assets, email and storage configuration, recent verified backup and unauthorized access denial without inspecting customer records or sending emails. Deployment results are recorded in RELEASE-STATUS.md.

## Operating boundaries

Nyumba records cash already received outside the platform and does not collect or transfer money. Tenants can read their own records only. Changes to receipts use audited corrections. The existing free-service allowances remain finite.

This review does not replace testing each physical printer or phone-sharing service. A portable, independently protected backup-key copy and external availability alerts remain owner/operational safeguards described in PRODUCTION-REVIEW.md. No paid service was enabled.
