# Let fund managers run 1836 without Harmonious

## Goal
Lyndsey, and any manager of their own fund, can finish every investor and distribution step on the platform. Harmonious keeps the same abilities and can still see what is stuck. The platform still never moves money.

## What the investigation found (read-only, Dec 29)
1836 has 69 investments; 16 are close-ready.

Investor stops:
- 50 owe tax questions and a tax form; 40 have not finished the identity check; about 20 companies and trusts owe owner, signer or formation paperwork.
- 7 are blocked as "received more than expected" against an older commitment. Only Harmonious can clear these.
- 9 screening results, 3 company checks and 1 uploaded tax form are marked as waiting on Harmonious.
- 32 investors have no connected account.

Friction:
- 55 automatic sign-outs across 16 people in three weeks (20 were Lyndsey), and 52 emailed sign-in codes.
- Two recorded screen errors (an invitation link and the investor capital page); cause not yet identified.
- This week's fixes (Money tab, manager approval email, expired invitation links, long purchase terms) are not published.

Distribution (version 2, $1,973,580, 68 recipients): reviewed, waiting for manager approval. Withholding is unreviewed on all 68 lines, no investor bank details are on file, 58 of 67 investors have not confirmed their information. Managers are refused on review, withholding, corrections, cancelling, history, bank-detail checks, hold releases and recording payments.

## Your decisions
All four areas go to managers for their own fund: investor checks, distribution reviews, investor bank details, recording payments. Sign-out timing is still open and is not part of this plan until you answer.

## Steps

### 1. Investor checks
- Managers can clear a screening result, decide a company check and accept an uploaded tax form for investors in their fund, each with a written reason.
- Managers can resolve a "received more than expected" block by choosing one of: raise the commitment to the amount received, or record that the extra belongs to another investment. Signed documents stay untouched; the change is kept as history.
- The checklist says "Fund manager or Harmonious" instead of "Harmonious" for these items, and they appear in the manager's Approvals list with one clear button.

### 2. Distribution reviews
- Managers can record the calculation review, review tax withholding line by line, correct an investor's amount or recipient, cancel or replace a draft, and open the full history.
- A correction after an approval still sets that approval aside and emails managers to approve again (already built).

### 3. Investor bank details
- Managers can confirm an investor's payout bank details as a separate step after they are entered, and release a payment hold for an investor who has not confirmed, with a reason.
- Changing bank details after confirmation requires confirming again.

### 4. Recording payments
- After the fund's bank sends a payment, managers can mark that investor's line as sent, with date, amount and reference. Nothing is sent by the platform.
- Managers can then match it to Bank activity as today.

### 5. One "what's left" screen for managers
- On the fund, a single list of everything open for the fund: each investor's next step, who it waits on, and the button to do it or to remind the investor. Bulk reminders for tax forms and identity checks use the existing reminder emails.

### 6. Bugs and friction
- Find and fix the cause of the two recorded screen errors.
- Refresh the stale readiness labels so the 1836 list matches current records.
- Recommend publishing so the fixes from this week reach Lyndsey.

### 7. Checks
- Tests for each new permission: allowed for the fund's own manager, refused for other funds, for team members without manager rights, and on the manager's own investment.
- A walkthrough on fictional data as a manager, on desktop and phone: clear a check, review withholding, confirm bank details, release a hold, record a payment.

## Safeguards that stay
- Own fund only; never the manager's own investment.
- Every step is a separate, explicit, logged action; when the same person did the earlier step it is logged as self-approved. Reasons are required for clearing flags, releasing holds and corrections.
- Only the investor confirms their own information and signs their own documents.
- No payments, wires, filings or emails of bank details are started by the platform.
- Final approval still checks withholding review, identity and confirmed bank details before amounts lock.
- Nothing is changed on 1836's live records by this work; it changes who may act.

## Technical details
- `canActOnDistribution` in `distributions-model.ts`: allow manager for `review`, `correct`, `cancel`, `resolve_exception`, `execute` (record as sent) and history reads; `assertStaff`-only paths in `distributions.server.ts` (`verifyPaymentInstruction`, `reviewPaymentInstruction`, `approvePaymentInstruction`, `resolveException`, withholding review) move to exact-fund authority via `assertCan`. First step: confirm each function's current guard and any database-level guard (triggers, RLS) that also needs a migration.
- `releasePaymentHold` in `investor-info-confirmation.server.ts`: accept exact-fund manager with reason.
- `decideEntityVerification` / `isVerificationDecider` in `prior-verification.server.ts`, `clearAmlMatches` scope in `account-kyc.server.ts`, tax-form certification review and onboarding exception resolution in `investor-onboarding.server.ts`: add exact-fund manager scope, block self-investment, log via existing audit events and `selfApprove` where the same person prepared.
- Readiness checklist `waitingOn` wording in the readiness model; manager Approvals list via `fund-setup-reviews`.
- Update `financial-controls-regression.test.ts` and related tests whose assertions encode the old staff-only rule; update the fictional QA sandbox fixtures.
- AGENTS.md: one rule recording that these protected steps accept exact-fund managers.

## Optional ideas
- Longer sign-in time for managers (waiting on your answer).
- A weekly email to the manager summarizing what is still open.
