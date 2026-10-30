# Nyumba implementation and deployment preflight

Implementation checklist (prepared before source implementation):
- [ ] Secure account/session handling and owner-scoped persistence.
- [ ] Property → unit → tenant → tenancy workflow with occupancy guardrails.
- [ ] Calendar billing, integer UGX, atomic cash allocation and immutable receipts.
- [ ] Idempotency, reversals, reconciliation and audit tests.
- [ ] Responsive React interface and receipt printing.
- [ ] Track unimplemented requirements explicitly.

AppDeploy preflight:
- Architecture selected: frontend+backend; frontend template react-vite.
- Preserve SDK router, requireAuth and JSON helpers in the eventual platform adapter.
- Frontend uses @appdeploy/client; backend uses @appdeploy/sdk, injected by platform.
- Local SQLite server cannot be deployed unchanged to the serverless platform.
- Use fresh lazy db.tx handles in db.transact; reconcile unknown outcomes with a stable request receipt.
- No absolute SPA routes; use view state or HashRouter.
- Upload no credentials, runtime data, node_modules or tenant documents as source.
- Include 3–5 independent UI test scenarios in tests/tests.json, exactly one sanity test.
- Validate types, financial/security tests, generated SDK contract and platform quotas.
- Founder authorization required before deploy_app. NOT GRANTED.
- No deployment request, paid provider activation or external repository publication permitted in this build.
