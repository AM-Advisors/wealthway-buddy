# Align 1836 bank-line counts

## Current finding

- The fund is **1836 HC1 MASTER, LLC (Series 1)**.
- It has **412 bank lines**. Overview & books reads the full set and reports **28** under its current **Unmatched bank lines** calculation.
- Bank activity loads only the newest **300** lines. Exactly **3** of those 28 lines are in that loaded set; the other **25** are older lines outside the 300-line read.
- All **412** bank lines have a live books category. The 28 are not missing categories; they have no Related to assignment or other link used by the Overview calculation.
- The three currently loaded lines are Black Dog CRE1 LLC on 2026-04-27, Black Dog CRE1 LLC on 2025-09-18, and Brown Dog CRE1 LLC on 2025-05-14. Each is categorized as Capital contribution and has no investor, vendor or asset assignment.

## Proposed change

1. Give Overview & books and Bank activity one shared, full-fund bank-line summary with separate counts for **No category** and **Not assigned**.
2. Keep the Bank activity list manageable with paging, but calculate its summary from every fund line and make older lines reachable instead of limiting the underlying read to 300.
3. Change the Overview label and its linked review path to describe the actual condition, **Not assigned** or **No Related to**, rather than implying that categorized lines are absent from the books.
4. Keep **Nothing set yet** as the stricter view for lines with neither a category nor an assignment.

## Verification

- Use 1836 as the regression case: 412 total lines, 28 not assigned, 0 without a live category, and all 28 reachable from Bank activity.
- Check the three currently visible lines and several older lines, including lines with a category but no assignment.
- Confirm that no funding count, receipt, approval, access rule or signed record changes.

## Technical details

- Reuse the existing bank-line readers and assignment helpers; do not create a second receipt or funding process.
- Update the summary readers in `src/lib/fund-books.server.ts` and `src/lib/fund-tabs.server.ts`, the shared filters in `src/lib/bank-activity-model.ts`, and the two fund money screens.
- Add focused tests for full-fund counts, the 300-line boundary, category-versus-assignment status and read-only rendering.
- No schema change and no automatic assignment or historical correction.

No records have been changed while investigating this mismatch.
