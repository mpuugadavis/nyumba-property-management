# Nyumba monitoring

Sentry organization: https://davis-francis.sentry.io/

- `nyumba-web`: React errors, including the hosted interface used by Android.
- `nyumba-backend`: Cloudflare Worker/Durable Object errors and caught HTTP 500 failures.
- Uptime monitor `2631707`: production `/api/ready` every minute, issue after three failures, recovery after one success. Alert `1474631` notifies the owner on outage/recovery.
- `nyumba-daily-backup`: check-in emitted only when an encrypted backup completes verification. Schedule is 22:00 UTC (01:00 Kampala). It is registered with Sentry on the next verified backup; merely starting a backup is not a successful check-in.

The Sponsored Team student plan expires on 9 November 2027 and is scheduled to change to Developer. Billing was verified with a $0 pay-as-you-go limit and no payment method. Do not enable paid usage or Seer add-ons without approval.

Only generic exception categories, static bundle names, stack positions and release identifiers are reported. Raw error messages, URLs, request bodies/headers, account identifiers, tenant data, receipts, logs, session replays and tracing are excluded. Organization-wide enhanced privacy, default data scrubbing and IP-address scrubbing are enabled for new events. Initial synthetic diagnostics were used to verify ingestion before IP scrubbing was enabled; they contain no tenant records.

`SENTRY_DSN` and `SENTRY_BROWSER_DSN` are send-only public project identifiers, not account-access tokens. The application needs no Sentry API token. Only official Sentry ingestion hosts are accepted. Removing the DSNs disables reporting; a monitoring outage must not block sign-in or offline work.

Verification: regression suite, explicit privacy and caught-error tests, production build, native Cloudflare runtime with reporting enabled, and synthetic events confirmed in both projects. No debug-error endpoint is deployed. Source-map uploading is not configured; no privileged Sentry upload token has been created.
