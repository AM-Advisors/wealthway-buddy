# Align investor name, identity and bank status between the investor record and the distribution

## Answer to "same database or schema?"

Yes. Everything is in the same database and the same schema. The break is not two systems; it is that the distribution keeps its own copy of some facts and looks others up by a different link than the investor record does.

What was confirmed today on the current 1836 distribution (68 investors):

- **Name:** each distribution line stores its own copy of the investor name, taken when the draft was made. It is never refreshed. All 68 lines have no link to an investor position, and 25 show a name that differs from the name on the investor's approved ID (for example "Albert Goldrich" vs "Albert Tyler Goldich").
- **Identity:** 28 investors have an approved identity check on their login. For 9 of them that check is not attached to their investor person record. The investor record reads the check from the login; the distribution reads it only from the person record, in three separate places. So those investors show "Identity needed" on the distribution while their own record shows it complete.
- **Bank status:** the saved record is correct (Albert's wire is approved, verified and attached). The "waiting for verification" label was an old copy on screen that did not reload after the details were confirmed elsewhere.
- **Beneficiary name:** Albert's wire names "Goldich Management Services LTD." That is a real difference for a person to confirm, not a platform break.

## Fix

### 1. One identity answer everywhere
- Create one shared lookup that answers "is this investor's identity approved?" using both the person record and the login, with the existing rules unchanged (newest check wins, 120-day window, a later declined or in-review check is never skipped, holds still win).
- Use it in all three distribution places: the investor list badge, the information-request email, and the payment check.
- Going forward, when a login check is approved and the login has exactly one person record, attach the check to that person so the gap does not reopen.

### 2. One name everywhere
- The distribution list shows the same name the investor record shows: verified ID name first, with the entered name as a small "Account:" label when different (the existing rule for staff and manager screens).
- The name stored on the distribution line stays as history. Approved sheets, notices and payment records already issued are not rewritten.
- Bank file beneficiary continues to come from the confirmed bank instruction.

### 3. Bank status always current
- Confirming or linking bank details from the investor record refreshes the distribution list too, and the distribution list reloads when the screen is reopened.

### 4. Show real differences instead of hiding them
- On each distribution row and in Record check, flag only genuine items for a person to confirm: beneficiary name differs from the investor or entity name, or the stored distribution name differs from the verified name. No automatic correction.

### 5. One-time alignment for 1836 (needs your go-ahead when built)
- Attach the 9 approved login checks to their matching person records, only where the login has a single person record; anything ambiguous is listed for you instead.
- Each change logged with your name. No approvals, amounts, bank details or payments change, and no emails are sent.

## Not changed
Approvals, waiting periods, holds, tax-form requests, amounts, signed documents, issued notices and payment history.

## Technical details
- New `src/lib/distribution-identity.server.ts`: `identityForInvestors(db, [{ personId, userId }])` querying `identity_check_results`, `persons`, and `account_identity_checks` by `person_id` OR `user_id`; pure combination stays in `identityEvidenceWithLoginCheck` / `identityEvidenceWithRecentClear`.
- Replace the person-only reads in `distributions.server.ts`: `identityEvidenceForLine` (~1390), workspace rows `identityVerified` (~3370, currently `approvedPersonVerification(personId)`), and `infoStateForBatch` (~3737).
- Display name: resolve per line via onboarding (`offering_id` + `investor_user_id` / `investment_profile_id`) using the existing verified-name helper; return `verifiedName` + `accountName` on sheet and workspace rows; `distribution_lines.display_name` untouched.
- Approval hook: where `account_identity_checks` is set to approved, set `person_id` when exactly one `persons.user_id` matches (logged).
- Query invalidation: `confirm-payout-details.tsx` also invalidates `distribution-sheet` and `distributions-workspace`; enable refetch on mount/focus for the sheet.
- Record check model: add "name differs" and "beneficiary differs" findings.
- Tests: identity by login only, by person only, later declined check, name fallback order, beneficiary-difference rule.
- Data step: one guarded SQL statement for the 9 rows, with audit rows.
