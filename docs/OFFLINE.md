# Offline entry for Nyumba Plus and Pro — 4 November 2026

## Set up each device

Activate an eligible Plus or Pro subscription, sign in online, then open **Settings → Offline workspace**. Choose and confirm a separate offline passphrase and select **Prepare offline access**. Keep that passphrase safe: it is never sent to the server and cannot be recovered by account email reset. The interface, local fonts and an encrypted landlord snapshot are downloaded to that device. Setup must finish before going offline. Use a trusted device with an up-to-date browser or Android System WebView.

Unlock the offline workspace to add properties, individual rooms/houses, new tenants with room assignments, rent already received and deposit entries. Previously captured rent history remains readable. New properties, rooms and tenants can be linked before any of them are synced. Financial entries show the last captured rent and coverage information; final coverage and balances are calculated by the server.

## Sync and review

The unlocked workspace attempts syncing on the browser's online event. **Sync now** is also available. Closing the app locks the encryption key in memory; reopen and unlock the workspace to resume. The original landlord must be signed in online. An expired login requires signing in again, and current suspension/plan restrictions are enforced by the server. Device clocks or stale cached subscriptions cannot authorize server writes.

Entries are sent in order, each in its own transaction. The server stores an owner-scoped command identity and acknowledgement atomically with the business record. Lost replies and retries recover the existing result. Earlier accepted entries stay saved if a later entry pauses. New offline references are resolved only against that landlord's previous accepted entries.

Rent/financial and room-assignment snapshots have conflict fingerprints. Changed rents, room details, tenancy status, payments or deposit history pause the relevant entry for review. **Review with latest details** refreshes the snapshot; confirm the corrected entry before retrying. No later online record is overwritten. Entries with an uncertain delivery status cannot be discarded until their server status is resolved; only unsent or explicitly rejected entries can be discarded, with confirmation and dependency checks.

**Official receipt numbers, PDF receipts and tenant setup codes become available after the rent entry has synced.** There is no provisional official receipt numbering on a device. Existing monthly rent/rounding/period-continuation rules remain authoritative on the server. This feature does not collect or transfer money.

Account changes, administrator actions, private ID uploads, CSV imports, edits to existing records, destructive actions, PDF delivery and printing still require an online connection. These operations are intentionally absent from the offline capture form.

## Storage and recovery

The snapshot and queue use IndexedDB, encrypted with AES-GCM and a non-extractable key derived using PBKDF2-SHA256, a random salt and 210,000 iterations. A fresh IV is generated for every save. The key remains only in the unlocked page's memory. No account passwords, login tokens, private ID uploads or raw tenant setup codes are saved in the vault. Revision checks prevent an older tab from overwriting a newer tab's queue. Storage failures preserve the last durable encrypted copy and stop further processing.

Use **Download encrypted backup** for pending entries before clearing browser/app storage or changing devices. Restore that file with the same offline passphrase on a device without an existing vault; existing pending data is never overwritten. Clearing the device before syncing or backing up can lose unsynced entries. Server backups protect synced records; they cannot back up a disconnected device. A forgotten offline passphrase cannot decrypt its unsynced data.

The service worker caches only the public application shell and local assets. Account APIs, receipts and document endpoints are never cached by the worker. An offline shell marker opens the workspace rather than the public landing page. Each device must prepare its own cache and vault. A saved entitlement permits local capture until its captured subscription/grace boundary; remote revocation is checked when the device reconnects. Up to 1,000 pending entries are supported before syncing is required.

## Verification

All 114 automated tests pass. Coverage includes paid-plan/owner checks (including account cookies changing during a queue), linked offline creations, sequential coverage, deposit retries, stale conflicts, exact-once rent after a lost reply and encrypted reopening, wrong passphrases/tampering, backup recovery, storage failure and stale-tab rejection. Service-worker tests simulate cached launching and verify that API and write requests are not cached. IndexedDB tests use the test-only [fake-indexeddb adapter and its documented setup](https://github.com/dumbmatter/fakeIndexedDB). All 46 Android connection-policy checks pass, and the APK build/signature/minimum SDK/package and certificate continuity are verified.

Synthetic desktop and 390 px browser review verified the setup panel, local fonts and no horizontal overflow. No real customer records were used. A physical-phone first setup, cold offline launch and reconnection should be checked on the user's actual Android WebView; no physical device was connected for this acceptance check. Android 0.8 (version code 9) adds a trusted encrypted-backup save bridge and JSON/CSV document picking. Install it over the existing signed app to retain its data. The new signature matches 0.7; Android URL-policy checks pass. This native upgrade is needed for complete backup save/restore on phones; later website changes continue to update online.
