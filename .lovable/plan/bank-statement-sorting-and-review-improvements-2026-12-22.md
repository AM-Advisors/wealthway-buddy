# Bank statement sorting and review improvements

## Current behavior
- Money → Statement review shows the 20 most recently uploaded statements, newest upload first.
- Every statement and all of its transaction lines are expanded, making longer histories difficult to scan.
- Statements cannot be searched, filtered or sorted. Transaction lines remain in their original statement order.
- The read-only shared-fund view has a separate compact statement list without sorting or filtering.

## Approved improvements

### 1. Sortable statement list
- Replace the stack of fully expanded statements with a compact list showing file name, bank and masked account, statement period, source/type, review status and closing balance.
- Provide ascending/descending sorting for:
  - Statement date, using the period end with a clearly labeled upload-date fallback when no period was read.
  - File name.
  - Bank and account.
  - Source/type: PDF, CSV, text or typed by hand, derived from existing fields.
  - Status: Needs review, Applied, Already applied and balance mismatch.
  - Closing balance.
- Preserve newest upload as the initial order. Use statement ID as a stable tie-breaker and place missing values last.
- Make column headers keyboard-operable with visible direction indicators and accessible sort announcements.

### 2. Search, filters and review summary
- Search file names, bank names and masked account numbers.
- Filter by review status, possible copies, source/type, account and statement date range.
- Add a Clear filters action and show how many statements match.
- Show summary counts for Needs review, Balance mismatch and Possible copies. Counts must cover all matching records, not only the visible page.
- Replace the fixed 20-record limit with server-side sorting and pagination so older statements remain reachable without loading the entire history.

### 3. Focused transaction review
- Keep statement rows collapsed by default and open one statement at a time.
- Show transaction count, number still needing attention and the existing balance/copy warnings on the collapsed row.
- Load transaction details when a statement is opened rather than loading every line for every listed statement.
- Within the open statement, support sorting by transaction date, description, category/type, amount, assignment and review state.
- Add an optional Needs attention view for uncategorized, unmatched, duplicate-flagged or otherwise unresolved lines; never silently hide deliberately skipped lines without labeling the filter.
- Keep category, assignment, skip, manual-line, Apply to books and Delete behavior unchanged. Preserve the existing balance-tie gate and exact-copy protection.

### 4. Phone, keyboard and read-only views
- Use a compact horizontal table on larger screens and labeled statement cards on narrow screens, with no clipped amounts or actions.
- Preserve visible focus, keyboard sorting, clear expansion labels and readable text at phone width.
- Share the same statement summary, sorting, search and filter presentation with the read-only shared-fund statement list.
- Read-only viewers get Open and sorting/filtering only; no upload, edit, apply or delete controls appear, and existing server authorization remains authoritative.

## Technical details
- Extend the existing statement-list server read with validated, whitelisted sort, filter and page inputs; never accept arbitrary database column names.
- Add a statement-detail read for the expanded statement and use stable database ordering ending in statement ID.
- Keep list state in validated URL search parameters on the full fund views so refresh and Back retain the view. The fictional QA sandbox may use equivalent local state.
- Include list inputs in query keys and invalidate list, detail and summary reads after uploads, line edits, application or deletion.
- Use database counts and aggregate reads for totals and summary counts; do not fetch all transaction rows into the browser.
- Reuse the existing statement-copy and balance-tie models. No new record statuses, bookkeeping rules, money movement or approval paths.
- No new tables or columns are needed.

## Verification
- Add focused tests for every statement and transaction sort, missing values, stable ties, combined filters, date boundaries, summary counts and pagination.
- Test that sorting/filtering cannot change review status, duplicate warnings, balance checks or permissions.
- Expand the fictional statement fixtures with different dates, names, source types, accounts, review states, a balance mismatch, possible copies and enough rows for pagination.
- In the isolated QA sandbox, verify sorting in both directions, search, combined filters, Clear filters, one-open-statement review, transaction sorting, Needs attention and page navigation.
- Check keyboard operation and phone-width layouts, plus the read-only shared-fund presentation.
- Run the existing bank statement, bookkeeping, receipt and permission regression suites and check the final build report.
- No production records will be changed, no live statement will be applied, and nothing will be published without a separate request.
