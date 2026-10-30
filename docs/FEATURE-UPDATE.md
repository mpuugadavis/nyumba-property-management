# Nyumba feature update — 30 October 2026

> Current sharing choice: WhatsApp receipts use manual device file sharing or PDF download/attachment. The automatic WhatsApp API sending endpoint is disabled, even when credentials are configured. Landlords select the recipient and press Send in WhatsApp. No API messaging charges are incurred by this workflow; normal data costs apply. Any Cloud API setup described below is historical and is not required.


## Landlord workflows

- The visible product name is **Nyumba**.
- A new property can create 1–1,000 units atomically, with a starting number, digit width and optional prefix. For example, 001–020 or A001–A020. Set the single and double room monthly rates on the property. Units initially use the single rate; edit each double room's type to fill its rate, which remains editable. Changing a reference rate does not rewrite an existing tenant's agreement.
- New room assignments use monthly rent. Automatic receipt periods round the amount up to a whole number of months: UGX 150,000 / UGX 60,000 = three months, with UGX 30,000 outstanding. This is an amount still owed, not extra money received. The first receipt starts on its actual payment date; subsequent receipts continue from the last recorded end date, preserving calendar anchors. Earlier unpaid balances remain visible and can be recorded separately using the existing period selector. Existing nonmonthly agreements keep their manual period workflow.
- New receipts use a transaction-safe short sequence A001, A002, etc., shared across the installation to avoid duplicate receipt numbers. Repeating a saved request returns the same receipt. Existing historical receipt numbers and financial snapshots remain unchanged.
- Settings saves English/Luganda and light/dark preferences on the device. Core navigation, form labels and actions have Luganda translations; some explanatory, consent and error text remains English. A native Luganda review and the remaining prose translations are still needed for a complete translation. Receipts and their PDFs always use English and print on white paper.
- WhatsApp sends the actual English PDF attachment to the entered international number once the Meta integration is configured. It requires an approved document-header utility template and recipient permission. Provider acceptance and confirmed delivery are distinguished. On supported devices, native file sharing can also attach the PDF; the recipient is selected inside WhatsApp.
- Tenant ID photos and documents use a private Cloudflare R2 bucket through the authenticated backend. Owner checks, file limits, consent records and access audit are implemented. Uploads remain disabled without credentials. Documents never appear on receipts.
- Account verification and recovery email support the Brevo transactional API, with SMTP fallback when no Brevo key is set.

## Actual technology used

| Area | Technology |
| --- | --- |
| Frontend language | TypeScript, HTML and CSS |
| Frontend libraries | React 19, Lucide icons; Vite builds the app |
| Backend language/runtime | JavaScript ES modules on Node.js 24 |
| HTTP backend | Node's HTTP server and application routes |
| Database | SQLite through Node's built-in `node:sqlite`, WAL mode; persistent single-writer deployment |
| Receipt/report PDFs | PDFKit; A4, 58 mm and 80 mm receipt formats |
| Cloud documents | Private Cloudflare R2, S3 API through `@aws-sdk/client-s3`; metadata in SQLite |
| Email | Brevo transactional REST API; Nodemailer for optional SMTP fallback |
| WhatsApp | Meta WhatsApp Cloud API, actual PDF media upload and document template, signed status webhooks |
| Authentication | Server-side sessions, HttpOnly cookies, scrypt password hashes, verification/recovery tokens |
| Backups | Encrypted SQLite snapshots using AES-256-GCM; cloud objects need separate backup |
| Quality checks | Node test runner, TypeScript, Prettier, Vite build |
| Source control | Git and the private GitHub repository |

## Verification and remaining setup

36 automated checks and the production frontend build passed for this update. Provider checks use injected test transports; no real email, WhatsApp message or cloud document was sent. No cloud account, bucket, paid service or public deployment was activated.

Configure the verified Brevo sender/key, private R2 bucket credentials and Meta business credentials/template/webhook using [INTEGRATIONS.md](INTEGRATIONS.md). The ignored `.env.local` file is loaded by desktop/local/production startup and the production preflight; inherited host settings take priority. Keep secrets outside Git. Live delivery, bucket permissions, independent backups and host acceptance must be verified before advertising these integrations as operational.
