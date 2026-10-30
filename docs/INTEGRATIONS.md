# Provider setup and operational limits

> Current sharing choice: WhatsApp receipts use manual device file sharing or PDF download/attachment. The automatic WhatsApp API sending endpoint is disabled, even when credentials are configured. Landlords select the recipient and press Send in WhatsApp. No API messaging charges are incurred by this workflow; normal data costs apply. Any Cloud API setup described below is historical and is not required.


No account, bucket, paid service, email or WhatsApp message was activated or sent during development. Credentials stay on the Node backend. Configuration flags indicate complete local settings, not a verified live connection. Test your own approved recipient and document before production use.

## Brevo email

Set `BREVO_API_KEY`, `MAIL_FROM` to an email sender verified in Brevo, optional `MAIL_FROM_NAME`, and HTTPS `PUBLIC_ORIGIN`. Verification and password recovery use Brevo's transactional API. A response must contain a provider message ID before the request is treated as submitted. Submission does not prove inbox delivery. SMTP remains a fallback only when the Brevo key is absent. Avoid switching providers after an unknown send outcome without checking provider logs.

Reference: [Brevo transactional email API](https://developers.brevo.com/reference/send-transac-email).

## WhatsApp PDF receipts

Configure a Meta Business account and business phone number independently. Set `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, an explicitly selected, currently supported `WHATSAPP_GRAPH_VERSION`, `WHATSAPP_APP_SECRET`, and a private random `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Nyumba does not guess a version or validate account approvals. Check Meta's dashboard before selecting a version.

Create and obtain approval for a **utility** template in English with a **DOCUMENT header**, a fixed English body such as “Your Nyumba rent receipt is attached”, and **no variable body parameters**. Set `WHATSAPP_TEMPLATE_NAME` and the matching `WHATSAPP_TEMPLATE_LANGUAGE` (`en`, `en_US` or `en_GB`). This template path supports initiating receipt messages outside the customer service window; a free-form document message is deliberately not used when the service window is unknown. Recipient opt-in must be obtained before the landlord checks the consent box. Meta policy, template approval and provider charges still apply; this work does not authorize spending or activate billing.

Subscribe Meta to `https://YOUR_DOMAIN/api/webhooks/whatsapp`, using the verify token. Verification GET requests return the challenge only for the correct token. POST payloads require the HMAC SHA-256 signature generated with the App Secret. Subscribe the business account to message status events. Webhook phone number IDs must match configuration.

The backend generates the English receipt PDF, uploads its actual bytes to Meta `/PHONE_NUMBER_ID/media`, then sends the returned media ID as the template document header to the selected international phone number. It does not send a website link. Use `+256…` style international numbers. Receipts and template text stay English regardless of application language.

`POST /api/receipts/:id/whatsapp` takes `{to, consent:true, request_key}`. Keep the same random request key across retries. Reusing it for another receipt or recipient is rejected. A repeated identical request returns its stored state without sending again. `submitted` means Meta accepted the message; `delivered`/`read` require a valid signed webhook. A lost response during submission becomes `unknown`; do not send again with a new key without reconciling Meta logs. The opaque callback ID allows a later webhook to reconcile an unknown request. A process stopped while preparing or submitting also requires operator review; no background automatic resend occurs. Duplicate status webhooks are ignored and older status progression cannot downgrade delivery/read. The SQLite outbox must remain on persistent storage and be backed up.

References: [Meta media API](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/media), [Meta template messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/template-messages), [Meta's document-by-ID example](https://www.postman.com/meta/whatsapp-business-platform/request/zjtbdpz/send-document-message-by-id), [Meta webhook signature validation](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/).

## Private tenant identity documents

Cloudflare R2 is prepared as the cloud storage fit for this existing Node/SQLite system: it uses the S3 API without replacing the database or authentication. The app uses `@aws-sdk/client-s3`; no new bucket is created. Choose a suitable region/jurisdiction and retention policy before collecting identity documents. Create an existing **private** bucket with public access and public custom domains disabled, and a bucket-scoped object read/write API token. Configure `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. Never put these in frontend variables, source control, messages or browser storage. Rotate credentials when staff access changes.

The browser uploads through an authenticated owner-scoped backend, not directly to R2. Object keys use a hash of the landlord ID plus tenant ID and random document ID; they contain no tenant names or ID numbers. Downloads are authenticated attachments through the backend, with `no-store` and `nosniff`; no public or signed URL is exposed. Metadata, consent confirmation and access actions are recorded in SQLite. Back up both database metadata and bucket objects: a database backup alone does not include cloud files. Configure independent object retention/versioning and recovery with the provider.

`GET/POST /api/tenants/:id/documents` lists/uploads; upload JSON takes `name`, `content_type`, `content_base64`, `kind` (`id_front`, `id_back`, `tenant_photo`, `tenancy_document`) and `consent:true`. Files are limited to 5 MB and JPG/PNG/PDF by declared MIME and file signature; filenames cannot contain paths/control characters. These checks are **not malware scanning**. Treat downloads as untrusted files; a deployment accepting documents from untrusted operators should add an antivirus scanning/quarantine service before enabling uploads. Obtain the tenant's informed permission, publish your privacy/retention notice, collect only needed documents, and delete them when retention expires. This software does not determine the legal retention period.

`GET /api/documents/:id` downloads; `DELETE` marks deletion pending before asking storage to delete. Failure retains the pending state and returns an error; retry deletion after restoring access. Pending files cannot be downloaded through Nyumba. Operator review is needed for interrupted uploads/deletions. Provider versions, independent backups and retention locks may retain prior copies; configure their lifecycle consistently with your retention policy. Account export contains document metadata, not file bytes.

Reference: [Cloudflare R2 AWS JavaScript SDK v3 setup](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/).

## Deployment checks

`npm run check:production` accepts Brevo or SMTP for required account mail. If WhatsApp or R2 is partially configured, the check fails. These optional features stay disabled with no credentials. A passing local check does not replace live sender verification, Meta approval/webhook tests, private bucket access review, backup restoration, retention configuration or the operator's privacy notice. No provider charges or live delivery were verified by the offline tests.
