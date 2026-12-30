# Pay investors in groups, and see full bank instructions before confirming

## What you will be able to do

### 1. Group investors for payment
On the distribution's investor list:

- Tick one, several or all investors (a "select all shown" box works with the search and filters).
- Choose one of two actions for the ticked investors:
  - **Pay now**: puts them in a "Paying now" group so they can be paid individually, ahead of everyone else.
  - **Pay on a date**: pick any date; they move into a group for that date. A new date is added to the distribution's payment dates if it is not already there.
- **Remove from group** puts them back in the general list.
- Groups show at the top with the investor count and total, for example "Jan 5, 2027 · 12 investors · $310,400.00", each with who is ready and who is still waiting on bank details or other items.
- **Download bank file** and **Record payment as sent** work per group, so one group can go out without touching the rest. A single investor can still be paid on their own from their row.

This stays a plan for people to follow, as today: the platform never moves money. Each payment is still made at the bank by a person and then recorded, and every existing check (approval, confirmed bank details, waiting period, identity, tax form, holds) still applies to each investor in a group. An investor who is not ready stays in the group, marked with what is missing, and is skipped in that group's bank file.

### 2. See full bank instructions and uploaded files before confirming
A **View full instructions** panel, in two places:

- On each investor's record (Details, "Where your money is sent" section).
- On each investor's row in the distribution.

The panel shows, for each saved account:

- Account holder name, bank name, full account number, full routing number (wire and ACH routing shown separately when both are saved for the same account), SWIFT and custodian account where given, country and currency.
- Who entered it, when, and from which login (investor or fund manager).
- Every uploaded file for that account (wire instruction letter, screenshot, voided check), opening in place.
- Earlier versions, collapsed, for comparison.
- The existing **Confirm** action directly under the details, so you can compare and confirm in one place.

Full numbers are hidden until you press **Show full numbers**. Harmonious and the manager of that exact fund can open them; each opening is logged with who and when. Investors continue to see only their own.

## What does not change
- Who may approve a distribution, confirm bank details or record a payment.
- Waiting periods, identity and tax-form checks, holds.
- Amounts, existing confirmations and payment history.
- Investors' own choice of date where the fund allows it; a date the team sets for an investor replaces it, as it does today.
- No emails are sent by grouping investors.

## Technical details
- Schema (additive): `distribution_lines.payout_group` text (`now` or null), reusing existing `payout_date_choice` for dated groups; append-only events `distribution_payout_group_set`. No drops.
- `distribution-payout-timing.ts`: extend `payoutGroups` with a "Paying now" group and team-assigned dates outside `set_dates` timing; `payoutDateChoiceError` allows a team-set date not yet in `payout_dates` (added to `payout_dates` in the same save). Unit tests for both.
- New server function `setPayoutGroup(lineIds[], { now | date | clear })` in `distributions.server.ts`, authorized by the existing `assertCan(..., "prepare")`, refusing paid lines and closed batches, one event per line.
- `distributionBankFileFn` accepts optional `lineIds`; same authority check and download log, skips lines failing `executionBlockers`.
- New server function `fullPaymentInstructions(onboardingId | lineId)`: Harmonious or exact-fund manager via `fundMembershipAllows`; returns masked data by default and full `secured_details` only on an explicit reveal call that writes a `payment_instruction_viewed` event. Includes fund-less investor entries (same scope as the recent fix) and uses `currentBankAccounts` so wire and ACH on one account show once.
- UI: selection column and group bar in `fund-distributions.tsx`; shared `BankInstructionsPanel` used by `confirm-payout-details.tsx` (investor record) and the distribution row; reuses `payoutInstructionDocumentUrl` for files.
- QA sandbox mock entries for the new functions; tests for authorization, reveal logging, group bank file subset.
