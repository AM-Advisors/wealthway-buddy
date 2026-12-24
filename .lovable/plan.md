# Make field updates feel instant on the money screens

## What I found

The delay is not in opening the field. It comes after you pick a value, and it is the same on all three screens:

1. The field does not show your choice until the save has finished and the screen has reloaded. Until then it stays greyed out with the old value.
2. Every single field save (Category, Vendor, Related to, a Statement review line) asks the whole fund to reload, not just the line you changed. That includes the fund header, cap table, closes, filings and the full money read.
3. The money read behind Bank activity and Overview & books now reads every bank line for the fund (412 on 1836) plus the full investor list, so each reload is heavier than it was before the count fix.

I confirmed this by reading the screens. I have not timed it on a real fund yet, so timing is the first step.

## What will change

1. Time one field save on the practice fund (save time and reload time separately) to record a before number.
2. Show your choice straight away. The picked Category, Vendor or Related to appears on the line the moment you select it, with a small "Saving" note. If the save is refused, the line goes back to its previous value and shows the reason, exactly as today.
3. Only the changed line is locked while it saves. Other lines stay usable so you can keep moving down the list.
4. Reload only what the change affects:
   - Category or vendor change: the money lists and counts only.
   - Related to an investor where a wire is counted: money lists plus that investor's records and funding, as today.
   - Statement review line: that statement and the money lists, not the whole fund.
5. Reload in the background, keeping the list, scroll position and open line in place, so the screen does not blink or jump.
6. Time the same save again and report before and after.

## What stays the same

- Every save still goes through the same server checks, approvals and history.
- Wire counting, funding, the one receipt process and the mutually exclusive Related to rule are untouched.
- Counts on Bank activity and Overview & books stay on the same full-fund read, so they keep agreeing.
- Bulk "Apply selected" keeps its per-line results.
- No records, emails, money or access change. Nothing is published.

## Technical details

- `src/components/fund-tabs/bank-activity.tsx`: `cm`, `vm`, `m` get `onMutate` optimistic patches of the `["fund-books", fundId]` cache (row `books.category`, `books.vendor`, `tag`), rollback in `onError`, and per-row pending state from `mutation.variables` instead of disabling all rows. Replace `refreshBooks()`'s `invalidateFund` with targeted keys (`fund-books`, `accounting-summary`, `bank-statement-detail`, `bank-suggestions`, `bank-completion-matches`, `bank-assignment-conflicts`, `fund-books-figures`, ledger); keep `invalidateFund` plus investor keys only when `funding` is `funded` or `counted`.
- `src/components/fund-tabs/statement-list.tsx`: `lineMutation` patches `["bank-statement-detail", fundId, expandedId]` optimistically and invalidates statement and money keys instead of `invalidateFund`; `applyMutation` keeps the full refresh.
- `src/components/fund-tabs/manual-books-entry.tsx`, `bank-activity-suggestions.tsx`, `statement-suggestions-review.tsx`: same targeted key set through one shared helper, `invalidateFundMoney(qc, fundId)`, in `src/lib/fund-query-keys.ts`.
- Add `placeholderData: (prev) => prev` on the `fund-books` and `bank-statement-detail` queries so background refetches do not unmount rows.
- Tests: a unit test for the optimistic row patch and rollback helper, and a test that `invalidateFundMoney` matches the money keys and not unrelated fund keys. Browser walkthrough on the fictional QA fund for Category, Vendor, Related to and a Statement review line, including a refused save.

## Optional ideas

- If the reload itself is still slow after this, split the full-fund count from the 50-line list so the list reloads without rereading every line.
