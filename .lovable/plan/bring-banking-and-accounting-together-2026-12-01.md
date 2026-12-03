# Bring Banking and Accounting together

## Goal
One "Money" tab per fund (for both Operations and fund managers) where bank activity and bookkeeping come from one source of truth. Nothing is duplicated, and every number on the tab traces back to the same bank activity records.

## What the fund page will look like
```text
Money
 ├─ Overview        cash balance, money in/out, items needing attention
 ├─ Bank activity   accounts & wires, statements upload, every transaction (one list)
 ├─ Books           categories, fees, expenses, journal, reports
 ├─ Capital         capital calls and distributions
 └─ More            services, forecasts, reconciliation
```
- Old "Banking" and "Accounting" links keep working and open the matching section.
- One transaction list: a deposit shows once, with its category, matched investor and book entry beside it.
- Uploading a statement adds lines to that same list after review, instead of creating a second copy.

## How the data comes together
```text
Statement upload / bank feed / manual entry
            │ (review step)
            ▼
   Bank activity (single record per real movement)
            │ categorize / match investor
            ▼
   Books entries (always point back to that bank activity)
            │
            ▼
   Balances, fees, Blue Sky, funding status, reports
```
- Statement lines are only a review inbox. Once applied, they point to the bank activity record and are never counted on their own.
- Manual book entries without a bank movement (e.g. accruals) stay allowed, clearly labeled "No bank movement".
- Fee types (wire, administration, management, carried interest) live in one category list used everywhere.

## Steps (build order)
1. Check the current data: confirm how many statement lines were applied versus also counted separately, and how many simple book entries and journal entries describe the same money. Report findings before changing anything.
2. Make bank activity the single cash record; make every reader (fund books, funding status, investor pages, balances, reports) read from it.
3. Link existing book entries to their bank activity where exactly one match exists. Flag ambiguous ones for a person to resolve. Nothing is deleted; old rows are retained and marked as replaced.
4. Combine the two tabs into the Money tab with the sections above; keep old links.
5. Tests for: no double-counting, one category list, funding status unchanged by the move.

## Unchanged
- No money moves automatically; wire matching still needs a person to confirm.
- Who can approve, publish, post or close is unchanged.
- Signed and posted history stays as it was.

## Technical details
- Current tables confirmed: `bank_transactions` (273), `bank_statement_lines` (367, has `applied_tx_id`), `fund_ledger_entries` (199, has `bank_transaction_id`), `journal_entries` (68), `fund_transaction_tags` (115).
- Canonical cash record: `bank_transactions`. `bank_statement_lines` = staging only (counted only via `applied_tx_id`). `fund_ledger_entries` = simple books view requiring `bank_transaction_id` unless flagged non-cash; posted double-entry stays in `journal_entries` and is generated from it, not entered separately.
- Readers to consolidate: `fund-books.server.ts`, `fund-accounting.server.ts`, `accounting.server.ts`, `bank-feed.functions.ts`, `fund-bank-reconciliation.functions.ts`, `investor-onboarding.server.ts` (taggedDepositsFor).
- Tab change in `src/lib/fund-tab-map.ts` with redirects for `banking`, `accounting`, `statements`, `transactions`, `distributions`, `services`, `forecasts`.
- Data linking via guarded migration with a review list for ambiguous matches; no deletes.
- Record the rule in AGENTS.md: one cash record, books reference it.
