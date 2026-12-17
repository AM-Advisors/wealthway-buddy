# Cleaner financial statements and general ledger, with sharing

## What is there today

- **General ledger**: one wide table of accounts; entries open inside the table as a second small table. Period buttons, date boxes, the download and the corrections tick box all sit in one row. Totals and the "totals agree" line are at the bottom.
- **Financial statements**: three small boxes side by side under two charts, with the liabilities form in the same card. Amounts are not lined up and there is no prior period to compare.
- **Who sees them**: Harmonious, the fund's managers, and auditors with the Banking & books permission already see both screens live. Investors see nothing. Nothing can be sent or handed to anyone, apart from a spreadsheet download of the ledger.
- A statement "package" approval flow exists but has never been used (no packages on any fund).

## What changes

### 1. Financial statements that read like statements

- One period bar at the top, shared by statements and ledger: This quarter, Last quarter, Year to date, Last year, or custom dates.
- Three clearly titled statements, each full width in its own tab: **Balance sheet**, **Income statement**, **Changes in capital**.
- Proper statement layout: section headings (Assets, Liabilities, Partners' capital), indented lines, subtotals with a rule above, totals in bold with a double rule, amounts right-aligned in even columns, negatives in parentheses.
- A **prior period column** beside the current one, with the change.
- Income and expenses broken out by category instead of one line each; click a line to open the ledger entries behind it.
- Charts move to a "Charts" tab; the liabilities list moves to its own section below, so the statements stay uncluttered.
- A plain header on every statement: fund name, statement name, period, "Draft" or "Approved on (date)".

### 2. A general ledger that is easy to scan

- Summary strip at the top: opening cash, money in, money out, closing cash, and the "totals agree" check.
- Accounts grouped under headings (Assets, Liabilities, Capital, Income, Expenses) with a subtotal per group.
- Entries open in a full-width panel under the account with a sticky header, running balance, larger text and even date and amount columns.
- A search box (description, category, amount) and a filter for account group; "Show corrections" moves into a Filters menu.
- On a phone, each entry becomes a short card instead of a squeezed table.
- Downloads: spreadsheet (as today) plus a print-ready PDF.

### 3. Share

A **Share** button on both screens opens one window:

```text
Share: [x] Financial statements   [ ] General ledger
Period: Jan 1, 2026 to Dec 31, 2026
With:   [ ] Fund managers   [ ] Auditors   [ ] Investors   [ ] Someone else (email)
Note to include (optional)
                                   [Send for approval]  or  [Approve and share]
```

- What is shared is a **dated copy**, fixed at that moment. Later bookkeeping changes never alter a copy already shared; a corrected version is shared as a new copy and the old one is marked replaced.
- **One approval**, from the fund's manager or a Harmonious person with approval rights. The preparer may approve their own when they have that right, logged as self-approved.
- **Fund managers and auditors** get an email with a link to the copy inside their existing fund view. Auditors must already have the Banking & books permission; sharing does not grant access.
- **Investors** get an email notice with no figures, and the copy appears under Reports in their account. Only investors in that fund.
- **Someone else** (lender, outside accountant): a private link that needs the emailed code to open, expires after 30 days and can be turned off at any time.
- A **Shared copies** list on the fund shows each copy, who approved it, who it went to, who has opened it, and a "Stop sharing" action. Copies are never deleted.

### 4. Protecting investors in the shared ledger

You chose to let investors receive the general ledger. Capital contribution and distribution entries carry their own bank text (205 different descriptions across 251 entries), which can identify other investors and their amounts. In any copy shared with investors or someone outside the fund:

- contribution and distribution entries show the date, amount and "Capital contribution" or "Distribution" only, with the bank text removed;
- everything else (expenses, fees, purchases, income) shows in full.

Fund managers and auditors receive the full ledger. If you would rather investors see every line as recorded, tell me and I will take this out.

## What does not change

- Figures still come only from Bookkeeping, approved asset values and recorded liabilities. Nobody types statement numbers in.
- Who can add or correct entries, and Harmonious approval of NAV and financial review reports.
- Sharing never grants a login, a permission or fund access, and never files or sends money.

## Technical details

- Pure model additions in `fund-ledger-model.ts` / `fund-report-model.ts`: grouped accounts with subtotals, comparative period, category breakdown, `redactLedgerForAudience()`; unit tests for each, including that redacted copies contain no contribution or distribution text.
- New `financial_shares` (fund, kinds, period, frozen snapshot JSON, status draft/pending/approved/replaced/stopped, prepared/approved by, self-approved flag) and `financial_share_recipients` (audience, user or email, opened at, token hash for outside links); service-role only, read through server functions; append-only events table. Snapshot rows immutable by trigger once approved.
- Server: `fund-shares.server.ts` with prepare, approve (exact-fund manager or staff approve capability via existing `ops-capabilities`), stop, list, open; investor reads check an active position in that fund; auditor reads reuse `assertFundBankingRead`; outside links served by a public route that verifies token plus emailed code and returns only the redacted snapshot.
- Emails through the existing template sender, from Harmonious, no figures in the body.
- Screens: rebuild `books-statements.tsx` and `general-ledger.tsx`, new `financial-share-dialog.tsx` and `shared-copies.tsx`, investor Reports section lists approved copies, PDF built in the browser from the snapshot.
- The unused statement package flow is left in place and untouched.

## Optional ideas (not included unless you want them)

- Schedule a recurring share (for example quarterly statements to investors after approval).
- Per-investor capital account statement attached to the same share.
