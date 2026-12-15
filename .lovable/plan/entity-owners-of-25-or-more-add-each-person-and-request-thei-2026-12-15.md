# Entity owners of 25% or more: add each person and request their identity check

## What changes for the investor

Today, when someone invests through a company, the form has one free-text box: "Owners of 25% or more (name, ownership %, date of birth)". Nothing happens with what is typed there, so no owner is ever asked to verify.

That box is replaced with an "Owners of 25% or more" list:

- "Add an owner" opens a short row: first name, last name, email, phone number, ownership %.
- "This is me" fills the row with the signed-in person's own details, so they are not asked to verify a second time.
- Several owners can be added. Each must be 25% or more, and the total cannot pass 100%.
- "No one owns 25% or more" is a tick box for companies with no such owner. The person who controls or signs still has to be named, as today.
- Name, email, phone and percentage are required on every row. The form says plainly which one is missing.

The same list appears in both places the entity form is shown (the investment page and the fund-link onboarding page), so they never disagree.

## What happens when they save

For each owner added:

1. The person is saved as an owner of that company with their percentage, email and phone, using the same owners-and-signers records staff and fund managers already see on the investor record.
2. An identity check request is emailed to that person straight away. The email comes from Harmonious, explains that they were named as an owner of the investing company, and links to the check.
3. The investor sees each owner listed with a plain status: "Identity check sent", "Verified", or "Email could not be sent, try again", plus a "Send again" button.

The investment's Verification step already stays open until every listed owner is verified, so no new rule is needed there. Staff and fund managers see the same owners and statuses on the investor record, and can resend from there as they can today.

## Safeguards kept

- If an owner looks like someone already on file, the existing duplicate review opens for Harmonious. Nobody is merged or reused silently, and the investor is told nothing about the other record.
- An owner already verified is not sent a new check.
- "Send again" is limited per person per day so an owner cannot be flooded.
- Owners can be added or changed by the investor only before signing or funding starts. After that it goes through Harmonious, as today.
- Date of birth and tax ID are no longer typed by the investor for owners. They come from the owner's own identity check.
- Companies already saved with typed text in the old box keep that text as history. Their investment page shows the new list with a prompt to add the owners properly.

## Technical details

- `src/lib/kyc-fields.ts`: remove the `beneficial_owners` free-text field from `ENTITY`; add a pure `validateOwners(rows, noneOver25)` (required fields, email format, 25 to 100 each, sum at most 100, at least one row unless `noneOver25`). Keep reading legacy `details.kyc.beneficial_owners` in `subscription-prefill.ts`.
- New shared component `src/components/entity-owners-editor.tsx` used by `AboutYou` in `investor-onboarding-journey.tsx` and the profile form in `onboard-portal.tsx`.
- `chooseProfile` in `src/lib/investor-onboarding.server.ts`: accept `create.owners` and `create.noOwnersOver25`; validate server-side with `validateOwners`; after the profile insert, for each owner call `addRelatedPerson` (role `beneficial_owner`, `ownershipPercent`, `entrySource: "investor"`), write phone through `writeRelatedPersonDetails`, then `sendPersonKycLink`. A "This is me" row links the investor's own person instead of creating one. Email failure never rolls back the saved owner. Store `details.kyc.no_owners_over_25` when ticked. Log an onboarding event per owner (no contact details in the payload).
- New investor-callable server functions in `src/lib/investor-onboarding.functions.ts` backed by `assertInvestorOwns`: `addEntityOwner`, `resendOwnerIdentityCheck` (daily cap, skips approved) and `listEntityOwners` (name, percent, status only), all refused once the investor edit window has closed. `editRelatedParty` keeps refusing the investor role; this is a separate narrow path limited to owners on the investor's own profile.
- `sendPersonKycLink`: optional context so the email intro names the investing company and the fund. No outside platform is named.
- Readiness: `beneficial_owners` in `investor-onboarding-model.ts` treats an entity with zero owners as missing unless `no_owners_over_25` is recorded; call `reconcileAfter` after each add.
- No schema change: `persons.phone`, `investment_profile_relationships.ownership_percent` and `person_kyc_requests` already exist.
- Tests: `validateOwners` rules, and that an entity with no owners and no tick stays incomplete. Rule added to `src/lib/AGENTS.md`; memory note saved for the owner rule.

## Optional ideas

- Use the same add-a-person list for trustees on trusts and for the person who controls or signs, replacing those free-text boxes too.
- Let the investor run an owner's check for them with the helper-run ID check when the owner cannot do it alone.
