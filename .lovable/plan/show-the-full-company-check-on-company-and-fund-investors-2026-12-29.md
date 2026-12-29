# Show the full company check on company and fund investors

## What is wrong today (confirmed)

- The platform never starts a company check with the verification provider. It only starts checks for people.
- "Run automatic business check" sends the company name and country for a watchlist screening, nothing else.
- Fetching a finished company check uses the address meant for people. Tested on two real company checks: "not found" there, full result at the company address.
- When a company result arrives, only the tax number is kept. The rest is dropped.
- Verification & actions shows two status labels for a company, with no detail.
- 32 company checks were started outside the platform since September 5. None is attached to an investor. 6 hold full results.
- 143 companies and trusts are investing. 10 have a company verification record, none approved.

## Your choice

Lookup first, then a link if needed: the platform looks the company up automatically; a reviewer can send the full link when the lookup is not enough.

## What will be built

1. Automatic company lookup
   - From details already on file (legal name, where it was formed, registration or tax number), the platform looks up the registry record and screens the company.
   - Runs when a reviewer presses "Run automatic business check" on the investor record, and once automatically when the company's details are submitted for review.
   - No extra step for the investor.
   - A lookup never approves anything. It fills in the evidence and leaves the decision with the reviewer, as today.

2. Full check by link, when the lookup is not enough
   - New button on the investor record: "Send full company check".
   - Emails the company's contact one link to confirm registry details, owners and documents. The email comes from Harmonious and names no outside platform.
   - The request carries the investment's reference, so the result lands on the right investor automatically.
   - Shows sent, opened, waiting on the company, finished or expired, with "Send again" when it expires.

3. Full detail under Verification & actions
   A new "Company check" card for investors that are companies, funds or trusts with their own tax ID:
   - Registry record: legal name, registration number, company type, registry status, date formed, registered address, tax number (last 4 only).
   - What the investor told us beside what the registry says, with differences marked.
   - Officers and owners, each with ownership percentage and their own identity check status.
   - Documents received: type, status and whether they matched the registry. No document images.
   - Screening: result, number of possible matches, and each match with the reason it was flagged.
   - Questionnaire answers, when the full check was used.
   - Warnings in plain words, when the check ran, and which method was used.
   - "Still missing" list with how to finish each item.
   - Approve and Send back stay where they are, with the same rules.

4. Fix the fetch
   - Company checks are fetched from the company address, so "Sync verification result" works for them.

5. Keep the full result
   - Each company result is saved with the investor's company record as history. A newer result never erases an older one.

6. Attach the 6 existing results
   - A Harmonious-only list of company checks that arrived with no investor attached.
   - A reviewer picks the investor for each one. The platform may suggest an exact legal-name match but never attaches by itself.
   - No approval is implied by attaching.

7. Who sees it
   - Harmonious, and the managers of that exact fund, matching the existing rule for identity evidence.
   - Investors do not see screening matches or reviewer notes.
   - A manager never decides a check on their own investment.

8. Checks
   - Tests for: lookup result mapping, differences between told and registry values, a later result not erasing an earlier one, fetch address by check type, attach requires an explicit choice, manager limited to their own fund.
   - Fictional walkthrough of the card on desktop and phone.

## What stays the same

- Trusts run under a trustee's SSN still need no company check.
- Each owner of 25% or more still verifies themselves; one verified signer still covers a trust.
- A reviewer still decides every company check. Nothing auto-approves.
- No money, access or signing rule changes.
- Nothing runs against real investors until you publish and someone presses the button.

## Things to know

- The provider charges per company lookup; its documentation says from $2.00 per check, by country and level of detail. The automatic run on submission means one charge per company submitted.
- Registry coverage varies by state and country. Where no registry record is found, the card says so and offers the full link.
- I have not yet tested starting a lookup or a full check. The first step confirms both against the provider with a test company before anything else is built. If the lookup cannot return owners for US companies, the card will show what the registry does return and rely on the owners the investor listed.

## Technical details

- Step 0: confirm with the provider docs and a sandbox call: registry lookup endpoint and tiers, company screening endpoint, `POST /v3/session/` with a company workflow and `vendor_data`, `expected_details` prefill.
- New secret for the company workflow ID (the workflow that produced full results has registry, screening, documents, key people and questionnaire). Add only after you confirm which workflow to use.
- New append-only table `entity_check_results` (profile_id, onboarding_id, method `lookup|link|attached`, session_id, status, summary jsonb, warnings, started_by, created_at), RLS on, service-role writes only, no anon or authenticated grants. Document file links from the provider are not stored.
- `didit.server.ts`: `fetchDiditSessionDecision` falls back to `/v3/session/{id}/decision/` on 404.
- Webhook: match company sessions by `vendor_data` to the stored reference; write a result row; keep the existing tax-number capture; `entity_verifications.kyb_status` moves to `review` only, never `approved`.
- New pure model `entity-check-model.ts` (projection of registry, people, documents, screening, questionnaire; told-versus-registry differences) with tests.
- New server module + server functions for lookup, send link, read card, list and attach unattached results; authorization through existing `assertOnboardingAccess` and `entityDecider`; own-investment refusal reused.
- New component `entity-check-card.tsx`, mounted in the `actions` tab of `investor-record-page.tsx` for entity profiles; `investor-prior-verification.tsx` keeps Approve / Send back and calls the new lookup.
- Email through the existing managed sender with a new template; no provider name in copy.
- QA sandbox fixture for the card; rule added to `src/lib/AGENTS.md`.

## Optional ideas

- Re-run the lookup yearly and flag registry status changes.
- Auto-approve when the registry record matches exactly and screening is clear.
