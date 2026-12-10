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
- **Carry goes to the general partner, not as a fee.** Carry is figured on the gain from the sale: sale total minus what the fund paid for those shares, times the carry percentage. When there's no gain, carry is $0. It shows as its own line, "Carried interest to the general partner".
- **Distribution sheet (PDF and Excel):** a "Fees and deductions" table shows each line, its amount, and whether it was paid (with the date) or deducted. The total to investors follows.

## Carry terms on file
Trail Post Ventures RB LP has **no carry terms and no fund agreement saved** in the platform. The only file is the investor spreadsheet. Until the carry percentage and the cost of the Rumpl shares are recorded, the carry line stays at "Carry terms needed". Nothing is guessed.

## Technical details
- New table `distribution_deductions` (batch_id, kind: harmonious_fee | k1_fee | carry | legal | other, label, amount_cents, paid_on, deducted bool, note, created_by, append-style updates logged). RLS matches `distribution_batches` (staff and that fund's managers read, writes through server functions only).
- Backfill: each existing batch's `harmonious_fee_cents`/`fee_paid_on` becomes a harmonious_fee line. Those columns stay, kept in sync as the Harmonious fee.
- `setupDistribution` subtracts unpaid deductions from the declared amount before `proposeDistribution` splits it. A server function saves the deduction list on drafts and re-splits the lines. It is refused after approval.
- Carry: pure `carryCents({ saleTotalCents, costBasisCents, carryBps })` in `distributions-inkind-model.ts`, with tests (gain, loss → 0, missing terms → null). It reads carry from `fund_fee_terms.carry_pct` / `waterfall_terms.carry_pct` and cost basis from the portfolio asset when they're recorded.
- `distribution-sheet-pdf.ts` and the Excel export render the deductions.
