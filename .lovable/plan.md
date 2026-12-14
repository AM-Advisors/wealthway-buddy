# Distribution sheet: proposed wording until paid

Applies to the in-app sheet preview, the downloaded PDF and the per-investor statements. No change to payout math, allocations, approvals or payment records.

## 1. Dates
- Prepared date stays as recorded (Rumpl: December 10, 2026).
- Planned distribution: shows the planned date only when someone has set one; otherwise "To be confirmed with fund manager" (replaces "Not set").
- New drafts no longer pre-fill the planned date with today's date.
- Rumpl: clear the December 10 placeholder from its planned date so it reads "To be confirmed with fund manager". Nothing else on the draft changes.
- Actual distribution: shows dates from recorded investor payments only; otherwise "Not recorded".

## 2. Wording by status
Before any payment is recorded (draft, in review, approved, not paid):
- "Distributed to investors" becomes "Proposed distribution to investors".
- Fund summary: "If paid as proposed, investors would receive $65,815.90 on $375,000.00 paid in (17.6%), leaving $309,184.10 of capital not yet returned."
- Carry note: "No carried interest is due on this proposed distribution because investors would not yet have received their full capital back."
- Investor table: "Already received" (recorded payments only) shown separately from "Total if paid as proposed".
- "Capital not yet returned" is never labelled gain or loss; the gain/loss column header and footnote say so only when the total exceeds paid in.
- Investor statements: "Proposed amount" and "Planned date: To be confirmed with fund manager".

Once payments are recorded, the current paid wording, actual dates and amounts stay as they are.

## 3. Bank reconciliation and fees (unchanged numbers, clearer layout)
- Bank balance $65,815.90 on December 14 = $501.00 opening + $70,914.90 repurchase proceeds − $5,600.00 single ACH debit posted November 13.
- Under that one debit, list components: $2,000 distribution services, $2,500 final K-1 preparation, $1,100 California franchise tax. Labelled "parts of one bank debit, already paid; not deducted from investors again."
- Record the December 14 balance date on the Rumpl draft (display field only).

## Checks
- Focused tests: a draft with no recorded payments produces proposed wording, "To be confirmed" and "Not recorded"; a paid distribution keeps actual dates and amounts.
- Regenerate the Rumpl preview and PDF: 11 investors, $65,815.90 proposed, no December 10 payout date, no "already received" claim. Nothing approved or released.

## Technical details
- `src/components/distribution-sheet-pdf.ts`: status-aware labels (isPaid = any submitted/confirmed payment), date fallbacks at lines ~111, 161, 287, 303, 340, 349; fee components grouped under the debit.
- `src/components/fund-distributions.tsx`: same fallbacks in list/detail; remove planned-date default in the setup form.
- Data: one update on the Rumpl batch (payment_date → null, bank balance date → 2026-12-14).
