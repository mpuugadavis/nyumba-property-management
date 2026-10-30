# Nyumba requirement-to-implementation record

**Current status:** see RELEASE-STATUS.md for the upgraded local release candidate, completed fixes, 29-test evidence and remaining external release gates. The table below records earlier stages and is retained as development history.

Updated 30 October 2026, Africa/Kampala. Status refers to evidence, not intended capability.

**Latest readiness audit: NOT READY for deployment or authoritative real-work records.** See DEPLOYMENT-READINESS.md and READINESS-PROBES.json. Additional probes reproduced misleading Nil balances on future partial rent, stranded advance credit, date-range allocation mismatch and stale month-boundary balances. Existing 15 tests pass but do not establish readiness. Private development database file exposure was found and blocked during the audit; production hosting/security and financial fixes remain pending.

| Requirement | State | Evidence / next work |
| --- | --- | --- |
| Nine initial planning deliverables | Complete as initial blueprint | NYUMBA-BLUEPRINT.md sections 1–9 |
| Nyumba naming/visual direction | Implemented locally | Wordmark/roof mark, navy/teal responsive interface |
| Figma file | Created; initial concepts only | Brand, desktop/mobile overview; full inventory/components/prototype pending |
| Local registration/sign-in/out | Implemented/tested | HTTP integration test; browser registration; secure password hash, revocable sessions |
| Recovery/profile/security settings | Pending | No recovery provider configured, no false reset confirmation |
| Owner isolation | Implemented/tested for core APIs | Two-owner denial tests; server derives owner from session |
| Properties/units | Creation/listing tested | Case-insensitive unit uniqueness; edit/archive/photos/map/contact details pending |
| Tenant contacts | Creation/listing tested | Phone/emergency contacts/notes; detailed profile/history navigation and alternate phone pending |
| National ID | Disabled | Private storage, validation, retention and access audit not implemented; do not upload IDs |
| Tenancy assignment | Implemented/tested | Four frequencies, start/end/billing dates, overlap trigger; move-out and rent-change workflow pending |
| Calendar charges | Implemented/tested | Original anchor EOM/leap tests; manual update billing; scheduled posting pending |
| Manual rent received | Implemented/tested | Amount, actual payment date, paid-for period/end, preview/save; no payment processing |
| Partial/full/advance | Implemented/tested | Positive integer UGX, unapplied credit, selected period allocation |
| Idempotency/atomicity | Implemented/tested locally | Request hash+owner key; atomic payment/allocation/receipt/audit; rollback injection test |
| Explicit alternative allocation | API supports selected charge order; UI selects date range | UI granular allocation editor pending |
| Reversals | Removed at founder request | No reversal button/dialog or public reversal endpoint. Historical reversal data remains readable. |
| Receipts | Implemented/tested in UI | Snapshot, name, amount, dates, period/end, Nil balance, blank landlord signature and signing date |
| A4/58mm/80mm | CSS layouts implemented | Browser preview inspected; actual PDF output and physical thermal print tests pending |
| Receipt reprint/history | Implemented | Owned existing receipt retrieval; no new payment on open; browser persistence verified |
| PDF download/sharing | Browser print/save only | Direct PDF generation/file sharing pending; no false PDF attachment claim |
| Manual WhatsApp | Prepared text link only | User must send/attach PDF; no message sent during testing |
| Automated WhatsApp | Disabled | Provider, consent, templates, webhook, outbox/retries all pending |
| Reminders | Partial UI | Overdue list and upcoming dates; scheduled 7/3/1-day events not implemented |
| Dashboard | Core implemented | Counts, occupancy, all-time cash/balance, overdue; normalized monthly expected rent in reports |
| Reports | Partial | All-time reconciliation, cash month totals, CSV; daily/annual/property/date filters and PDF pending |
| Deposits and adjustments | Pending/unsupported | UI explicitly says not to enter as rent |
| Subscriptions | Schema plan only | No billing or paid activation |
| Private data lifecycle | Partial local account isolation | Production encryption, notices, retention, deletion/export, backup/restore drills pending |
| Responsive/accessibility | Partial verification | Mobile and desktop screenshots inspected; full keyboard/screen reader matrix pending |
| PWA/offline | Pending | No claim of reliable offline writes |
| AppDeploy compatibility | Documentation verified only | Separate SDK adapter needed; local SQLite server is not deployable unchanged |
| GitHub | Local source structure only | No remote repository created/pushed |
| Android APK/Bluetooth | Pending/untested | Compatibility matrix in blueprint; no hardware success or APK claim |
| Name/domain/trademark | Pending | No commercial availability claim |
| Production readiness | Not achieved | Full critical suite, security/legal review, hosted integration and operational evidence required |
| Deployment/publishing | Not authorized and not attempted | Founder explicit authorization remains mandatory |

## QA result

- Period continuation update: 15 automated tests pass. Name lookup returns the prior recorded end and suggested next start/end; verified against future coverage, backdated entries, month-end anchors, quarterly frequency, legacy receipts, separate rooms and owner isolation.

- Automated tests: 13 passed, 0 failed after manual-period clarification.
- TypeScript/Vite build: passed after the manual-record clarification.
- Mobile: 390px dashboard inspected, manual rent form opened and labelled fields verified. Thermal layouts and full keyboard testing remain pending.
- Tenant-name change: database-backed search, duplicate-name differentiation, owner isolation and tenant/room mismatch denial verified in the HTTP test. Browser verified matching name → property/room details and unknown name → registration required.
- Reversal removal: public endpoint returns 404 without changing recorded totals; browser receipt contains zero Reverse payment buttons. Existing history is retained. The lower-level historical ledger regression tests remain for compatibility with old records.
- Browser workflow: synthetic account → property → unit → tenant → tenancy → UGX 100,000 partial record → UGX 200,000 final record → receipt showing period end and Balance: Nil. Server restart/reload preserved records and sessions.
- Browser checks used synthetic contacts only. No WhatsApp message was sent.
- First restricted HTTP test failed because local connection access was blocked; rerun with local access passed. This was an environment restriction, not a product test failure.
- Native printer, Android, offline sync, AppDeploy hosted integration, recovery and private-ID tests are blocked by missing implementations/hardware, not passed.

## Approval and external dependencies

Do not ask for deployment approval until a concrete hosted-compatible artifact passes required checks. Unaffected local work is authorized. Paid services, publishing and production deployment remain unapproved.

Before a commercial release: founder identity/contact details for real receipts/legal notices; domain/trademark verification; counsel/PDPO review; production identity choice; secure storage and backup destination; authorized WhatsApp provider if wanted; real printer models and Android hardware.
