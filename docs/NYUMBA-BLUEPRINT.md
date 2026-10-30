# Nyumba development blueprint

30 October 2026 · Uganda · UGX integers · Africa/Kampala

## 1. System architecture

Responsive React/TypeScript web client → same-origin authenticated API → domain services → transactional persistence. Private documents have a separate authenticated byte-stream API. Receipt snapshots belong to the financial transaction, never to a mutable live tenant join. Scheduled processing creates deterministic reminder events; external delivery is an independently retried outbox operation.

Local development uses Node 24 and SQLite on the server. This is a working development architecture, not the AppDeploy deployment artifact. Keep repository adapters separate from financial rules. Production candidate: AppDeploy React/Vite frontend, SDK router and requireAuth middleware, SDK key-value tables, SDK storage behind authenticated proxy endpoints, and checkpointed cron handlers. The production adapter must pass the same contract tests before release.

Components: account/session service; portfolio service; tenancy/billing service; immutable cash ledger; receipt renderer; reporting query service; notification outbox; private identity-document service; append-only audit log. Only the server controls authoritative money, ownership, numbering and allocation.

Data flow for a cash receipt: authenticate → validate tenant ownership and integer amount/date → reserve idempotency key → read open charges → preview allocation → confirm under transaction with refreshed balances → insert payment and allocations → snapshot receipt → audit → commit → return receipt. Never send a WhatsApp message within the transaction.

API contract (JSON unless stated):

| Route | Contract |
| --- | --- |
| POST /api/register, /api/login | Validate credentials, set HttpOnly same-site cookie; no secrets returned |
| POST /api/logout | Revoke server session |
| GET /api/me | Current account only |
| GET /api/portfolio | Owner-filtered portfolio and financial summary |
| POST /api/properties, /api/units, /api/tenants | Create validated owned records |
| POST /api/tenancies | Assign owned tenant and unit; reject overlapping intervals |
| POST /api/billing | Idempotently generate actual calendar charges through current date |
| POST /api/payments/preview | No financial write; oldest unpaid charges and unapplied credit |
| POST /api/payments | Stable request key; atomic payment/allocation/receipt/audit |
| POST /api/payments/:id/reverse | Reason required; append reversal, retain original |
| GET /api/receipts/:id | Owned immutable snapshot, with reversal status separate |
| GET /api/export | CSV collections, spreadsheet formula-safe |

Planned APIs include account recovery, effective-dated rent changes, deposits, document upload/download/deletion, archive/edit, report PDFs and outbox webhooks. They must not be represented as working until implemented.

## 2. Database schema and integrity

Every portfolio entity has owner_id. Child creation checks parent ownership; composite owner/ID foreign keys are preferred for production. Entities: landlords, sessions, properties, units, tenants, tenant_documents, tenancies, rent_rates, charges, payments, allocations, receipts, deposits, adjustments, notifications, audit_log, subscription_plans, subscriptions. The runnable local subset is defined in backend/schema.sql.

Rules:
- Money: positive safe integer UGX; aggregate bounds must also remain safe. No floating point currency or implicit conversion.
- Unit number unique within property, case-normalized. No overlapping tenancies, including bounded future intervals. Vacancy is derived from tenancy dates, with unavailable as a separate unit state.
- Calendar anchors retain original day (31 Jan → 28/29 Feb → 31 Mar); billing periods use half-open [start,end). Quarterly/semiannual/annual rent amount means amount for the full billing period, never monthly amount multiplied silently.
- V1 base rule: full period billed at period start; no automatic proration. End date is exclusive. A mid-period move-out requires an explicit adjustment policy and record.
- Rent changes are effective-dated and apply to new charges only. Posted charges are immutable; corrections append adjustments.
- Payment allocation ≤ payment amount and ≤ charge unpaid balance. Credit = payment amount minus allocations. Credit is a liability until allocated, not extra billed rent.
- Receipt number unique, receipt snapshot immutable, no ID data on receipts. Reprint reads the same record.
- Idempotency key unique per owner; stored request hash prevents reusing a key with a changed payload. Same key/same payload returns original receipt after reversal too.
- Reversal references original payment, is unique per original, requires reason and audit; original allocations remain visible but excluded from balance calculations. Do not silently reallocate later payments.
- Deposits held/refunded/retained belong to a separate ledger, never rent collections.
- Subscription billing must not be activated by the initial build.

Production AppDeploy mapping: hashed owner-specific table names; direct ID lookups; bounded page reads. Occupancy locks and charge revisions enforce concurrency with conditional writes. Financial actions use db.transact (maximum 100 application actions/4 MiB); reject over-limit transactions rather than chunking a financial commit. Stable request receipt is committed with all effects. Unknown outcomes require consistent receipt lookup and unresolved status; absence alone is not evidence of failure. Quota errors surface. Storage and DB are not one transaction; upload lifecycle needs quarantined→validated→active states and orphan recovery.

## 3. Landlord journey map

| Journey | Happy path | Failure/recovery |
| --- | --- | --- |
| Account | Register → sign in → portfolio → sign out | Duplicate email; wrong password; expired session; recovery without account enumeration |
| First property | Empty dashboard → property address → unit/rate → tenant → tenancy | Field validation; duplicate number; ownership mismatch; preserve input |
| Tenant registration | Contact → emergency contact → optional ID → assignment | No mandatory ID; rejected file; unavailable/occupied unit |
| Collection | Tenant → balances → actual cash date → allocation preview → confirm → receipt | Double click/network retry uses same key; changed key payload rejected |
| Partial/advance | Pay part of oldest charge; excess remains visible credit | No negative balances or fake paid future periods |
| Billing | Calendar schedule → unique charge → credit application → balance | Leap year/end-of-month, retry without duplicate charges |
| Correction | Receipt → reason → reverse → replacement cash entry | Original receipt retained; reversal shown; report reconciles |
| Receipt | Existing receipt → A4/58mm/80mm → print/save PDF → hand sign | Print cancellation does not create payment; no hardware success claim |
| Monitor | Due date queue → prepared message → user opens WhatsApp | No delivery status inferred from opening link |
| Report | Date/property filters → billed/cash/balance separated → CSV/PDF | Reversal-aware totals; timezone boundaries; no formula injection |
| Move out | End tenancy → preserve history → settle deposit → vacant unit | Overlap rejection; no deleting history |
| Privacy | View notice → optional ID purpose → private upload → access/deletion audit | Cross-owner denial; no public file URL; retention/legal hold review |

## 4. Figma design plan

File: https://www.figma.com/design/PCaI0psdcZFWVk9SfBZWYa

Identity: custom roof/door mark and Nyumba wordmark; proposed tagline retained. Navy #102E35, teal #0F766E, warm canvas #F6F7F4, dark text #183338, muted #647575, amber warning and red arrears. System sans-serif in web; Inter in editable design where available. No unlicensed logos or photographs.

Screen inventory, each at 1440 desktop and 390 mobile: welcome; register; login; dashboard; property list; property detail; property form; units; tenant directory; tenant form; private ID upload; tenant profile; tenancy detail; payment entry; payment confirmation; receipt; rent monitoring; reports; notifications; settings. Modal forms are full-screen sheets on small devices. Dashboard emphasizes actual collections, overdue rent and the next collection action. Empty state leads to first property. No fictitious portfolio on new accounts.

Reusable foundations/components: color/space/radius/type tokens; Button primary/secondary/destructive, input and validation, select, money input, date input, property card, metric card, table row, mobile list item, badge with text, dialog, navigation, toast, receipt signature block. Document default/focus/disabled/loading/error/empty states. Target WCAG AA contrast, keyboard focus, labelled forms and 44px touch targets.

Design sequencing: foundations → dashboard desktop/mobile → collection/receipt → onboarding/portfolio → tenant/privacy → reporting/settings → responsive and accessibility review. Design-to-code parity is pending until both screenshot sets have been compared. Native Figma design file creation verified; no claim that all 40 layouts exist yet.

## 5. AppDeploy implementation plan

Verified by connected tool references on 30 October 2026: react-vite frontend+backend scaffold; @appdeploy/client API/auth; @appdeploy/sdk router/requireAuth/db.transact/storage; timezone-aware cron.json.

Local and hosted paths are separate. AppDeploy injects SDK packages; do not add them as normal npm dependencies. Backend entrypoint backend/index.ts. Frontend must use the platform API client. Auth startup awaits auth.getUser; sign-in uses signInWithRedirect. Built-in providers include social and passwordless email; this differs from password registration/recovery in the specification. Keep local password flow for development; before hosted implementation, resolve managed passwordless versus an approved password identity provider. Do not silently claim equivalence.

SDK storage URL documentation contains conflicting expiry comments and mentions browser caching. Tenant identity files must be streamed through an authorized no-store server response; no signed URL returned to a browser until privacy/cache behaviour is verified. Scheduled reminders use daily bounded checkpoints in Africa/Kampala, not an unbounded portfolio scan. Automated WhatsApp remains disabled without an authorized provider and verified consent/template/webhook setup.

Deployment constraints: generated SDK bundle capabilities must match documented contracts; bounded database input/item sizes; hosted authentication and storage not locally emulated; SQLite files/local Node listener cannot be submitted unchanged. Adapter, concurrency testing, hosting QA and founder approval are mandatory gates. No deployment has been requested.

## 6. GitHub project structure and workflow

Suggested repository: nyumba-property-management. Local source is founder-accessible in this directory. Remote repository creation/push remains pending; no remote chosen and no publishing authorized.

```
src/                  React/TypeScript screens and styling
backend/              local HTTP server, schema and domain ledger
tests/                real service/API/ledger tests and hosted QA scenarios
docs/                 blueprint, status, security and integration evidence
adapters/             future AppDeploy repository/identity/storage adapters
android/              future native client and printer bridge
```

main is protected release source; feature branches and pull requests for bounded changes. Require CI build, ledger tests, isolation tests and human review for financial/security changes. Commit only source/docs, never .env, tenant records, identity files or runtime data. Release tags after migration/restore verification. Issues should reference requirement IDs and acceptance tests. Record architecture decisions rather than burying them in chat. GitHub tool availability alone does not prove AppDeploy source import compatibility.

## 7. Development roadmap and acceptance gates

| Stage | Dependencies | Done when |
| --- | --- | --- |
| Requirements | Founder specification | Nine planning deliverables, decisions and traceability available |
| Design | Brand direction | Editable foundations and screen flows, mobile/desktop visual QA |
| Core local | Schema/auth | Two isolated owners can manage properties, units, tenants and nonoverlapping tenancies after restart |
| Finance | Core | EOM/leap billing, partial/advance, duplicate retries, reversals and immutable receipt tests pass |
| Documents/reminders | Privacy/storage | MIME/size/content validation, private access/deletion audit; idempotent reminders and disabled provider state |
| Hosted adapter | SDK contract | Same domain contract tests pass against AppDeploy, including concurrent writes and uncertain outcomes |
| Readiness | All critical flows | Security review, legal/privacy review, backup restore, rate limits, accessibility, responsive QA and operational runbooks |
| Deployment | Explicit founder authorization | Approved artifact deployed, migration checked, smoke tests and rollback ready |
| Android | Stable backend | Built/tested APK, encrypted local queue, sync conflict/idempotency tests, hardware printer evidence |

Do not label planning or local progress as overall product completion. Completion requires full requirement acceptance, not a polished dashboard alone.

## 8. Integration checklist

| Integration | Current evidence | Remaining gate |
| --- | --- | --- |
| Figma | Connected account; design file created | Complete editable screens/components and visual comparison |
| AppDeploy | Scaffold/auth/database/storage/cron references read | Implement adapter; hosted integration tests; authorization to deploy |
| GitHub | Tool available; local structure defined | Select founder repository; authorize publication; protect branches |
| WhatsApp manual | Prepared text link can be offered | User chooses sending; never mark delivered automatically |
| WhatsApp automated | Disabled | Provider selection, opt-in, approved templates, webhook signatures, idempotent event IDs, retry/backoff/dead letter, revocation handling |
| Private storage | Planned authenticated proxy | Malware validation, encrypted at rest, access audit, retention, restore/deletion tests |
| Android | Plan only | Kotlin or Capacitor bridge decision; no APK exists |
| Offline payments | No offline write feature | Encrypted queue, stable keys, server allocation, replay/conflict/lost-device tests |
| Bluetooth | No hardware tested | Exact model/firmware/transport per device; ESC/POS encoding and disconnect recovery |

Printer matrix (all unverified): 58mm ESC/POS Bluetooth SPP via native Android bridge; 80mm ESC/POS Bluetooth or USB via bridge; Android system print service via compatible vendor service; browser print-to-PDF for A4/58/80 layout only. Record model, Android version, service/bridge, charset, paper width, signature legibility, reconnect/duplicate outcomes and tester/date. Web Bluetooth is not a universal SPP solution.

## 9. Risk register

| Risk | Severity | Mitigation / release evidence |
| --- | --- | --- |
| Cross-landlord disclosure | Critical | Server ownership on every path; adversarial two-owner tests; private file streams |
| Double collection/concurrent allocation | Critical | Stable key+hash, database transaction, concurrent tests and unknown-outcome reconciliation |
| Financial mutation | Critical | Immutable charges/payments/receipts; append reversal/adjustment; audit and report equation tests |
| ID theft/retention | Critical | Optional/minimized collection; encrypted private files; retention/legal hold; deletion and access audit |
| Hosting assumption | High | Adapter contract suite; explicit unsupported auth/storage cases; no unchanged SQLite deployment |
| Recovery failure | High | Encrypted off-device backups, restore drill, RPO/RTO approved before launch |
| Privacy noncompliance | High | Confirm controller/processor roles, PDPO registration, lawful basis, notices, cross-border safeguards with Ugandan counsel |
| Lost offline cash entry | High | Feature disabled until encrypted durable queue and replay tests pass |
| Printer incompatibility | Medium | Real device matrix; no success claims without physical signed receipt validation |
| Undelivered reminders | Medium | Outbox status/retry/webhook evidence; manual alternative; never fake delivery |
| Name/domain conflicts | High before launch | Formal URSB/trademark and domain checks remain pending; Nyumba availability is NOT established |
| Local server limitations | High for public exposure | Loopback only; production TLS, rate controls, hosted secrets, hardened headers and security review required |

Regulatory source: [Uganda Personal Data Protection Office](https://pdpo.go.ug/) and [registration guidance](https://pdpo.go.ug/media//2022/01/20102021105143-Registration_Classification_and_Guidance_Notes.pdf), consulted 30 October 2026. These identify registration duties for data collectors/controllers/processors; this blueprint is not a completed legal compliance review. No recommendation to commercially launch is made.
