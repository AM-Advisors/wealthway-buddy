# Capital calls and Distributions together

## Layout
Place both in **Money → Capital calls & distributions** for fund managers and Harmonious.

Show two clearly labeled sections on that page:
1. **Capital calls**, with the existing preparation, review, investor amounts, letters and payment tracking.
2. **Distributions**, with the existing preparation, review, investor information confirmation, notices and payment tracking.

Keep both visible on one scrolling page rather than requiring another set of tabs. Each retains its own actions and status.

## Changes
- Move the existing Capital calls card out of Accounts & wires into the same fund section as Distributions.
- Rename the current **Capital & distributions** navigation label to **Capital calls & distributions**.
- Keep Accounts & wires focused on the fund's bank account and receiving instructions.
- Update fund overview and approval links to open the combined section. Retain existing distribution and capital bookmarks; links intended for capital calls should bring the Capital calls section into view.
- Use the same layout in the manager and Harmonious fund workspace, retaining each viewer's existing permissions.

## What stays unchanged
No changes to calculations, receipts, commitments, approvals, signatures, payment holds, bank details or email behavior. No money movement, live-record changes, real email sends or publishing.

## Technical details
The current `BankingTab` renders `CapitalCallsCard`, while `FundWorkspace` renders `FundDistributions` separately under the `distributions` tab. Compose the existing cards in that fund workspace section, retaining the staff flag and mode. Update the canonical labels and link mappings in `fund-tab-map.ts` and callers that currently send capital-call users to banking. Keep only the selected fund section mounted.

## Validation
- Check navigation and old-link mappings with focused tests.
- Walk through the fictional fund at desktop and phone sizes: open Money, find both sections, open an existing capital call and distribution, and confirm Accounts & wires no longer duplicates Capital calls.
- Confirm manager and staff controls remain unchanged and read-only viewers gain no actions.
- Require a clean build check. Production verification remains pending.
