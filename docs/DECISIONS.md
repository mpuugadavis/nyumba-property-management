# Product decisions

## 30 October 2026 — Continue from previous rent period end

Tenant-name lookup now queries receipt history for the selected landlord and rental record. The latest recorded coverage end becomes the new record's default start date. The default end advances by that rental's monthly/quarterly/semiannual/annual frequency, preserving the original calendar anchor when applicable. With no previous receipt, use the registered billing start date.

Use the greatest recorded period end rather than receipt creation order: backdated entries must not rewind the next period. Historical reversed records are excluded, and older receipts derive their end from their allocation snapshot when necessary. A tenant's different rooms/rental records have independent period histories. These are editable suggestions; earlier unpaid balances remain in the ledger and may require recording a top-up for their original period.

## 30 October 2026 — Tenant-name lookup and removal of reversals

The landlord starts **Record rent received** by typing a tenant's name. The server queries only that landlord's tenant records and returns matching property/room details. Names are not unique identifiers: matching results must be selected, with phone/property/room visible to distinguish duplicate names. A tenant may have more than one rental record; the landlord selects the relevant room. Tenant and room identifiers are checked together on the server before saving.

New tenants must be registered and assigned a room before rent is recorded. Unknown names cannot generate receipts. A registered tenant with no assigned room is directed to room assignment.

Founder instruction supersedes the original reversal requirement: remove reversal from the interface and public API. Existing receipt/history data is preserved. No new correction or deletion workflow is added in this change.

## 30 October 2026 — Manual rent records only

Founder clarification: Nyumba does not perform payments. A landlord manually records rent a tenant has already paid outside the system, including amount, actual payment date, period paid for and period end. No checkout, payment gateway, debit request, mobile money collection or transfer is implemented or planned for V1.

The primary action is **Record rent received**, and confirmation is **Save rent record**. This saves an accounting record; it does not execute a payment. Backend entity names `payments` and `allocations` refer exclusively to manually entered evidence of receipt.

Receipt requirements: tenant name, amount paid, actual payment date, entered period start, period end, balance (display **Nil** for zero), and a blank landlord signature area with signing-date space. Period end is the boundary at which the next unpaid period begins; the form and receipt explain this convention.

The billing ledger still tracks unpaid balances. Selecting an explicit paid-for period allocates only to whole billed periods within that range. Excess is held as credit against that entered coverage range; it must not silently settle unrelated arrears. This restriction is disclosed in the form. A future adjustment workflow must handle coverage corrections without changing old receipt snapshots.

Historical financial records are retained. Existing receipts without explicit period fields continue showing the calendar periods captured in their immutable allocation snapshot.

## Local development versus production

Node/SQLite is the runnable local implementation. AppDeploy references are verified; a hosted adapter is not implemented or tested. Local source is not an AppDeploy-ready deployment claim. Local auth uses password registration; AppDeploy's managed redirect/passwordless flow requires a product decision before hosted integration.

National ID collection remains disabled. Do not collect real identity documents into development storage.
