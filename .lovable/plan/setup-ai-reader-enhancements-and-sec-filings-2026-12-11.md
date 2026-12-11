# Setup AI reader: enhancements and SEC filings

## What it does today

- Already reads PDF, JPG, PNG and WEBP photos (up to 10 MB each, 30 files), uploaded or from a Google link. The plan only makes this clearer on screen ("PDF, JPG or PNG").
- Recognizes: Operating Agreement, Subscription Agreement, PPM, side letter, EIN letter, SS-4, wire instructions, formation certificate, term sheet, investor questionnaire, other.
- It does not recognize SEC filings yet. A Form D would be read as "Other" and most of its details ignored.

## 1. SEC filings

Add these document types: **Form D** (original and amendments), **Form ID / EDGAR access confirmation**, **Blue Sky state notice filings**.
From a Form D it suggests, each with Approve / Update / Deny:

- CIK number, file number, filing date, original or amendment
- Date of first sale, total offering amount, amount sold, amount remaining
- Exemption claimed (506(b), 506(c), etc.), minimum investment, number of investors (accredited / non-accredited)
- Related persons (names and roles), sales commissions and finder's fees, issuer address and state of formation
Where it goes: existing Compliance / Form D records for that fund, never filed or sent. Nothing is submitted to the SEC or any state. The first-sale date shows as recorded fact only after approval.
Existing CIK and Form D records are not overwritten; a difference is shown as a conflict to approve or deny.

## 2. Reader improvements

- **Conflicts across documents**: when the OA and PPM disagree (fee, carry, minimum), show both with file and page side by side and require a choice.
- **Approve all matching**: one button to approve every detail that already equals Setup or has a single, agreeing source. Fees still go in as drafts.
- **Missing checklist**: after reading, list required Setup details no document supplied (from the template-required list), so the manager knows what is left.
- **Photo quality warning**: blurry, cropped or rotated photos get a plain "Retake this photo" note instead of silent gaps.
- **Multi-page photos**: several photos of the same document can be grouped and read as one document.
- **Remember sources**: each approved detail keeps its file and page so anyone can open the source later.
- **Plain summary at the end**: "14 details approved, 2 conflicts left, 3 documents filed, Form D dates recorded".

## Unchanged

- Bank account numbers and tax ID numbers are read and stored.
- Nothing saves without a person's approval; no filing, payment or email is automated.
- Same people can use it (staff and the fund's own Self Serve managers).

## Technical details

- `fund-doc-extract-model.ts`: add `form_d`, `form_id`, `blue_sky_notice` to `DOC_KINDS`/labels; new field group `sec` with keys (cik, fileNumber, firstSaleDate, totalOfferingAmount, amountSold, exemption, investorCounts, relatedPersons, commissions); prompt text for each. CIK is not a redacted tax number.
- Targets: write via existing regulatory filing / CIK readers (`regulatory-filings-model.ts`) through `applyFundSetupSuggestion` with stale-value guard; new target `regulatory`.
- Conflict view uses existing merged-candidate data in `FundFieldReview`; "Approve all matching" loops the same apply call.
- Missing checklist reuses the template-required details rule.
- Image grouping: client-side merge of selected photos into one read request.
- Tests: Form D fields map to the right records, existing CIK not overwritten, conflicts require a choice, tax/bank numbers still redacted.

## Optional ideas

- Read EDGAR filings directly from a pasted sec.gov link.