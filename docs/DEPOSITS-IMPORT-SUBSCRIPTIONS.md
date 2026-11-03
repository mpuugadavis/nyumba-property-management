# Batch and deposit deletion — 3 November 2026

**Imported batches** shows the latest 50 completed imports with date, reference, tenant names and a Delete batch action. Confirm with a reason to remove all active tenants from that batch together and free their room assignments. Saved financial records, earlier balances, deposits and receipts remain; newly archived tenants retain three calendar months of portal access. Other batches are unaffected. The operation is atomic, owner scoped and safe to retry. Deleted batches cannot be recommitted through their original confirmation link. New assignments must still respect retained historical occupancy dates.

**Deposits** offers Delete entry for opening deposits, deposits received, deductions and refunds. Confirm with a reason. Deletion removes the entry from held-balance calculations while retaining the immutable original and an audit marker. Deleted entries remain labelled in the history. Removing a received/opening deposit is blocked if it would leave held money negative; correct any erroneous dependent refund/deduction first. This is record correction, never movement or reversal of money.

# Deposits, opening balances and subscriptions — 2 November 2026

## Landlord: Deposits

Open **Deposits**, select the tenant's room assignment, and record a deposit received, an agreed deduction or a refund already made. Enter the actual date, whole UGX amount and reason/reference. Deposits are recorded separately from rent; receiving or refunding a deposit never changes rent coverage or rent cash totals. A refund or deduction cannot exceed the amount held. Existing opening deposits are shown explicitly. Entries are immutable, audited and protected against duplicate request submissions. The application does not transfer funds.

## Landlord: Opening balances / import

Create properties and their available units first. Download the template from **Opening balances / import**, fill it in Excel and save as CSV, or paste CSV directly into the screen. Native .xlsx import is not included. Supported columns, in order:

`property,unit,tenant_name,phone,move_in,track_from,opening_arrears,deposit_held`

- `property` must match exactly one active property name belonging to the landlord. `unit` must match an available unit reference. Each row uses a different unit.
- `move_in` is the original move-in date and cannot be in the future.
- `track_from` is when Nyumba should start billing new monthly rent, or the existing paid-through end date. It must be on or after move-in.
- `opening_arrears` records rent still owed for the historical interval before track_from. Positive opening arrears require move_in to be before track_from.
- `deposit_held` records the deposit already held; it does not represent cash newly received today.
- Dates use YYYY-MM-DD. Monetary values are non-negative whole UGX amounts without separators. Format telephone numbers as text in Excel. Quote CSV fields containing commas.

Preview validates the entire file and shows opening amounts plus regular rent due from track_from through today. No tenants, assignments, cash receipts or financial entries are created by preview. After checking the rows, tick confirmation and import. Confirmation rechecks occupancy and rent changes; any failure rolls back the whole import. Previews expire after one hour; batches support up to 500 rows/500 KB. Repeating the same confirmed import returns its original result rather than creating duplicates. Re-uploading an occupied unit is rejected.

Confirmation creates the tenant and monthly room assignment, an identified opening-arrears charge when required, and an opening deposit entry. Historical paid rent is not fabricated as cash or old receipts. New rent automatically starts from the imported tracking boundary. Earlier arrears remain outstanding separately and appear in the normal balance totals. Regular rent may also be due between track_from and today, as shown in the preview.

Use **Record arrears cash received** on the opening balances screen to settle earlier arrears. A separately labelled **Opening arrears receipt** is generated only when actual cash is recorded. It shows the historical interval and states that settlement does not extend coverage. New rent is recorded through the usual workflow. Existing tenant records cannot be overwritten by CSV import; these imports create assignments in available units.

## Administrator: subscription tracking

After administrator verification, **Landlord subscriptions** shows plans, unit allowances, subscription dates, grace status, recent history and manually recorded fees received this month. Search is paginated. **Manage subscription** requires the administrator's current password, a reason and confirmation. Enter a received amount only for fees already received outside Nyumba; enter zero for a plan-only change. Paid dates cannot be in the future. A request identity prevents duplicate fee entries on retries.

Status is calculated as unassigned, scheduled, trial, active, grace or expired. The end date is the next renewal date. Unit allowances are tracked and overages flagged; they are not enforced as write blocks. Expiry does not suspend the account, destroy data or block exports. Any suspension remains a separate audited administrator action. This release tracks subscriptions rather than collecting subscription payments or automatically generating recurring invoices.

## Verification

Production build and all 89 tests pass. Focused tests cover preview without financial writes, atomic import/occupancy changes, duplicate confirmation, opening arrears settled independently from future rent, deposits outside rent totals, over-refund rejection, ownership, immutable events, administrator password/verification gates and expired subscriptions preserving access. Synthetic browser checks verified deposit balances, CSV preview/confirmation and recording a subscription fee. No real tenant records or fees were entered during testing.
