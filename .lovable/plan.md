# Combine bank review and investor release into one step

## Why there are two steps today
Bank details for a fund go through three separate actions on the Money → Accounts & wires page:
1. **Mark verified** on the bank details version (checks the details are correct).
2. Account status moves to "Account active" (now automatic when verified, after the last fix).
3. **Release instructions to investors** (a separate button and confirmation that makes the wire details visible to investors).

The release step was built as a second gate so wire details could be checked and held back from investors. That conflicts with the rule used everywhere else: one explicit approval by someone with approval rights, who may be the preparer. Verifying the bank details already is that approval, so the release button is a duplicate.

## What changes
- One button on the bank details review: **Verify and release to investors**.
- One confirmation: "These bank details are correct and will be shown to investors on capital calls and funding steps. This does not move money."
- "How verified" stays required, so the record still shows how the details were checked.
- That one action: records the verification (logged as self-approved when the same person entered them), marks the bank account active, and releases the current version to investors.
- The separate **Release instructions to investors** button and the "Existing account is active" box go away from this page.
- When bank details are later changed, the new version is hidden from investors until it is verified the same way. Investors never see unverified details.
- **Return for correction** stays as the other choice on the review.
- Capital calls: once a fund's bank details are verified, **Open to investors** works without any further bank step. The banner on the call points to the one verify button.

## What stays protected
- Only people with approval rights on bank details can verify (Harmonious staff, as today).
- Ownership check (account owner must be the fund or its recorded master) still blocks verification until resolved.
- History of every version, verification and release stays intact.
- No money moves; nothing is sent to investors by email from this step.

## Flagger after the change
Flagger's saved version 1 (Choice Financial Group, ending 3219) can be verified and released in one click, then call 9 can be approved and opened to investors.

## Technical details
- `reviewBankVersion` (`src/lib/fund-setup-phase3.server.ts`): on `verify`, after `review_bank_instruction_version` and `markExistingAccountActive`, call the existing release engine (`releaseBankingInstructions` behind `releaseBankingInstructionsFn`) for the setup, in the same server call; surface a release failure as an error rather than swallowing it, since investors depend on it.
- `src/components/fund-setup-phase3.tsx`: rename the verify button and confirmation text; keep "How verified" required.
- `src/components/bank-instruction-release.tsx`: reduce to a read-only status line ("Released to investors" / "Not yet verified"); remove the release and "Existing account is active" buttons. Keep a re-release action only for the rare stale case where a verified current version is not released (legacy data), labeled the same as the main action.
- Capital call banner in `capital-calls.server.ts` updated to "verify the bank details in Money → Accounts & wires".
- Update AGENTS.md rule: bank verification releases the current version to investors in one step.
- Tests: verify releases the current version; a new unverified version is not visible to investors; ownership mismatch still blocks.
