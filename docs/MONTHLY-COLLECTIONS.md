# Monthly rent collections — 6 November 2026

In Reports, choose Monthly report and a Collection month. The date range covers that calendar month, including its final day. Filter by property or tenant as needed. Today, this year and custom-date reports remain available.

The prominent Rent collected total uses actual cash-received dates. It excludes deposits and corrected/reversed originals, preserves receipts after move-out and never estimates collection from room count or advertised monthly rent. Advance rent is counted once in the month received, even if its rental coverage extends into later months. A month with no receipts shows zero.

Collection metadata counts valid rent records and distinct rental units with collections, not expected occupied rooms. PDF summaries include those counts without formatting them as currency. Existing report exports use the same date/property/tenant filters. Current occupancy remains explicitly labelled as today's position; it is not a reconstruction of historical occupancy during the selected month.

Validation: all 126 automated tests pass, including a new calendar-month scenario with an empty unit, mid-month move-out, a separate deposit and a later three-month advance. Existing correction/ownership report tests also check collection counts. The production build passes. Browser review uses isolated synthetic records, including zero-collection selection and native month-picker keyboard interaction. No production financial entries are changed by this release.

Published source `dbe25ed` as Worker `24772fb9-d950-4286-afa7-59ab5859446a`. All 11 post-publication hosted checks passed at 11:27 Uganda time. Live frontend `/assets/index-DbJKy9EF.js`, APK 0.8.0, offline worker and font files match the tested release. Browser review also confirmed zero cash for a fully vacant property and no page overflow at 390 px. No new APK is needed.
