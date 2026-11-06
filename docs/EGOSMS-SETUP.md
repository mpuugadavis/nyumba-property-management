# EgoSMS connection

Nyumba uses a server-only EgoSMS adapter for landlord-initiated rent reminders.
It does not collect rent or automatically send scheduled messages. Existing plan
allowances and per-landlord credit limits apply. Starter (20/UGX 1,000), Basic
(50/2,500), Standard (100/4,500), Business (250/10,000) and Bulk (500/19,000)
packages are listed. Purchases remain unavailable until verified online payments
are connected; only server-verified live payments add non-expiring credits.
Included allowances follow the monthly anniversary of the subscription start
(including annual plans) or Lifetime purchase date in Uganda. Date-derived windows
renew without requiring login or a scheduled reset, preserving month-end anchors.
Reservations, accepted usage, purchases, refunds, allowance expiry and allowance
adjustments reuse the existing billing, SMS and audit history. Unknown outcomes
hold credits separately from accepted usage and are never automatically resent.

## Account and credentials

1. Register at https://comms.egosms.co/register and complete verification yourself.
2. Under Settings > API Settings complete the provider's one-time KYC process.
3. Obtain the **API** username and password there; these are not necessarily the
   website login details. Never paste either into chat, GitHub or frontend files.
4. Confirm an available sender ID in that account. Use its configured default or
   request approval for `Nyumba`; do not assume that name is already registered.
5. Add funds only after reviewing the provider's current charges. Registration
   does not establish a funded SMS balance.

## Cloudflare production settings

For the existing `nyumba-rent` Worker, store `EGOSMS_API_USERNAME` and
`EGOSMS_API_PASSWORD` as protected secrets. Add these non-secret settings:

```
SMS_PROVIDER=egosms
EGOSMS_ENVIRONMENT=live
EGOSMS_SENDER_ID=<configured sender ID, at most 11 letters/digits/spaces>
SMS_ENABLED=false
```

After credentials, sender and balance are ready, set `SMS_ENABLED=true` and deploy
the settings. Local installations use the same keys in their private `.env.local`.
Missing or invalid settings leave SMS unavailable without consuming credits.
The adapter is automatically wired into both local and Cloudflare servers.

## Delivery and safeguards

- One Ugandan recipient per reminder, personalized
  with the tenant's name (up to 120 characters) and posted rent due. Names are
  converted to SMS-compatible characters; room and identification details are omitted.
  Longer messages reserve and use multiple credits according to GSM-7 (including
  extension characters) or UTF-16 segment lengths.
- Credentials travel in HTTPS request bodies to a fixed provider endpoint only.
- No retries: EgoSMS documents no idempotency key. Nyumba reserves credits before
  sending and keeps uncertain attempts reserved. Replaying the same request does
  not send again, including after a restart.
- Explicit API rejection releases the credit. Provider acceptance retains a
  tracking reference; it **does not prove handset delivery**.
- Timeouts, malformed responses and transport failures remain uncertain. Check
  the provider send history before any manual resend. Raw provider errors and
  credentials are not returned to landlords or logged by this adapter.
- No delivery-report webhook is enabled in this phase. Its security token and
  reconciliation must be configured and tested before relying on automated
  delivery reports. Accepted messages can be checked in the provider dashboard.

## Activation checks still required

The verified administrator dashboard includes SMS demand and margin planning.
It compares total unsuspended landlord allowances with the greater of trailing
30-day accepted usage or the last seven days projected over 30 days, adds
outstanding purchased commitments/pending purchased sends, and applies a 20%
capacity buffer. Purchased commitments for suspended accounts are retained.
The supplier unit cost defaults to an **estimate** of UGX 35 and is editable for
each calculation; it is not a live tariff quote. Funding budget is before
subtracting the existing provider wallet. Wallet balances are displayed as
reported; currency/units must be confirmed with EgoSMS before comparison.

The Balance API check uses the existing protected credentials, fixed HTTPS
endpoint, bounded response/timeout and a one-minute cache. It sends no SMS.
Only a verified administrator can view this report. Package and verified-sales
margins are estimates before merchant fees, tax, refunds and operating costs;
they are not payouts or spendable profit. Customer payments, automatic provider
wallet funding and profit payouts remain disconnected. Public EgoSMS documentation
describes sending, balance inquiry and delivery reports, with wallet funding
through its Payments Center; automated funding requires a documented supplier
agreement/API and a separate merchant-payment integration before implementation.

Automated tests use synthetic responses and send no SMS. Before declaring live
SMS ready: finish account/KYC, save secrets, confirm sender and balance, authorize
one test to a number you control, then verify provider acceptance and actual
handset receipt. Test that failure does not spend a landlord credit and repeated
requests do not duplicate the message. Do not use real tenant details for setup.

Official API documentation:
- https://developers.pahappa.com/docs/preface/quickstart/
- https://developers.pahappa.com/docs/sending-sms/api-specs-and-usage/
- https://developers.pahappa.com/docs/error-handling/
