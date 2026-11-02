# Tenant access

Landlords and tenants now share the Nyumba sign-in screen, with separate account choices. Tenant accounts can only read their own recorded rent history, room assignments and receipt PDFs. They cannot change records, access other tenants, open private identification documents, or use landlord or administration tools. Nyumba still does not collect or transfer payments.

## First receipt and activation

Recording a tenant's first cash rent receipt creates a private one-use setup code and a stable tenant account reference. Opening-arrears receipts are included. The code appears on that first receipt and its PDF; subsequent receipts do not contain it. Codes expire after seven days. A tenant chooses **Tenant**, enters the code, then creates and confirms a password of 12–128 characters. They are signed in immediately.

The setup code has 96 random bits. Only its hash and encrypted representation are stored, separately from the immutable receipt snapshot. The printed code is sensitive: give the receipt only to the intended tenant. After redemption the invitation is deleted and receipt reprints no longer include a usable code. The account reference remains available for future sign-ins.

Tenants stay signed in on that device for up to 30 days through a protected HttpOnly, Secure, SameSite cookie. They should sign out on shared phones. When a session expires, they sign in with the account reference and password. Passwords and session tokens are not stored in browser local storage. Android 0.7 uses the same hosted interface and persistent cookie support, so this release does not require a new APK. Device-side installation and printing still depend on the phone and printer service.

## Lost codes or forgotten passwords

On the tenant's card the landlord opens **Tenant app access**. After entering their own landlord password, they can generate a replacement code and use **Share access details** to forward it privately. Where device sharing is unavailable, the details can be copied. No message is automatically sent and no WhatsApp API is used.

A replacement immediately invalidates the earlier invitation. Existing tenant passwords and sessions continue working until the replacement is redeemed. Redemption sets the new password and revokes all previous tenant sessions. For tenants with older rent receipts, the landlord can issue their first setup code from the same panel. An active code can also be printed on their original first receipt.

Moved-out or archived tenants retain access to their history. Email-confirmed removal of personal details revokes invitations and sessions and disables future tenant sign-in. Original receipts and financial history remain under the existing retention policy. No records are automatically deleted by landlord subscription expiry or suspension.

## Operations and verification

Invitation encryption uses the existing protected Cloudflare RSA encryption keys. They must be present for automatic setup codes to be issued. If they are absent, rent recording continues without tenant invitations and the access panel reports setup unavailable. No keys or codes are written into source files or audit payloads.

Encrypted independent backups include tenant account references and password hashes. Live tenant sessions and invitations are excluded, so restoring a backup requires tenants to sign in again; an unclaimed invitation must be replaced by the landlord. Code requests, activations and sign-ins are rate limited. Receipt downloads reuse the established PDF route for compatibility with Android printing and sharing.

Verification covers real local HTTP activation, password confirmation, expired/used/replaced codes, session revocation, receipt ownership across tenants, landlord/admin API denial, read-only access, personal-removal blocking, idempotent first-receipt setup, secure persistent cookies, and PDF download. Synthetic preview records are confined to an in-memory local database and are never deployed.
