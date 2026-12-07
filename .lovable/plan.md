# One place for a fund's wire instructions

## What we found (Flagger Lane SPV I)
Flagger's banking is stored in four places that don't talk to each other:

```text
1. Bank letter file (Documents)        -> Mercury, checking ending 3219
2. Entered wire details (setup)        -> Choice Financial Group, full numbers saved
3. Bank verification version 1         -> "pending verification", ownership "review required"
4. Capital-call release record         -> empty (nothing released)
```
The capital call reads only #4, so it reports "not released" even though #1 and #2 exist.
The letter (Mercury 3219) and the entered details (Choice Financial) also name different banks.
Someone must confirm which account is correct before anything is released.

## What changes
- One **Wire instructions** card in Money → Bank & accounts shows everything together: the bank letter, the entered details (masked), whether they match the letter's bank and account ending, the verification status, the release status, and what investors and capital calls will see.
- The card shows one clear next step: "Verify these details", "Release to investors", or "The letter and entered details don't match. Check which is right."
- Capital calls stop keeping a separate release. They use the same verified and released bank version that onboarding wires use, so a release on the card covers both.
- Fund setup's Banking box and the capital-call screen link to this card instead of showing their own partial copies.

## What stays the same
- Verification and release still need an authorized Harmonious person, and the person who entered the details can't verify them.
- Full numbers stay encrypted and masked. Managers see masked details only.
- Calls already published keep the instructions they were sent with.
- Nothing is released automatically, including for Flagger.

## Technical details
- Canonical source: `private.offering_bank_instruction_versions` + `offering_wire_release_state` (already used by `get_wire_instructions` and `wireReleaseState`).
- `capital-calls.server.ts`: replace `currentReleasedInstruction` (`funding_instruction_versions`) with a reader of the latest verified, released bank version. Also update the "draft new instructions" path (~line 640) to go through the existing bank-version save/review engine. Keep `funding_instruction_versions` read-only for history on published calls.
- Update `readiness-reasons.ts`, `fund-setup-extras.server.ts` and `fund-duplicate-resolution.server.ts` to read the same source.
- New consolidated card built from `FundBankingReview`/`BankInstructionRelease`, adding the latest `bank_letter` file and a mismatch check (letter bank name/account ending vs entered details, from the statement/letter metadata when available).
- `BankBox` (setup) shows a summary plus a link to the card.
- Tests: capital-call unlock follows the canonical release; unverified or review-required versions stay locked; published calls keep their pinned instructions.
