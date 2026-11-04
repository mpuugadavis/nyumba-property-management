# Nyumba plans — 4 November 2026

| Plan | Units | Advertising | Price |
| --- | --- | --- | --- |
| Nyumba Free | Up to 5 | Eligible for small ads when advertising launches | Free |
| Nyumba Plus | Up to 100 | Ad-free | To be announced |
| Nyumba Pro | 100+; no upper plan limit | Ad-free | To be announced |

New landlords default to Nyumba Free. Receipts, sharing, property history and existing online features remain available. Paid plans provide full landlord feature access plus offline entry and later syncing. See OFFLINE.md for device setup, supported offline records and receipt issuance after sync. No subscription payment collection, checkout or automatic billing is introduced. The verified administrator activates plans and can continue recording fees already received externally. Paid pricing and billing periods are not yet set.

Limits are enforced on the server at unit creation, including numbered batches and units created with a property. An over-capacity operation rolls back atomically. Units on non-deleted properties count, including vacant, unavailable and archived units; deleting a property releases its units from capacity. A Pro allowance is stored as 0 in the existing subscription table and exposed as null (unlimited) in entitlement responses. Client-supplied allowances do not change plan limits.

Paid access applies from its start date through the subscription end and administrator-set grace period. After grace, the account uses Free allowances. Existing units, records, rent entry, receipts and exports remain accessible even when over the Free limit; adding units requires a larger plan. Active legacy plan records retain paid access, mapping allowances up to 100 to Plus and larger allowances to Pro. They are not rewritten automatically.

Settings shows the effective plan, usage, renewal date and plan comparison. The administrator sees both the effective entitlement and any different recorded plan. The website landing page explains all three options.

Advertising is prepared only. A small invisible landlord-footer placement is reserved for Free accounts. No provider, advertising script, tracking or placeholder advert is active, and no ad revenue is generated yet. Paid accounts have no ad placement. Tenant and administrator portals and printed/PDF receipts have no placements. Connecting a provider or sponsor and enabling actual adverts remains a later step.

Validation: 106 tests pass, including Free 5-unit and Plus 100-unit boundaries, Pro growth beyond 100, batch/property rollback, HTTP bypass denial, administrator-only plan activation, owner isolation, expired-plan receipt continuity, grace dates and retained records. The production build passes. Browser review confirmed the Settings cards and website plan comparison; at 390 px the cards stack without horizontal overflow and no advert is visible. Checks use synthetic records; no live subscriptions were changed.
