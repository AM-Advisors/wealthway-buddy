# Distribution payout timing chosen by the fund manager

## What is there today

- A distribution has one optional "Planned distribution date".
- Each investor's payment is made at the bank by a person and then recorded here, one investor at a time. Harmonious never sends money on its own.
- A payment can only be recorded once that investor's bank details are verified and the distribution is approved.
- There is no way for the manager to say how they want the payments timed.

## What changes

### 1. A "When should payments go out?" choice on every distribution

Shown when a distribution is created and on the distribution's own page, with three options:

- **As each investor is ready**: each investor is paid as soon as their bank details are received and verified, without waiting for the others.
- **On set dates**: the manager picks one or more dates from a calendar (add, remove, reorder automatically by date). Investors who are ready by a date are paid on that date; anyone not ready moves to the next date. After the last date, anyone still missing details is listed as "Waiting on bank details".
- **Other**: a short written instruction (for example "Hold until the escrow release is confirmed"), required when chosen.

The fund manager for that fund and Harmonious staff who can prepare distributions may set it. A new distribution starts with the choice the fund used last time. Older distributions keep their single planned date and show "Timing not chosen" until someone picks.

### 2. The payment list follows the choice

On the distribution page, investor payments are grouped so the next action is obvious:

```text
As each investor is ready     On set dates                 Other
---------------------------   --------------------------   ----------------------
Ready to pay now (3)          Jan 15: ready (4)            Manager instruction shown
Waiting on bank details (2)   Jan 31: ready (0)            Ready (5)
Paid (6)                      Waiting on bank details (2)  Waiting on bank details (1)
                              Paid (5)                     Paid (0)
```

- "Planned distribution date" becomes "Planned distribution date(s)" and lists every chosen date.
- The manager's summary shows the same groups with counts and totals only, never bank details.
- Investors see plain wording on their payout: "Paid once your bank details are confirmed", "Planned for Jan 15 or Jan 31", or "Timing to be confirmed by your fund".

### 3. Changing the timing later

The manager can change the choice or the dates until every payment is recorded. Each change is kept in the distribution's history with who changed it and when. Payments already recorded keep their actual dates.

## What does not change

- No money moves automatically on any option or date. A person still makes each transfer at the bank and records it.
- Approval of the distribution, tax withholding review, cash balance checks, verified bank details and identity checks all stay exactly as they are.
- Amounts, fees and each investor's share are not affected by the timing choice.
- Share (in-kind) distributions keep their current steps; the timing choice is shown for information.

## Technical details

- Migration (additive, nullable) on `distribution_batches`: `payout_timing text` (`as_ready` | `set_dates` | `other`, null for legacy), `payout_dates date[]`, `payout_timing_note text`. `payment_date` is kept in step with the earliest chosen date so existing readers and notices keep working.
- Pure model in `distributions-model.ts`: `payoutTimingError()` (dates required and unique for `set_dates`, note required for `other`), `payoutGroups()` (assigns each unpaid line to "ready now", a date, or "waiting" from existing readiness facts) and `investorTimingLabel()`. Unit tests for each rule.
- Server: `proposeDistribution` accepts the timing; new `setDistributionPayoutTiming` behind the existing `assertCan(..., "prepare")` exact-fund check, refused once all payments are recorded, logged with `recordEvent`. `executeDistributionPayment` and its blockers are untouched.
- Screens: `fund-distributions.tsx` (create form, detail header, grouped list), `manager-distributions.tsx`, `investor-distributions.tsx`, using the standard date picker with multiple selection.
- Readers `distributionsWorkspace`, `managerDistributionBoard`, `myDistributions` return the timing fields.

## Optional ideas (not included unless you want them)

- An alert or to-do for the payments team when an investor becomes ready, or on the morning of each set date.
- Letting the manager assign specific investors to specific dates.
