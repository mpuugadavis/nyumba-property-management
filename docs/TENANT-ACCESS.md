# Name-based sign-in — 10 November 2026

After activating their portal, tenants choose **Tenant** and sign in with their full name as recorded by the landlord and their existing password. The tenant sign-in screen now opens in password mode. **First time or forgotten password? Use a setup code** opens the existing activation/replacement-code flow.

Full-name matching ignores ordinary casing and extra spaces; it is an exact name match, not a directory search. If several activated accounts share the name, the tenant enters the optional phone number recorded by the landlord. Ugandan local and +256 formats are accepted. If the name and phone still match more than one account, use the stable account reference on the receipt with the password. The server never selects the first ambiguous account or discloses other tenants' identities. Incorrect and ambiguous credentials share a generic error.

Account-reference sign-in remains compatible with existing clients and receipts. Names are read from the current tenant record, so a landlord's name correction takes effect without a new activation. Passwords, saved sessions, owner isolation, plan access, moved-out tenant grace periods and permanent-removal controls remain unchanged. No database migration or password reset is required. Unactivated tenants must still use their one-use setup code first.

Release verification: all 147 automated tests and the production build passed. Focused tests cover unactivated accounts, incorrect credentials, duplicate names across landlords, name-plus-phone ambiguity, legacy reference clients, landlord name corrections, archival grace and expiry, injection attempts and rate limits. The actual sign-in form was exercised against an isolated in-memory sample account using full name and password, and opened the expected read-only tenant history. No live account password was changed and no real SMS/payment was sent.

Published source: `35465c8`; Cloudflare Worker version `f836f929-bc8c-4d51-80c1-24c7709beef7`. All 11 readiness checks passed on each of nyumba.dev, www.nyumba.dev and the retained workers.dev Android origin. Deployed frontend hashes matched the tested build, and the live Tenant form was verified to show full-name/password entry and setup-code activation. Existing Android 0.8 receives this shared-interface release on a fresh online launch; no APK rebuild or database migration was required. Local evidence is in ignored `work/tenant-name-live-checks.json` and `work/tenant-name-login-live.png`. The isolated preview server was stopped. Development is paused following this final requested release.

# Updated deletion policy — 3 November 2026

Deletion from the active tenant list closes current assignments and cancels future bookings immediately while preserving records. Existing portal sessions and password login continue for three calendar months from the deletion date, ending at Uganda midnight on the stored `portal_until` date. Landlords can issue replacement setup codes during that period. Restoring a tenant does not reopen old room assignments. Permanent personal-detail removal with the landlord email code ends portal access immediately. Normal move-out without tenant deletion keeps its existing end-of-tenancy access rule. The following earlier notes apply except where superseded by this deletion policy.

# Tenant access

Landlords and tenants now share the Nyumba sign-in screen, with separate account choices. Tenant accounts can only read their own recorded rent history, room assignments and receipt PDFs. They cannot change records, access other tenants, open private identification documents, or use landlord or administration tools. Nyumba still does not collect or transfer payments.

## First receipt and activation

Recording a tenant's first cash rent receipt creates a private one-use setup code and a stable tenant account reference. Opening-arrears receipts are included. The code appears on that first receipt and its PDF; subsequent receipts do not contain it. Codes expire after seven days. A tenant chooses **Tenant**, selects **First time or forgotten password? Use a setup code**, enters the code, then creates and confirms a password of 12–128 characters. They are signed in immediately.

The setup code has 96 random bits. Only its hash and encrypted representation are stored, separately from the immutable receipt snapshot. The printed code is sensitive: give the receipt only to the intended tenant. After redemption the invitation is deleted and receipt reprints no longer include a usable code. The account reference remains available for future sign-ins.

Tenants stay signed in on that device while they have a continuing tenancy with that landlord. There is no fixed 30-day server expiry. Sign-in is tied to room assignment continuity, not the rent coverage end date: overdue rent does not sign a tenant out. Ending the last tenancy revokes their sessions and unclaimed setup codes; ending one room leaves access intact if another tenancy continues. Scheduled move-out takes effect at midnight in Uganda on the recorded end date. Financial records remain intact.

The protected HttpOnly, Secure, SameSite cookie is renewed on each authenticated request, using the browser's supported persistent-cookie lifetime (400 days). Browsers or phones may clear saved data, so manual sign-out, clearing app data, reinstalling, exceptionally long inactivity, password replacement or backup recovery can still require a fresh sign-in. Passwords and session tokens are not stored in browser local storage. Existing unexpired 30-day server sessions are upgraded once, without reviving expired sessions. Android 0.7 uses the same hosted interface and persistent cookie support, so this release does not require a new APK. Device-side installation and printing still depend on the phone and printer service.

The tenant dashboard includes a read-only **My profile** section showing full name, phone number, estate, landlord and account reference, with their rental history, rent records and receipts below. No identity photos, emergency contacts, landlord login details or internal tenant notes are included in that profile. The landlord updates incorrect details through the existing tenant editor.

## Lost codes or forgotten passwords

On the tenant's card the landlord opens **Tenant app access**. After entering their own landlord password, they can generate a replacement code and use **Share access details** to forward it privately. Where device sharing is unavailable, the details can be copied. No message is automatically sent and no WhatsApp API is used.

A replacement immediately invalidates the earlier invitation. Existing tenant passwords and sessions continue working until the replacement is redeemed. Redemption sets the new password and revokes all previous tenant sessions. For tenants with older rent receipts, the landlord can issue their first setup code from the same panel. An active code can also be printed on their original first receipt.

Moved-out or archived tenants cannot sign in after their last tenancy ends; they can request historical records from their landlord. If a tenancy resumes later, the tenant must sign in again or ask for a replacement code. Email-confirmed removal of personal details revokes invitations and sessions and disables future tenant sign-in. Original receipts and financial history remain under the existing retention policy. No records are automatically deleted by landlord subscription expiry or suspension.

## Operations and verification

Invitation encryption uses the existing protected Cloudflare RSA encryption keys. They must be present for automatic setup codes to be issued. If they are absent, rent recording continues without tenant invitations and the access panel reports setup unavailable. No keys or codes are written into source files or audit payloads.

Encrypted independent backups include tenant account references and password hashes. Live tenant sessions and invitations are excluded, so restoring a backup requires tenants to sign in again; an unclaimed invitation must be replaced by the landlord. Code requests, activations and sign-ins are rate limited. Receipt downloads reuse the established PDF route for compatibility with Android printing and sharing.

Verification covers real local HTTP activation, password confirmation, expired/used/replaced codes, session revocation, receipt ownership across tenants, landlord/admin API denial, read-only access, personal-removal blocking, idempotent first-receipt setup, secure persistent cookies, and PDF download. Synthetic preview records are confined to an in-memory local database and are never deployed.
