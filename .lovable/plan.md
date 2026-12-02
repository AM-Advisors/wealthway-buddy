# Capital calls: exact amounts per investor, opt-outs and fees

## What changes for the person preparing a call
1. **New way to split the amount: "Exact amount for each investor".** Every investor gets their own box. Type any amount, cents included (for example $12,345.67). The total updates as you type.
2. **Investors who aren't taking part.** Each investor has a "Taking part" switch. Switch it off and they owe nothing on this call. They stay on the call's record marked "Not taking part", so the history shows they were left out on purpose. This works with every split method, not only exact amounts.
3. **Fees added to the call.** A "Fees" area lets you add one or more fee lines, such as a management fee, administration fee or wire fee. Each fee line uses one of these:
   - **Fixed:** the same dollar amount for each investor taking part.
   - **Percentage:** a percent of each investor's called amount.
   - **Pro rata:** one fee total, split across investors by their commitment.
   - **Custom:** you type the fee for each investor.
4. **Check before saving.** The preview shows, per investor: capital called, each fee, and the final amount due, all to the cent. A total row shows capital, fees and the grand total.
5. **What investors see.** On their call they see the capital amount, each fee by name and the final amount due, with the same wire instructions as today.

## What stays the same
- Prepare, send for review, approve and publish work as now; approval still comes from someone other than the preparer.
- Existing calls and their amounts are untouched.
- Payments are still matched by a person; nothing moves money.
- The amount due a payment is matched against is the final amount, including fees.

## Technical details
- Migration (additive): on `capital_call_lines` add `participating boolean not null default true`, `fee_cents bigint not null default 0`, `total_due_cents bigint` (backfilled = called_cents). New table `capital_call_fees` (id, capital_call_id, label, method `fixed|percentage|pro_rata|custom`, fixed_cents, percentage_bps (supports two decimals, e.g. 1.25% = 125), total_cents) and `capital_call_line_fees` (line_id, fee_id, amount_cents). Grants + RLS mirror `capital_call_lines` policies.
- `capital-calls-model.ts`: new basis `exact_per_investor` taking `{ positionId → cents }`; `excludedPositionIds` filter applied before every basis (excluded lines get 0 and `participating=false`); `computeCallFees()` with integer-cent math — percentage rounds half-up per line, pro rata reuses `splitProRata` largest-remainder so the split sums exactly to the fee total. Exact amounts still capped at unfunded commitment, with a clear message when an entry exceeds it.
- `prepareCapitalCall` / `previewCapitalCall` accept the new inputs; publish check verifies sum of lines + fees equals call total; `total_called_cents` stays capital only, new `total_fees_cents` on `capital_calls`. Expected receipts use `total_due_cents`.
- `capital-calls-card.tsx`: per-investor table with participation switch, exact-amount inputs (cents-safe parsing), fee editor, preview totals. Investor call view lists fee lines.
- Tests in `capital-calls-model.test.ts`: exact cents preserved ($12,345.67 stays 1234567), excluded investor owes 0, each fee method, pro-rata fee sums exactly to its total, final amount = capital + fees.
- Rule added to `src/lib/AGENTS.md`.

## Open question
- Fees are assumed to be added on top of the capital called (investor wires capital + fees). If fees should instead come out of the called amount, the plan changes only in how the final amount is computed.
