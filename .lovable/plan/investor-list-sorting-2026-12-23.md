# Investor list sorting

Add sorting to the fund’s Investors list, with the same controls for Harmonious and fund managers.

## What changes

1. Add a **Sort by** control beside Search investors, with Name, Investment date, Investment amount and Progress.
2. Add a direction control: A to Z / Z to A, oldest / newest, lowest / highest, or least / most complete. Start with Name, A to Z.
3. Use the name and investment amount actually shown on each row. Investment date uses the recorded investment date, never the account creation or invitation date. Show the investment date on the row so the ordering is understandable.
4. Progress sorts by the completion fraction behind the existing progress indicator. Missing progress, dates or amounts stay last in both directions. Ties sort by displayed name and a stable record identifier.
5. Keep search, existing filters, Active/Test separation and pending-invitation treatment intact. Sort earlier applications using their recorded equivalents where available; never invent dates or completed progress for invitations.
6. Keep the chosen sort and direction in the page address so reload and return navigation preserve them. Provide phone-friendly controls and keyboard access.

## Technical details

- The primary list is `ManagerFundInvestors`, shared by the fund workspace and its Investors page. It currently filters rows without a sort control.
- Add a small shared, pure sorting helper with tests. Use existing roster progress rather than a second readiness calculation.
- Verify the authorized roster reader’s returned date fields first; expose the existing recorded investment date where needed, without schema or record changes.
- Extend the existing Investors page search validation for optional sort and direction values, preserving current stage, bucket and add values. Support the embedded list without losing the fund workspace’s current tab.
- Apply the same helper to any still-used secondary investor table, using its existing name, amount and step values.
- Keep authorization, totals, funding calculations, approvals, invitations and signed documents unchanged.

## Verification

- Test all four sorting choices in both directions, equal values, zero amounts, missing values and stable ties.
- Test that progress uses the existing completed/total indicator and dates do not fall back to creation dates.
- In fictional QA, exercise sorting together with search, filters, Active/Test views and earlier applications; check desktop and phone layouts.
- Check the latest build result. No live record changes or publishing. Production verification remains pending.
