# Fund managers enter distribution details and investor information

## Goal

A fund manager can enter a distribution's own details and fill in an investor's distribution information on that investor's behalf, for funds they manage. Investors can still enter their own information. Nothing about sending notices, releasing holds or recording payments changes.

## What the fund manager will be able to do

1. **Sale details.** Enter and change shares sold, price per share, sale date, company, share class, buyer and the bank balance figures, until the distribution is approved. Each save is logged with who made it.
2. **Each investor's amount.** Change one investor's amount on the distribution sheet with a written reason, until the distribution is approved. The sheet shows the original calculated amount beside the entered amount and who changed it. The distribution must still add up to the cent before anyone can approve it.
3. **Investor bank details.** Enter an investor's payout bank account, or replace one already on file, from the distribution sheet and the investor's record. This also works for investors who have not created an account yet.
4. **Other information for an investor.** From the same place, correct the investor's mailing address, phone and email (already allowed), choose their payment date, and upload a signed tax form the investor gave them. An uploaded form shows as "review pending", never as certified.

Investors keep their own screens and can enter or change the same information themselves.

## Safeguards that stay

- Bank details entered or replaced by a manager are not usable until Harmonious independently verifies them. A replacement keeps the waiting period before first use, and the earlier account stays on file as history.
- The investor is told at their recorded contact when someone else enters or replaces their bank details.
- A manager who changed an amount or prepared the distribution cannot give its final approval. A second authorized person is still required.
- Approved distributions stay locked. Changes after approval still need a replacement version from Harmonious.
- Only the investor confirms their own information, and only Harmonious releases a payment hold.
- Withholding review, the Harmonious fee, cancelling, the bank file, formal notices and recording payments stay with Harmonious.
- Managers act only on funds they manage and only on investors in that fund. Full account numbers stay hidden after entry.

## Steps

1. Open sale details to exact-fund managers before approval, with a logged entry for each save.
2. Add a manager path for changing one investor's amount: reason required, original amount kept, change shown on the sheet and in the distribution history.
3. Let managers replace an investor's bank details, routed into the existing Harmonious verification and waiting period.
4. Let bank details be saved for an investor who has no account yet, linked to their investment in that fund, and carried over to their account when they create one.
5. Add an "Enter for investor" panel on the distribution sheet row and the investor record, with bank details, payment date, contact details and tax form upload.
6. Show Harmonious which details a manager entered, so stuck or unusual items are visible.
7. Add tests for each rule and try the flow in the fictional QA sandbox on desktop and phone.

## Technical details

- `saveSaleDetails` (`distributions-inkind.server.ts`): accept role `manager` through `distributionAuthority(..., "prepare")`; record a `distribution_events` row. Fee editing (`updateDistributionFee`) is unchanged.
- New `managerAdjustDistributionLine` beside `adjustDistributionLine`: `assertCan(..., "prepare")`, reason minimum as in `manualAdjustmentError`, writes `manual_adjustment_*` with the manager as requester, appends the manager to the batch's preparer chain so `makerCheckerError` blocks self final approval, then `refreshBatchTotals`. Staff path untouched.
- `requestPaymentInstruction`: remove the `managerEntry && previous` refusal; manager replacements always take the high-risk path (`isHighRiskChange`), never waive cooling-off, and send the existing change notice to the investor.
- Investors without an account: `investor_payment_instructions.investor_user_id` and `payment_instruction_changes.investor_user_id` are NOT NULL today. Migration makes both nullable with a check that either `investor_user_id` or `investment_profile_id` plus `offering_id` is set; RLS and grants reviewed in the same migration. `claimPreparedRecords` attaches profile-keyed instructions on sign-up. `payoutDestinationBlockers`, `executionFactsForLine` and `infoStateForBatch` look up by profile when the line has no user.
- Tax form upload reuses `tax-upload-state` (review pending) and the shared document readers.
- UI in `fund-distributions.tsx` (`SaleDetailsBox` editable for managers, amount edit, row panel) and the investor record; QA fixtures under `src/lib/qa-sandbox/`.
- Update `src/lib/AGENTS.md` and the 1836 guide wording only if you ask.

## Not included

- Managers changing the Harmonious fee.
- Managers confirming information or releasing a hold in the investor's place.
- Any change to live 1836 records, emails or publishing.

## Optional ideas

- Let a manager record "confirmed with the investor by phone" with a note, for Harmonious to accept when releasing a hold.
