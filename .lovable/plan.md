# Service fees and carry on distributions

## What changes
- **One "Fees and deductions" list** on the New distribution form and on an open draft. It replaces the single fee box. Each line has an amount, an optional note and an **Already paid** checkbox with a date.
  - **Harmonious distribution fee**: always there, standard $2,500, editable. A lower amount still needs CEO or CRO approval.
  - **K-1 preparation fee**: always offered on every distribution. Tick it to add it, standard $2,500, editable.
  - **Carried interest**: worked out from the fund's carry terms (see below). You can review or override it, with a reason.
  - **Legal fees**: amount you type in.
  - **Other**: as many lines as you need, each with a description, for example the California Franchise fee.
- **Two kinds of line:**
  - **Already paid**: recorded only, nothing changes for investors. This fits Rumpl, where the $5,600 left the account on November 13.
  - **Not yet paid**: taken out of the cash before it's split, so investors get the net amount.
  The form shows: cash available, minus unpaid deductions, equals the amount split among investors.
- **Carried interest follows the fund agreement (Section 8.01).** For each investor, money first goes 100% back to them until they've received their full capital contribution. After that, any balance splits 80% to the investor and 20% to the general partner, Trail Post Ventures Management, LLC. The app tracks each investor's cumulative distributions, so carry starts only once that investor has been fully paid back. It shows as its own line, "Carried interest to the general partner", and can be overridden with a reason.
- **Distribution sheet (PDF and Excel):** a "Fees and deductions" table shows each line, its amount, and whether it was paid (with the date) or deducted. The total to investors follows.

## What the fund agreement says
- **Carry:** 20% to the general partner, but only after each investor has received their capital contribution back (Section 8.01).
- **Management fee:** one-time 6.7% up front, $25,000 total (Section 3.03(b)). This was already charged, so it isn't a distribution fee.
- **Fund expenses:** capital account maintenance, books and records, and tax preparation are paid by the limited partners (Section 3.03(a)). This supports deducting the K-1 and distribution fees.
- **Split basis:** each investor's capital contribution in Schedule A, $375,000 total.

## Rumpl result
$65,815.90 is far below the $375,000 contributed, so **carry is $0** and all of it is return of capital.

## Correction needed first: investor amounts
Schedule A doesn't match the amounts I recorded when admitting the 11 investors ($348,900, taken from their funded amounts). Some percentages differ, for example Hippo Health 29.33% in the agreement against 29.08% recorded, and Bentley Hall 6.67% against 7.47%. The plan records the **Schedule A capital contributions** as each investor's contribution, adding a logged correction that keeps the earlier entry as history, so the Rumpl split follows the agreement:

| Investor | Contribution | Share | Rumpl ($65,815.90) |
|---|---|---|---|
| Hippo Health Holdings, LLC | $110,000 | 29.33% | $19,305.99 |
| Mindel Living Trust | $95,000 | 25.33% | $16,673.36 |
| William Plumpton | $50,000 | 13.33% | $8,775.45 |
| Patrick McDonald | $25,000 | 6.67% | $4,387.73 |
| Hall Family Trust (Bentley Hall) | $25,000 | 6.67% | $4,387.73 |
| Adam Simons | $15,000 | 4.00% | $2,632.64 |
| Chris Neils | $15,000 | 4.00% | $2,632.64 |
| Aaron Goldman | $10,000 | 2.67% | $1,755.09 |
| Lou Sokolovskiy | $10,000 | 2.67% | $1,755.09 |
| Davidson Family Trust | $10,000 | 2.67% | $1,755.09 |
| Anna Goldin | $10,000 | 2.67% | $1,755.09 |

The agreement is also saved to the fund's Documents, so the terms are on file.

## Technical details
- New table `distribution_deductions` (batch_id, kind: harmonious_fee | k1_fee | carry | legal | other, label, amount_cents, paid_on, deducted bool, note, created_by, append-style updates logged). RLS matches `distribution_batches` (staff and that fund's managers read, writes through server functions only).
- Backfill: each existing batch's `harmonious_fee_cents`/`fee_paid_on` becomes a harmonious_fee line. Those columns stay, kept in sync as the Harmonious fee.
- `setupDistribution` subtracts unpaid deductions from the declared amount before `proposeDistribution` splits it. A server function saves the deduction list on drafts and re-splits the lines. It is refused after approval.
- Carry: pure `lpWaterfall({ amountCents, contributedCents, priorDistributedCents, carryBps })` returns { lp, gp } per investor (return of capital, then 80/20). Tests cover: all return of capital, crossing the threshold mid-distribution, and fully past it. The carry rate (2000 bps) is saved in `waterfall_terms` for this fund, citing Section 8.01. Prior distributions are read from completed distribution lines.
- Data correction: append `commitment_events` adjustments so each position's contribution equals its Schedule A amount (dedupe-keyed, noted "LPA Schedule A"). Original events are kept. Upload the LPA to fund files.
- `distribution-sheet-pdf.ts` and the Excel export render the deductions.
