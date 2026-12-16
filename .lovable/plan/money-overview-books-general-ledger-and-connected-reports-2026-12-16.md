# Money → Overview & books: general ledger and connected reports

## What you have today

- **Overview & books** shows summary tiles, then **Bookkeeping** (income and expense entries by category, tied to bank activity), then a long run of separate boxes: Automated NAV and financial review, Fund books and financial statements, K-1 report, NAV, Financial statements, Financial review, Taxes.
- **Bookkeeping is where real funds keep their books**: 408 entries across 14 funds. There is no general ledger view of those entries on the fund page.
- **Automated NAV and financial review** is a form where every figure is typed by hand. A **Fill from books** button can copy figures in, but it is optional, the saved report does not record whether a figure came from the books, and nothing warns when the books are incomplete. No report has been built with it yet.
- **Fund books and financial statements** already reads from Bookkeeping, but it sits in its own box with its own dates.
- A separate double-entry journal exists for Harmonious staff under Operations → Accounting. It holds entries only for the walkthrough and QA test funds, so it is not where real fund books live.

## What changes

### 1. One row of sections, in working order

```text
Summary | Bookkeeping | General ledger | Reports | Taxes | Fund bills | Harmonious fees
```

Each detail lives in one section. Summary keeps the tiles and charts and gains a short "Books status" line (see part 4). Fund bills and Harmonious fees are unchanged.

### 2. General ledger (new)

Built from the fund's Bookkeeping entries, approved asset values and recorded liabilities, so there is nothing to enter twice.

- Choose a period (this quarter, last quarter, year to date, or dates).
- A list of accounts in the usual order: Cash, Investments at cost, Change in value, Liabilities, Contributions, Distributions, each income category, each expense category. Each shows opening balance, money in, money out and closing balance, with totals that must agree.
- Click an account to see every entry with its date, description, amount and running balance, and a link to the matching line in **Bank activity** or the asset or liability it came from.
- Voided entries are shown struck through, with the reason, when you switch on "Show corrections".
- **Download** as a spreadsheet.
- Read-only. New entries are still made in Bookkeeping or from Bank activity, with the same rules as today.
- Auditors with the banking and books permission see it read-only.

### 3. Reports come from the books

The **Reports** section holds NAV, financial review and financial statements together, sharing one period.

- **NAV report and financial review**: when you pick a period, the figures are filled in from the books automatically. No typing is needed to build a report.
  - Cash, contributions, distributions, income, management fee and fund expenses come from Bookkeeping.
  - Investments at cost and at fair value come from the fund's assets and their approved values.
  - Liabilities come from the recorded liabilities.
  - Each figure has a small "From the books" label and a link that opens the general ledger account, asset list or liability list behind it.
- **Adjusting a figure**: a figure can still be changed, but only with a note explaining why. It is then labeled "Adjusted", and the reviewer sees the books figure, the adjusted figure and the note side by side. Receivables and other assets have no source in the books, so they stay typed and are labeled "Entered".
- **Saved with the report**: the books figures, any adjustments, and the date and time the books were read. An approved report never changes when the books change later; build a new report instead.
- **Financial statements**: the existing statements stay, moved into Reports, using the same period.
- Harmonious approval of each report, and the payment step for funds that pay for it, stay exactly as they are.

### 4. Books status, shown before you build

A short checklist above the report, and on Summary, so nobody builds a report from unfinished books:

- Bank statements still in review
- Bank lines not yet matched to an entry
- Assets with no approved value (the report uses cost for these and says so)
- Asset values older than 120 days
- Bookkeeping cash differs from the latest bank statement balance

These are warnings with links to fix each one. They do not block building a draft; the reviewer sees them on the draft.

### What does not change

- Bookkeeping entries, bank activity, asset values and liabilities, and who may enter or approve them.
- Nothing is paid, collected, posted or filed.
- The Operations double-entry journal and the official NAV process that Harmonious runs there.
- K-1 report and Taxes content; they only move under their own section.

## Technical details

- No database tables are added. One additive change: the report draft's saved inputs gain a `sources` object (books figure, adjusted figure, note per field) and `books_read_at`, stored inside the existing `fund_report_drafts.inputs` JSON.
- New pure model `fund-ledger-model.ts` (+tests): maps `fund_ledger_entries` categories, `portfolio_assets` cost, effective `portfolio_valuations` and `fund_liabilities` to accounts; opening, activity and closing per period; running balances; totals check; reuses `cashThrough`, `liabilitiesAt` and the category lists in `fund-books-model.ts` so the ledger and the statements cannot disagree.
- New `fundLedger` reader in `fund-books.server.ts` behind `assertFundBankingRead` (managers, staff, auditors with banking permission), exposed as `fundLedgerFn`; spreadsheet export built in the browser from the same result.
- `booksFigures` gains a `status` block (statements in review, unmatched lines, unvalued and stale assets, cash difference) from the same queries `accountingSummary` uses.
- `submitReportFiguresFn` re-reads `booksFigures` on the server, compares each submitted figure, requires a note where they differ, and saves sources and status with the draft, so the label cannot be set from the browser.
- Screens: `fund-banking-sections.ts` section list (+test), `accounting-workspace.tsx`, new `fund-tabs/general-ledger.tsx`, `automated-reports.tsx` (auto-load, source labels, adjust with note), `account-tab.tsx` split into Reports and Taxes, `books-statements.tsx` period passed in, `shared-fund-records.tsx` read-only ledger for auditors. Old `?tab=accounting` links keep working.
- Tests: account mapping and totals, running balances, voided entries excluded, adjusted figure needs a note, status warnings, section list.

## Optional ideas

- Record an approved NAV report into the fund's NAV history automatically. First step would be to confirm how the NAV list is filled today.
- Turn Bookkeeping entries into double-entry journal lines in the Operations journal, so both views are the same books. This is a larger change to how the books are kept.
- Lock a period once its report is approved, so earlier entries can only be corrected with a dated adjustment.
