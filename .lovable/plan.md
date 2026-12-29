# Easier Investor Payment Dates and Clean Distribution Screen

## What changes

### 1. Easy payment date entry for fund managers and Harmonious
- **Inline date picker on every investor row:** When a distribution pays on set dates, each unpaid investor row shows a **Payment date** selector with their current choice (or "Not chosen") and the fund's upcoming set dates, plus a way to clear the choice. Selecting a date saves immediately, records who set it and when, and updates the per-date totals. Paid investors display their date as read-only.
- **Quick way to add another date:** Inside the **Payment timing** section, managers and Harmonious can quickly add a new date to the distribution's set dates if an investor requests one that is not listed yet, without rebuilding the whole timing form.
- **Date picker inside "Enter details":** Add a **Requested payment date** field inside each investor's **Enter details** dialog (right alongside Amount and Bank details), replacing the dead-end note that told people to scroll back up.
- **Remove the unsearchable dropdown:** Replace the old "Set a date for an investor" dropdown at the bottom of Payment timing with the inline row pickers and investor search bar.

### 2. Remove duplicated sections on the distribution screen
Right now, opening a distribution stacks two copies for Harmonious staff and three copies for fund managers (repeating the title, totals, step checklist, investor information requests, and the entire investor list). We will consolidate the open distribution view into one clear, single-pass layout:

1. **Header, summary, progress and downloads (once):** Distribution title, totals, prepared/planned/actual dates, one progress checklist, and PDF/Excel/statements/bank-file buttons.
2. **Approvals and actions (once):** One unified action bar showing only the steps available to the viewer (Manager approval when awaiting manager sign-off, Send for review, Record review / Send to fund managers, Review withholding / Record suggested withholding, Final approval, Cancel distribution, and View history).
3. **Payment timing (once):** Current timing plan, compact per-date investor counts and totals, quick "Add date" control, and "Change timing".
4. **Fees, deductions and sale details (once):** Unchanged editing and summary rules.
5. **Investor information needed (once):** Shown a single time once manager-approved, never duplicated.
6. **Investors and payments (one unified list):** Search by investor name and filter by status or payment date. Each investor appears once with their amounts, **Payment date** picker, identity and bank-detail status, payment status, **Enter details** button, and their available actions (Ask for bank details, Set withholding, Check readiness, Record payment as sent, plus Harmonious-only bank matching, reconciliation approval, reversal, notice publishing, and ledger posting).
7. **Open exceptions (once):** Shown once at the bottom when any exceptions are open.

### Safeguards unchanged
- Setting or changing an investor's payment date is a plan only and never approves, schedules, or sends a payment.
- Every date change continues to be logged with who made it and when, and stays restricted to the distribution's upcoming set dates.
- All existing approval, withholding, bank-detail confirmation, hold, reconciliation, and access rules remain unchanged.
- Standalone distribution pages (`/manager/distributions`, `/ops/distributions`, `/admin/distributions`) keep working as before.

## Technical details
- **`src/components/fund-distributions.tsx`:** Consolidate `DistributionDetail` so it no longer embeds full `ManagerDistributions` and `DistributionsWorkspace` cards beneath itself. Read workspace batch/line/exception data alongside `distributionSheetFn` (matching lines by `lineId`) to render one approval bar, one `DistributionInfoRequests`, one searchable/filterable investor list with inline `setInvestorPayoutDateFn` pickers, and one exceptions section + audit history dialog. Keep manager approval (`managerApproveDistributionFn`) in the single approval bar for client/manager viewers.
- **`src/components/payout-timing.tsx`:** Remove the standalone `SetInvestorDate` dropdown from `PayoutTimingCard`, keep the compact per-date summary groups, and add a lightweight inline "Add date" control for `set_dates` distributions that appends a new date via `setDistributionPayoutTimingFn`.
- **`src/components/distribution-investor-entry.tsx`:** Add an optional **Requested payment date** section inside `EnterForInvestor` (shown when the distribution uses `set_dates` and the investor is unpaid) using `setInvestorPayoutDateFn`, and remove the old sentence pointing users back to the Payment timing section.
- **Verification:** Update the fictional QA sandbox distribution fixture if needed, add/run unit tests covering inline date-picker options/eligibility, and run a Playwright browser walkthrough in `/qa-sandbox` on desktop and mobile widths for both a fund manager and Harmonious view to verify zero duplicated sections and working inline date assignment.