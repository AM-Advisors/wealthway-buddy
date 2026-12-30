# One investor record, one answer on every screen

## What I checked

I looked at Asa Family Investments on its investor page and on the 1836 distribution, and at the saved records behind both. Everything is stored in the same place. The screens disagree because each one works out its own answer from a different piece of the record. Four differences are confirmed:

| What you see | Where | Why it disagrees |
| --- | --- | --- |
| "Provide owners and signers" next to "All required entity details are on file" | Investor page | Harvey Castro is saved as trustee, signer, tax form signer and 99.93% owner. The details card accepts that. The status checklist only looks at the single role word, so it still asks for an owner, a control person and a signer. |
| "Needs: Account setup" | Distribution | The distribution line kept a copy of the sign-in from when it was created, which was blank. The investment itself has had a sign-in since. 23 of the 68 lines on the current distribution have this same gap. |
| "Payment held" and "Nothing missing" under Harvey Castro, while the distribution row shows neither | Distribution | The confirmation list uses the contact person's name and its own list of missing items. The hold itself is real: the investor was asked on December 24 to confirm their details and has not confirmed. The distribution row does not show that hold. |
| "Asa Family Investments LP" and "Asa Family Investments, L.P." | Both | Two saved versions of the name: the short label and the legal name. Screens pick different ones. |

## What will change

1. **Owners and signers: one rule.** The status checklist will use the same rule as the details card. A listed person counts as the control person when they are a trustee, officer, manager or control person, as a signer when marked as a signer, and as an owner when an ownership percentage of 25% or more is saved. Identity checks on those people are still required exactly as today.
2. **Account setup: read the investment, not the old copy.** The distribution will check the investment's current sign-in. When an open line has a blank sign-in and its investment has exactly one, the line is filled in and the change is logged. Paid or closed distributions are not touched.
3. **One list of what is missing.** The confirmation list and the distribution row will use the same list of outstanding items for each investor, so one can never say "Nothing missing" while the other asks for something.
4. **The hold shows in both places.** A distribution row will show "Payment held" and the reason whenever the confirmation list does, with the same Release hold action. No hold is released automatically.
5. **One name.** Investor page, investor list, distribution rows and the confirmation list will show the investing party's legal name first, with the contact person underneath. For Asa that is "Asa Family Investments, L.P." with Harvey Castro as signer.
6. **Changes travel together.** Saving a change on the investor page (people, sign-in, bank details, tax form, identity) will refresh that investor's checklist and their open distribution line at once, so neither screen waits for a later recalculation.
7. **Record check.** The existing Record check card on the fund will list any investor whose screens still disagree after this, so nothing is hidden.

## What will not change

- Approvals, identity checks, bank detail confirmation, waiting periods and payments work as they do now.
- Amounts on the distribution stay the same ($1,973,580 total).
- Signed documents and history keep their original names and values.
- No emails are sent by this work.

## Steps

1. Share the owners and signers rule between the details card and the checklist, with a test using the Asa case (one trustee who signs and owns 99.93%).
2. Change the distribution's account check to the investment's current sign-in, with a test for a line created before the sign-in existed.
3. Make the confirmation list and distribution row read the same outstanding-item list and the same name.
4. Show the hold and its release action on the distribution row.
5. Refresh the checklist and open distribution line after each investor save.
6. Fill the blank sign-in on the 23 open 1836 lines, logged under your name, after showing you the list.
7. Recalculate the 1836 checklists and confirm Asa reads the same on both pages.
8. Check both pages in the preview for Asa and two other investors.

## Technical details

- Owners rule: `missingRelatedRoles` in `src/lib/investor-onboarding-model.ts` compares role strings only; `entityRequirements` in `src/lib/entity-investor-requirements.ts` accepts trustee/officer/manager, the signer flag and ownership. Extend `relatedPeople` with `signer` (already present) and `ownershipPercent`, and derive covered roles from those in one shared pure helper used by both.
- Account: `hasAccount: Boolean(l.investor_user_id)` in `src/lib/distributions.server.ts` (around line 3780) becomes the matched onboarding's `investor_user_id` or the profile's `owner_user_id`, falling back to the line value.
- Missing items: `missingFor` in `src/lib/investor-info-confirmation.server.ts` and the distribution reader both call `missingInfoItems`; route both through one function fed by the same facts.
- Name: one `investingPartyName` helper (profile `legal_name`, then `display_label`, then person name) used by `fundInvestors`, distribution rows and the investor header. Stored `display_label` values are not rewritten.
- Refresh: call `reconcileInvestmentReadiness` and the existing distribution line refresh from the investor-record save paths that do not already do so.
- Data step 6 is a guarded update on `distribution_lines` (batch still open, line unpaid, `investor_user_id` null, exactly one matching investment sign-in) with a `distribution_events` row per line.
- Nothing is published.
