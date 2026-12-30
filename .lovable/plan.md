# Treat wire and ACH on one account as the same bank details

## What I found (read from the 1836 records, nothing changed)

How they were entered
- Every repeated entry was typed in by the investor on their own bank details screen, between Dec 24 and Dec 29, 2026. The only two entered by Harmonious are the approved Asa and Kylasoan entries (Dec 29).
- Each time an investor pressed save, the platform stored a new entry and kept the earlier unconfirmed one as well. A new entry only replaces an earlier one once that earlier one has been approved, so unconfirmed saves pile up.
- The platform compares entries including the payment method, so the same account saved once as wire and once as ACH is stored as two different entries.
- Entries investors saved on their own screen carry no fund, which is why they did not show on the 1836 distribution until linked.

The platform itself does not raise a warning for wire plus ACH. That grouping was mine in the last summary, and it was wrong to present it as something needing a decision.

## What will change

1. Same account, any method, counts once
   - When an investor, fund manager or Harmonious saves bank details for an account already on file for that investor, the platform updates the existing unconfirmed entry (method, routing number, uploaded bank letter) instead of adding another.
   - Wire and ACH for the same account show as one bank account with both methods listed, each with its own routing number where they differ.
   - A different routing number on the same account is treated as normal between wire and ACH and is never called a mismatch.

2. Only real differences are shown for review
   - A different account number, or a different bank, for the same investor is the only thing listed as needing a choice.
   - The Record check card and the distribution "still need information" count follow the same rule.

3. Empty entries cannot be saved
   - First step: confirm how the two blank 1836 entries (Colin Anson, Nicholas Loring, both Dec 28) got through. Then require account and routing numbers before any save.

4. Clean up what is already there for 1836 (one logged step, shown to you before it runs)
   - Fold identical repeats and wire/ACH pairs into the newest entry per account: Adam Patten, Barnbridge Family LP, Jeffrey Fine, Jimmy Saade, Melita Charles, Jeff Chase, Joel Kirsh, Tawnya Anderson, Khalid Almoosa.
   - Retire the two blank entries.
   - Retire the investor's own earlier unconfirmed entry for Asa and Kylasoan, since the approved one is in use.
   - Older entries are kept as history, never deleted. All stay unconfirmed until someone confirms them. No approvals, amounts, waiting periods or payments change.

## Not changing
- Confirmation of bank details, the waiting period, approvals and payment recording.
- Anything already approved or attached to a payment.

## Technical details
- `destinationFingerprint` in `src/lib/distributions-model.ts` includes `method`; add an account-level key (account number + beneficiary, method and routing excluded) used for same-account matching, keeping the existing fingerprint for payment evidence.
- `requestPaymentInstruction` in `src/lib/distributions.server.ts` only supersedes a previous approved row; extend it to supersede the owner's open `pending_verification` rows with the same account key, and reject a destination with no account or routing number in the validator.
- Group by account key in the readers used by `payout-details-confirm.server.ts`, `infoStateForBatch` and `fund-record-check.server.ts`.
- Tests: wire then ACH on one account yields one open entry; different account yields a review item; blank destination refused.
- Data cleanup as a single guarded SQL statement (pending, unverified, no line or payment reference) with one `distribution_events` audit row per retired entry.
