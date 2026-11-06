# Nyumba readiness review — 6 November 2026

## Decision

The tested core manual-rent workflows are functioning, and the deployed service passes its read-only readiness checks. No new reproducible functional defect was found in this review. This is not evidence of unrestricted capacity, universal printer support or complete commercial readiness. Monitoring, independent recovery, physical-device acceptance and commercial service activation remain open.

Review scope: current source, existing regression suite, production build, installed dependency advisories, live public health/authorization probes, Android URL policy, release file hashes and operating documentation. No production customer account, financial entry, subscription, email or SMS was created or changed. No hosting upgrade or deployment was performed. No new browser walkthrough, physical device session, penetration test or hosted load test was performed.

## Verification

| Check | Result |
| --- | --- |
| Full automated suite | 125 passed; zero failures, skips or todos |
| Production build | TypeScript and Vite passed |
| Installed dependency audit | Zero known advisories, including development dependencies |
| Hosted readiness | All 11 checks passed; checked at 09:35 Uganda time |
| Android connection-policy tests | 49 passed |
| Live release comparison | Frontend, APK 0.8.0, offline worker and local font match tested files |
| Private offline endpoint | Unauthenticated access denied |

Live frontend: `/assets/index-CXga1SfG.js`. Test evidence is in local `work/readiness-tests-2026-11-06.log` and `work/readiness-dependency-audit-2026-11-06.json`. The initial restricted test attempt could not complete HTTP listener tests; the full suite passed with local test-server permissions.

## Remaining operational work

1. **Independent alerts.** External availability, backup-failure/overdue and service-capacity alerts are not configured. Application administrator metrics require someone to open the system. Worker observability is explicitly disabled in `wrangler.jsonc`. Select a monitoring destination, mask personal information and secrets, and prove an alert reaches the operator.
2. **Independent recovery material and rehearsal.** The local recovery-key copy depends on this Windows profile. Keep a separately protected portable copy and administrator recovery codes accessible after losing both this computer and the primary email account. Automated backups reconstruct and check isolated tables; complete a documented rehearsal that restores from B2 to an isolated replacement environment and proves sign-in, receipts and document access. Do not overwrite the live database. The local `.nyb` restore command is a different format from the chunked cloud backup.
3. **Recovery objectives and retention.** Backups run daily at 01:00 Uganda time. A failure immediately before the next successful backup can lose roughly a day of synced changes; outages can increase that window. The current policy preserves three recent groups and prunes older groups after three days. Agree an acceptable loss window, recovery time and longer retention for mistakes discovered late, then budget and test the selected policy. Server backups cannot protect entries still stored only on an offline phone.
4. **Capacity and storage.** Current document limits are 1 GB shared, 100 MB per landlord, 5 MB per file, 20,000 files and 1,000 successful uploads per UTC day. Documents are chunked inside durable SQLite, not R2. The 100 MB allowance is not reserved separately for each landlord: 100 landlords cannot each fill it within the global 1 GB cap. Backups have an 8 GB application budget. Measure real growth, set alerts and plan storage changes before hitting these limits.
5. **Hosted performance.** Existing evidence covers local tests for 100 landlords and 1,000 tenant/receipt records. It does not establish hosted concurrency with tenant portal sessions. All tenants/landlords share one `nyumba-main` Durable Object, and requests are serialized. Portfolio reads load a landlord's full tenant/payment history and calculate balances. Run an isolated representative hosted capacity test and use the results to decide pagination, query improvements and any partitioning. No saturation test was run against customers during this review.
6. **Physical Android/offline and printing acceptance.** The owner confirmed normal Android use and password reset earlier. Still verify Android 0.8 cold offline launch, encrypted export/import, interrupted sync, reconnect/retry without duplicate rent, and an account/plan change while offline. Print actual A4, 58 mm and 80 mm output using the intended printer services and verify WhatsApp PDF sharing. Automated policy/PDF checks cannot prove each hardware model works.
7. **Accessibility and independent security review.** Existing tests cover permissions and several failure cases. A complete keyboard/screen-reader review and independent security assessment remain separate acceptance work, especially before expanding the audience.

## Commercial activation

| Item | Current state | Remaining action |
| --- | --- | --- |
| Domain and public support contact | Public site uses workers.dev; footer has no dedicated support address | Register/connect the chosen domain and publish a monitored support contact |
| Public service terms and privacy information | In-app privacy summary and checkout terms exist; no complete public privacy/service-policy pages found | Finalize operator identity, customer policies, retention, support and cancellation/refund information; obtain appropriate review |
| Subscription payments | No provider injected into production; checkout is test-only, with test completion disabled online | Choose manual commercial activation or integrate and verify a real provider before advertising instant paid upgrades |
| Lifetime | Founding allocation logic implemented; standard price unset | Decide what happens commercially after founding allocations are exhausted and publish terms |
| SMS | Accounting exists; no live provider, sender approval or top-up packages | Select provider, prices and delivery/reconciliation procedures before promising included messages |
| Advertising | Slots supported; no sponsor configured | Obtain sponsor/content and activate deliberately; do not count expected ads as earned revenue |
| Student benefits | Discussed, not redeemed or verified by this audit | Confirm eligibility, commercial-use terms, expiry dates and renewal budget before relying on savings |
| Google Play | APK distributed from website | Optional later release; not needed to begin website APK distribution |

Ordinary rent remains cash received outside Nyumba and manually recorded. Software subscription collection is separate. No tenant-rent payment gateway is required.

## Documentation inconsistency

`STATUS.md` still presents the initial October audit as the latest status. `CLOUD-BACKUP-SETUP.md` says backups are inactive although current live checks confirm recent verified backups. Several historical release notes mention Android 0.7, old storage caps or the earlier landlord-only audience. Preserve history but add clear superseded notices and maintain one current operational checklist so these are not mistaken for current defects.

## Suggested order

Before broad onboarding: independent alerts, portable recovery material, recovery rehearsal, documented storage/capacity limits, physical-device acceptance and public support/policies. Then activate whichever revenue channels are actually being sold. A custom domain and monitoring student offers are useful early additions; Google Play can follow later.
