# Distribution sheet: pro-rata fees, returns and shares per investor

## What changes
1. **Fees shared pro rata.** Every fee on the distribution (Harmonious fee, K-1, legal, other, including ones already paid by the fund) is split across investors by ownership %. Each investor row and notice shows their share of fees. Fees already paid by the fund are shown for information only: each investor sees their share, but payments are unchanged (Rumpl stays at $65,815.90 total). Unpaid fees keep being deducted before the split, as today.
2. **Original investment and return.** Each investor shows the amount originally paid in, total received to date, and the percentage returned or lost (for example 17.6% returned, 82.4% still unreturned, or a gain above 100%), with a fund total.
3. **Shares per investor.** The shares the fund sold (168,845 for Rumpl) are split by ownership % with whole shares; any leftover shares go to the largest remainders so the column adds up exactly. Shown on the sheet, the Excel file and each investor's notice.

## More additions
- Per-investor "gross before fees, fees, net" columns so each row reconciles to the walk on page one.
- A gain or loss line for the fund overall: total paid in vs total returned.
- A check line under the investor table showing that shares, fees and cash each add up to the totals.
- Excel file gets the same new columns.

## Technical details
- Pure helpers in `src/lib/distributions-inkind-model.ts`: `allocateProRata(totalCents, weights)` (largest remainder) used for fees and for shares; `returnPct(paidIn, received)`. Unit tests for each, using Rumpl figures.
- `distributionSheet` returns per-row `feeShareCents`, `sharesSold` and `returnPct`; weights are the existing ownership percentages.
- `distribution-sheet-pdf.ts` table and notices, plus `exportSheet` in `fund-distributions.tsx`, read those fields.
- No database change; nothing changes signed or approved distributions.
