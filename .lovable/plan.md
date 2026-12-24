# One assignment per bank line

## Goal
Each line is related to one vendor, one investor, or one asset, never several at once. Selecting an investor or asset replaces the vendor. Category remains separate because it describes the accounting purpose, not the related party or investment.

## Current behavior confirmed from code
- Bank activity has separate Vendor, Investor and Asset controls in its table and detail panel.
- The vendor save and investor/asset save paths can retain other assignments.
- Statement review already presents one combined Assignment selector, but applied lines read the connected Bank activity record.
- Bank suggestions can currently offer several assignment fields on the same line.
- Wires already counted toward investor funding cannot be reassigned away from that investor through the ordinary label editor.

## Recommended experience
1. Replace three columns with one **Related to** column. Show a small Vendor, Investor or Asset badge and the selected name. Keep date, bank description, category, amount and review status easy to scan.
2. Clicking the assignment opens one searchable picker grouped into **Vendors**, **Investors** and **Assets**. Include **Not assigned** and a clear **Add vendor** action. Use the same picker in Bank activity and Statement review, including phone layouts.
3. Keep the bank’s original description unchanged and visible. An investor or asset name becomes the assignment, not a rewritten vendor or description.
4. In the line details, show one **Related to** section. A proposed switch shows the old and new assignment with **Save change** and **Cancel**, rather than saving midway through selecting a type. Pending changes can be canceled before saving.
5. Investor deposits retain the existing explicit funding confirmation. Show **Counted toward funding** separately from the assignment badge. Explain why a counted wire cannot switch to a vendor or asset here; use the existing authorized correction process instead.
6. Change missing-assignment summaries to **Not assigned** so investor/asset lines are not described as missing vendors. Retain investor and asset filters, add assignment-type filtering, and allow sorting the combined assignment by name.
7. Show one assignment suggestion per line, alongside a separate category suggestion. Display the source line and any conflicting candidates. Suggestions never replace a saved assignment without explicit review.
8. Batch vendor changes apply only to unassigned/vendor lines. Investor/asset lines are excluded with a visible count and explanation, never silently replaced. Investor and asset assignments remain individual review actions.

## Existing records
Add a **Review assignments** cleanup list for older lines with conflicting assignments. Show the date, original bank description, amount, recorded assignments and whether the wire is counted toward funding. Each line opens individual review with one explicit replacement choice; nothing changes automatically.

Preserve existing records until reviewed. A conflicting line must resolve to one assignment when its assignment is edited. Category-only changes do not silently clean up the assignment. Protect counted investor links and explain any blocked switch.

No historical backfill, fabricated assignment, changed funding amount or automatic receipt reversal. A counted investor link remains authoritative and protected.

## Implementation order
1. Introduce a shared assignment model with vendor/investor/asset/unassigned states and explicit legacy-conflict handling. Use exact fund-authorized investor and asset options.
2. Consolidate server saves so a completed assignment change writes the chosen value and clears the other two together. Recheck current values and counted receipts immediately before saving; reject stale changes. Existing callers must use the same rules, including statement application, manual entry, suggestions and batch vendor edits.
3. Apply the shared picker and concise assignment display across the editable and read-only Bank activity and Statement review paths. Keep the statement expanded beneath its source row.
4. Update suggestion eligibility, summaries, filters, sorting and batch exclusions to match one assignment per line.
5. Add the conflicting-assignment cleanup list with individual review and no automatic corrections.
6. Test pure rules, save-path protections and fictional desktop/phone flows. No publishing or real-record updates.

## Technical details
- Primary paths: `bank-activity.tsx`, `statement-list.tsx`, `fund-tabs.server.ts` / `.functions.ts`, `fund-books.server.ts` / `.functions.ts`, `bank-activity-model.ts`, `bank-activity-suggestions.server.ts`, `statement-activity-link.ts` and the corresponding fictional fixtures.
- Reuse the existing tag and statement-line fields; do not create a second vendor directory or assignment record.
- Before deciding on a database constraint or transaction helper, verify the live schema, access controls, existing conflicting-field counts and receipt relationships. Aggregate checks only; no private investor information in the report.
- If a database helper is needed for all-or-nothing saves, add only that helper with exact-fund server authorization and current-value guards. Do not add a global constraint that invalidates retained legacy rows or backfill existing records.
- Preserve existing approvals, money authority, receipt engine, immutable history, audit records, accounting categories and manager permissions.
- Preserve the compatibility treatment of older imports that copied a vendor name into the asset label; never reinterpret those copies as genuine assets.

## Acceptance checks
- Choosing investor removes the vendor and asset assignment; choosing asset removes vendor and investor; choosing vendor removes investor and asset, unless an existing counted receipt blocks that change.
- Clearing an uncounted assignment saves no related party; clearing a counted investor link is refused.
- Canceling a pending switch makes no change.
- Cross-fund targets, stale writes and multiple assignment values are rejected server-side.
- Statement review and Bank activity show the same assignment after save and refresh, with no duplicate transaction or receipt.
- Suggestions and batch actions cannot create several assignments or replace an investor/asset silently.
- Original bank descriptions, amounts, categories and funded totals are unchanged except where the existing explicit investor receipt action legitimately counts a new deposit.
- Desktop and phone checks use the isolated fictional sandbox. Real fund screens remain production verification pending.
