# One approval, preparer allowed

## Goal
Anywhere the app asks for an approval, a person who has approval rights for that kind of work may approve work they prepared themselves. One approval is enough. Nobody needs a second person.

This covers everything: capital calls, distributions, fees, documents, quotes, accounting, tax reviews, bank-detail checks, wire-instruction releases and identity checks.

## What stays the same
- **Approval rights still decide.** Preparing something never gives you the right to approve it. Without approval rights for that kind of work, you still send it to someone who has them.
- **Approving is its own deliberate step.** After preparing, the person clicks Approve and confirms it, separately from saving. Nothing approves itself automatically.
- **History records it.** Each approval logs who approved, when, and that it was their own work ("self-approved").
- **The other safety checks stay.** Totals must balance, payout and bank accounts must be verified before money moves, required signatures stay, withholding is still reviewed, published records stay locked, and nothing sends money on its own.
- **Fund managers keep their limits.** They can approve only for their own fund, and never act as Harmonious for bank-detail or identity checks.

## Steps
1. **Inventory.** List every place that refuses an approval because the approver prepared the item: server checks, database functions, screen rules and tests. Sort them by area.
2. **One shared rule.** Add one shared check: an approver is allowed if they hold the right for that action, prepared it or not, and the approval is recorded as self-approved. Each area calls it in place of its own "different person" check.
3. **Money areas.** Capital calls (approve and publish), distributions (final approval and recording the payment as sent), reconciliations, posting, reversals and payment detail changes.
4. **Bank and identity.** Wire-instruction verification and release, bank version review, manual verification entries, identity and AML match clearances.
5. **Everything else.** Fees and terms, documents, side letters, quotes and custom prices, accounting periods, tax and K-1 reviews, compliance, access reviews, locked edits.
6. **Screens.** Show the Approve button to preparers who hold approval rights, with a confirm step. Remove wording like "a second person is required". The capital-call box at the top of the fund also appears for preparers who can approve.
7. **Tests and notes.** Update tests to the new rule (preparer with rights: allowed and logged; preparer without rights: refused). Replace the old two-person rules in project notes and memory.

## Technical details
- New `src/lib/self-approval-policy.ts`: `approverAllowed({ hasRight, isPreparer })` returns `{ allowed, selfApproved }`. Replaces `capitalCallSegregationError`, the `preparers.includes(me)` branches in `makerCheckerError`, `chainCheck`'s Super Admin self-approve fallback (kept only for logging), and similar checks found in step 1.
- Database functions that compare the reviewer with the creator (for example `review_bank_instruction_version`, verification and match clearances) get migrations that drop the same-person refusal but keep the role check and write `self_approved` to their event rows.
- Events gain `detail.selfApproved: true` where the approver equals the preparer.
- Root and `src/lib/AGENTS.md` rules about maker-checker and separate verifiers are rewritten to the single rule. Memories updated: Core single-approval line, capital-call approval, manual verification entry, Texas Capital accounts, Super Admin self-approval.

## Effect on Flagger
Once this is live, Jenner can approve and publish the $65,181.60 call herself if her account has capital-call approval rights. She or another authorized person can also verify and release the 3219 wire instructions. Publishing still needs those instructions released.
