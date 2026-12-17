# Investors choose their payment date

## What is there today

- The fund manager chooses the timing for each distribution: as each investor is ready, on set dates, or other.
- With set dates, an investor is placed on the next date after their bank details are confirmed. The investor has no say in which date.
- Investors see a distribution only after it is approved. They already provide a verified payout bank account, a share account when shares are distributed, and a tax form (W-9 or W-8) used for withholding.

## What changes

### 1. Investors pick from the fund's dates

On a distribution that uses set dates, each investor sees the dates still ahead on their payout and one button, **Choose my payment date**.

- They pick one date. They can change it until the day before that date, or until their payment is recorded, whichever comes first.
- Dates already passed cannot be picked.
- An investor who picks nothing stays on the next date they are ready for, exactly as today.
- Picking a date never makes a payment. If their bank details are not confirmed by the chosen date, they move to the next date and are told why.

### 2. The fund manager stays in control

- A new switch next to the dates: **Let investors choose their date**, on by default. Turned off, investors only see the planned dates.
- The manager or Harmonious can set or change a date for an investor (for example when the investor replies by email). Every choice is kept with who made it and when.
- If the manager removes a date that investors had picked, those investors are shown as "Needs a new date" and asked to pick again.

### 3. The payment list shows the choices

```text
Jan 15, 2027
  Chose this date, ready (3)
  Chose this date, waiting on bank details (1)
  No choice yet, ready (2)
Jan 31, 2027
  Chose this date, ready (4)
Needs a new date (1)
Paid (5)
```

The distribution sheet and each investor's statement show that investor's own planned date.

## What does not change

- No money moves automatically. Each payment is still made at the bank by a person and recorded here.
- Approval, tax withholding review, balance checks, verified bank details and identity checks stay as they are.
- Amounts are not affected. An investor is paid in full on one date, never split across dates.

## Is there anything else to collect?

These are the gaps I see. None are in this build unless you say so.

For the fund manager to choose:
- **Response deadline**: how many days before each date an investor's choice and bank details must be in. Without it, last-minute changes land on the payments team.
- **If an investor never responds**: keep rolling to the next date (today's behavior), or hold their payment after the last date until they act.
- **Reminders**: whether investors missing bank details or a date choice get reminder emails, and how often.
- **Wire or ACH**: which methods the fund allows, and whether a bank wire charge comes out of the investor's payment or is paid by the fund.

For investors to provide:
- **Date choice** (this build).
- **Confirmation that bank details are still current** before each new distribution, for investors paid before. Today an older verified account is reused without asking.
- **Updated tax form** when the one on file is old or their details changed, since it drives withholding.

One thing I found while checking: the step where an investor confirms where a distribution should go only works before approval, but investors cannot see a distribution until after approval, so that step is never reached. Bank details are still verified through the investor's payout accounts. I can correct this in the same build if you want it.

## Technical details

- Migration (additive): `distribution_batches.investors_choose_date boolean not null default true`; `distribution_lines.payout_date_choice date`, `payout_date_chosen_at timestamptz`, `payout_date_chosen_by uuid`.
- `distribution-payout-timing.ts`: `payoutDateChoiceError()` (set-dates only, date is one of the fund's dates, not past, before cutoff, line unpaid, choosing allowed) and `payoutGroups()` extended to honor a choice, roll forward when not ready, and flag choices whose date was removed. Unit tests per rule.
- Server: `investorChoosePayoutDate` (owner of the line only, approved distribution only) and `setInvestorPayoutDate` behind the existing exact-fund `prepare` check; both logged in `distribution_events`. `setDistributionPayoutTiming` accepts the switch. `executeDistributionPayment` untouched.
- Screens: `investor-distributions.tsx` (date picker limited to the fund's dates), `payout-timing.tsx` (switch, grouped list, set on behalf), sheet and statement PDFs (investor's own planned date).
