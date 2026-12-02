# Capital call fixes (Jenner's report)

## What's wrong
1. **Cents off, call $9 short.** "Percent of each commitment" is stored as whole hundredths of a percent, so 23.7024% is quietly rounded to 23.70%. Darren gets $5,925.00 instead of $5,925.60, Randi $23,700.00 instead of $23,702.40, Larry $59,250.00 instead of $59,256.00. That's $8.40 short in total, the "$9" Jenner saw. He did nothing wrong.
2. **"invalid input syntax for type uuid: null" on Save draft.** When an investor in the fund has no login yet, their missing account is turned into the text "null" and saved as if it were an ID. The save then fails.
3. **Only Save draft shows.** This part works as designed: you save the draft first, and then Send for review appears on the saved call. I'll make that clear on the form.

## Changes
- Let the percent take up to 6 decimal places and work out each investor's amount from the exact percent, rounded to the cent only at the end. Saved calls keep their recorded numbers.
- Show the exact percent and the calculated total beside the field, so the total can be checked before saving.
- Leave a missing investor account empty instead of saving the text "null", for every investor ID on the call (investor, profile, position, onboarding).
- Add a line under Save draft: "After saving, use Send for review to send it for approval."
- Approval, publishing and payment rules stay the same.

## Technical details
- Add a `percentage_micro` column (percent × 1,000,000, bigint) to `capital_calls`, keep `percentage_bps` for existing rows. `computeCallLines` uses it when present: `round(commitmentCents * micro / 100_000_000)`. Form: `Math.round(pct * 1e6)`; validator allows up to 100,000,000.
- `capital-calls.server.ts` snapshot (around line 243): `investorUserId: row.investor_user_id ? String(...) : null`, and the same guard for every `String(x)` of a nullable ID.
- Tests in `capital-calls-model.test.ts`: 23.7024% of $25,000 / $100,000 / $250,000 → $5,925.60 / $23,702.40 / $59,256.00; a snapshot investor with no user ID saves as null.
