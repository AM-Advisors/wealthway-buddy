# Add an "All time" choice to the general ledger

## What you will see

The general ledger's period row gains a fifth button, **All time**, next to This quarter, Last quarter, Year to date and Last year.

Clicking it shows every bookkeeping entry the fund has ever recorded, from its first entry to today:

- The cash summary at the top counts everything, with opening cash at zero because nothing sits before the first entry.
- Every account lists all of its entries, newest totals at the bottom.
- The search box, the Show filter, the corrections filter, the Spreadsheet download and the PDF all work on the full history.
- The From box is replaced by a plain "All time" field so no odd date is shown; the To box stays and can still be narrowed.

The four quick choices and the custom From/To boxes keep working exactly as they do now.

## How it works

"All time" is stored as a period that starts before any fund was created and ends today. That means the ledger reader, the sharing flow and the PDF all keep working without new server rules; only the wording changes.

Wherever a period is printed, it now says **All time** instead of a date range:

- the ledger's Spreadsheet file name and PDF header and file name
- the Share window's "A fixed copy for ..." line
- the Shared copies list and the page where a recipient reads a copy

## Technical details

- `src/components/fund-tabs/financial-tables.tsx`: add an all-time marker, an `isAllTime` check and a `periodLabel` helper; give `PeriodBar` an optional `showAllTime` prop that renders the extra button and swaps the From box for a read-only "All time" field while it is active.
- `src/components/fund-tabs/general-ledger.tsx`: pass `showAllTime`, and use `periodLabel` for the CSV file name and the PDF snapshot.
- `src/lib/financial-copy-pdf.ts`, `src/components/fund-tabs/financial-share.tsx`, `src/components/shared-financials.tsx`, `src/lib/fund-shares.server.ts`: print the period with `periodLabel`.
- `src/lib/fund-statements-model.ts`: the ledger and the statements share one chosen period, so an all-time choice can reach the statements screen. `priorPeriod` returns no comparison for an all-time range, and `statementView` leaves the earlier-period column blank instead of computing a nonsense date.
- Tests: extend `src/lib/fund-statements-model.test.ts` with the all-time comparison case and the label helper, and keep the existing preset order intact.

## What stays the same

- No new tables, no server-side permission changes, no new endpoints.
- Nothing is paid, collected, posted or filed. The ledger stays read-only.
- Sharing still needs one approval from the fund's manager or Harmonious, and a shared copy is still fixed on the day it is made.
- The statements screen keeps its four quick choices; it does not gain an All time button.

## Things that work differently from what you might expect

- **Earlier-period column on the statements:** if you pick All time on the ledger and then open the statements, the comparison column is blank rather than a guessed date.
- **Opening cash:** an all-time ledger starts at zero opening cash, since there is nothing before the fund's first entry.
- **Investments and liabilities:** that card still reads "as of" the To date, which is today.
