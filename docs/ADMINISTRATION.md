# System administration

## Administrator-only access and recovery — 2 November 2026

The administrator now opens directly to a dedicated Administration workspace and has no landlord workspace or access to property, tenant, rent, receipt or landlord-profile APIs. The authentication identity and historical audit references are retained; converting its role does not erase financial records. Administrator identities are excluded from landlord totals and the landlord directory.

The configured administrator email bootstraps a stable `system_administrators` account-ID role. Once roles exist, changing an administrator email does not transfer privileges to someone who subsequently registers the old address. The older email-allowlist-only description below is historical; the persisted account identity now controls access.

While email access still works, open **Account recovery and email**, enter the current password, create offline recovery codes, and download them to secure offline storage. Only hashes are stored server-side. Creating another set invalidates the previous set. Each 128-bit code works once together with the account password to replace the email-code step. It does not replace a forgotten password. Loss of both password and email still requires operator-assisted recovery.

If email access is lost: sign in using the existing account email and password, choose **Use a saved recovery code**, then use **Change administrator email**. The new address must receive and pass its own eight-digit code before replacing the old address. Confirmation revokes all sessions for the administrator; sign in again with the new email. Pending email-change tokens expire after ten minutes and five incorrect attempts, and requests/attempts are rate limited.

Validation: 84 tests pass, including administrator-only route denial, ordinary-landlord recovery denial, hashed one-use codes, password checks, confirmed email changes, old-session revocation and prevention of privilege inheritance through the old address. No real recovery codes were generated or emailed during testing.

Suspension blocks sign-in and revokes sessions without deleting or changing the landlord's saved properties, units, tenants, rent records, balances, allocations or receipts. Reactivation restores access after a fresh sign-in. Saved rent coverage continues from the previous recorded end date. Unsaved form input is not guaranteed to survive sign-out. A dedicated continuity test verifies unchanged records across suspension/reactivation and successfully records the next rent period afterward.

The Administration tab uses the same Nyumba website components, colours, fonts and responsive shell, including in Android 0.7's shared website interface. Refresh the website or reopen Android to receive this update.

Sign in with the existing owner account, `mpuugadavis67@gmail.com`, open Administration, request a code, and enter the eight-digit code delivered to that account's email. Email ownership must be verified. No additional account password has been created or shared.

The operator's `ADMIN_EMAILS` setting bootstraps administrator identities when no administrator role exists. Persisted account-ID roles then control eligibility and survive verified email changes. Registration and profile APIs cannot grant an existing role to another identity. A fresh installation with empty configuration grants nobody access. The current hosted service has only the owner's administrator identity.

Access requires both a valid sign-in session and additional email verification. Codes expire in ten minutes, have at most five guesses, are stored only as hashes, are consumed on success and are bound to the specific sign-in session. Administrator verification lasts thirty minutes and cannot outlast the session. Request/guess rate limits persist; resends have a one-minute cooldown. Mail failure removes the pending code. Logout revokes the underlying session. This is email-based two-step verification, not an authenticator-app implementation.

The dashboard is read-only and returns aggregate landlord, property, tenant-record, receipt and document-storage counts. Active landlords means accounts with an unexpired sign-in session, not a claim that a person is online. It does not offer tenant documents, other landlords' financial records, account impersonation, privilege assignment or account suspension.

Performance is collected from application API response completion into seven days of hourly totals: request count, 5xx count, failed sign-in request count, total duration and maximum duration. The last 24 hours are shown at hourly resolution. It excludes edge readiness, asset requests, network delay and failures before the application; it is not a substitute for independent availability monitoring. Metrics start at this release and contain no request bodies, email addresses, document contents or reset codes. Monitoring write failures do not fail financial requests.

Readiness is probed live when the dashboard loads or is refreshed. Administrator verification and views are recorded in the existing immutable audit log. The latest twenty administrator events are displayed without private record details.

Backups explicitly show **Setup pending**: B2 credentials exist, but automated backup and recovery verification remain unfinished. Do not interpret this dashboard release as completing recovery setup.

Validation: 62 tests pass, including direct and HTTP denial for guests/ordinary landlords, verified-email gating, code consumption, session binding, session revocation, expiration and fail-closed configuration. Production web build passes. A local browser walkthrough with synthetic data verified sign-in, code delivery/entry, the dashboard and its shared visual appearance. No email was sent to a real account during testing and no real rent record was changed.
