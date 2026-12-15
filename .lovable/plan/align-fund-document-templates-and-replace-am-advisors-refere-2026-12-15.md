# Align Fund Document Templates and Replace AM Advisors References

## What the Audit Found

Checking the three Harmonious SPV templates (Operating Agreement, Private Placement Memorandum, and Subscription Agreement) turned up these mismatches and old references:

1. **AM Advisors still appears in the active Operating Agreement.**
   Version 1 of the SPV Operating Agreement (the version currently approved and used for new funds) lists "AM Advisors LLC" under Special Managers. Version 2 replaced it with Harmonious and the fund's own entities, but version 2 has not been approved yet. Elsewhere in the app, the "Paid to" example text on the Distributions fee form also says "AM Advisors". Existing Delaware series master names ("AM SPV Fund Management LLC") are real legal entities for those funds and will be left alone.

2. **Management fee wording contradicts between the PPM and Operating Agreement.**
   The PPM fills in the fund's recorded management fee ("The Manager will receive a management fee of {{Management Fee}} percent"). The Operating Agreement hardcodes "The Manager will not receive a management fee" in the main agreement and "The Adviser will not collect a management fee" in Exhibit A (Investment Advisory Agreement).

3. **Administrative Manager name is worded differently across the three templates.**
   - Operating Agreement: "Harmonious Capital Administration" (missing "LLC")
   - PPM: "Harmonious Capital Administration LLC"
   - Subscription Agreement: "Harmonious Capital Administration LLC, a Delaware limited liability company."

4. **Fiscal year end is dynamic in one template and fixed in another.**
   The Operating Agreement fills in the fund's recorded fiscal year end, while the PPM hardcodes "December 31".

5. **Older approved versions still carry retired details and unapproved drafts are waiting.**
   - Operating Agreement: version 1 is approved (still has AM Advisors, fixed details, and red text); version 2 is pending approval.
   - PPM: version 1 is sealed, so there is currently no active approved PPM version; versions 2 and 3 are pending approval.
   - Subscription Agreement: version 1 is approved (still hardcodes `operations@harmoniouscapitaladmin.com`); versions 2 and 3 are pending approval.

6. **Placeholder naming, red text, and minor formatting drift.**
   - The PPM uses unnamed empty blanks (`Tel: {{}}` and `e-mail: {{}}`) instead of labeled phone and email fields.
   - The Subscription Agreement uses `{{Subscription Amount}}` for the fund's minimum investment instead of `{{Minimum Subscription Amount}}`.
   - Both the Operating Agreement (26 places) and Subscription Agreement (2 places) still contain red font styling (`#FF0000`) instead of black text.
   - Minor cleanups: "as the Manager my from time to time designate" (typo for "may") in the Operating Agreement, and extra blank spaces before "Harmonious" in the Subscription Agreement tax disclosure.

## Planned Changes

1. **Publish aligned new versions of all three SPV Word templates** (leaving all earlier versions and every existing or signed fund document untouched):
   - **SPV Operating Agreement (new v3, built from v2):** Keep Special Managers as `{{Administrative Manager}}, {{Special Manager Entities}}` with no AM Advisors reference; align the Administrative Manager definition to `{{Administrative Manager}}, a Delaware limited liability company`; update the Management Fee clause and Exhibit A fee clause to use `{{Management Fee}}` so they match the PPM (displaying 0 percent when a fund charges no fee); convert all red text to black; fix the "my" to "may" typo.
   - **SPV Private Placement Memorandum (new v4, built from v3):** Align the Administrative Manager definition to `{{Administrative Manager}}, a Delaware limited liability company`; replace the hardcoded "December 31" fiscal year end with `{{Fiscal Year End}}`; replace `Tel: {{}}` and `e-mail: {{}}` with `{{Manager Phone}}` and `{{Manager Email}}`; keep all text black.
   - **SPV Subscription Agreement (new v4, built from v3):** Align the Administrative Manager definition to `{{Administrative Manager}}, a Delaware limited liability company`; use `{{Minimum Subscription Amount}}` for the minimum investment definition; convert remaining red text to black; remove the extra spaces before "Harmonious" in the tax disclosure.

2. **Update the "Paid to" placeholder on the Distributions form** from `e.g. AM Advisors` to `e.g. Harmonious` (without altering any recorded historical fee payees or bank statement records).

3. **Keep human approval intact.**
   Each updated template will be added as a new version awaiting approval in Operations → Document Templates. Once you approve the new version of each template, all newly generated SPV documents will use the aligned versions automatically.

## Verification

- Run an automated alignment check against the three generated `.docx` files confirming:
  - Zero occurrences of "AM Advisors" or `harmoniouscapitaladmin.com`
  - Zero red (`FF0000`) text runs
  - Matching Administrative Manager, Management Fee, Carry Percentage, Minimum Investment, Fund Term, Fiscal Year End, and Arbitration Location placeholders across the three templates
  - Every placeholder resolves cleanly through `fillDocx` with `fundTemplateValues` (leaving zero unexpected open blanks)
- Run existing template autofill and document generation unit tests.

## Technical Details

- **Storage & database:** Upload new `.docx` versions to bucket `offering-files` under `templates/<template_id>/` and insert new `pending_approval` rows in `document_template_versions` for:
  - `88ba9e2c-09fd-4f3a-bb8d-9ff025e3bfbc` (SPV Operating Agreement, v3)
  - `d0659664-98b3-4500-a161-0e2206b30ed8` (SPV PPM, v4)
  - `b042bb64-12c3-4951-8af7-206b47fca361` (SPV Subscription Agreement, v4)
- **Code files:**
  - `src/components/fund-distributions.tsx`: change the `Paid to` input placeholder from `e.g. AM Advisors` to `e.g. Harmonious`.
  - `src/lib/docx-autofill.test.ts` (or a focused alignment test): verify placeholder resolution across the aligned template field set, including `0%` and non-zero management fees.
- **Out of scope:** Third-party ILPA model templates, historical/signed `offering_document_versions`, and real Delaware series master names (`AM SPV Fund Management LLC`).