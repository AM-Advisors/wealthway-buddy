# Statement review: flag duplicate statements and tidy the columns

## What you will see

1. Duplicate statement warning
   - When an uploaded statement covers the same account and the same dates as one that is already applied, and its opening and closing balances match, the statement card shows an **Already applied** label in place of "Needs review".
   - Under the file name, one plain sentence: "This covers Jan 1 to Jan 31, 2025, which was already applied from jan2025.pdf. Delete this copy."
   - The **Apply to books** button is replaced by the existing **Delete** button for that card, so the one clear next step is to delete the copy.
   - When the dates match an applied statement but the balances differ, the card shows a softer note, "Another statement for these dates is already applied. Check before applying.", and Apply stays available, because it may be a corrected statement.
   - On the 1836 HC1 Master fund this will mark "StatementDownload.aspx.pdf" (January again) and "June 2025.pdf" (May again). March stays ready to apply.

2. Column spacing
   - On applied lines, Amount and What it is get clear space between them, so "+$15,000Capital contribution" reads as two columns.
   - Same spacing on lines still in review, so the table lines up either way.

## What stays the same

- No statement, line or books entry is changed or deleted by this work. Jenner deletes the two copies himself.
- Who may upload, apply or delete statements is unchanged.
- Applying a copy is still refused by the save step, as it is today. The new label only tells people sooner.
- Nothing moves money. Nothing is published unless you ask.

## Steps

1. Add the duplicate rule as a small pure function with checks for: exact copy, same dates with different balances, different account, the applied statement itself, and missing dates.
2. Have the statement list include, for each statement not yet applied, the applied statement it copies (file name only).
3. Show the label, sentence and Delete button on the card; hide Apply for exact copies.
4. Add the column spacing.
5. Check the screen with fictional statements in the QA sandbox at desktop and phone width, and run the statement checks.

## Technical details

- `src/lib/fund-books-model.ts`: new `statementCopyOf(upload, appliedUploads)` returning `{ kind: "exact" | "same_period", fileName } | null`. Match on `account_mask` (when both known), `period_start`, `period_end`; "exact" also needs equal `opening_balance_cents` and `closing_balance_cents`. Tests beside the existing model tests.
- `src/lib/fund-books.server.ts` `listStatements`: read applied uploads for the fund (id, file_name, account_mask, period, balances) in one extra query, not limited to the 20 shown, and attach `copyOf` to each non-applied upload. Read-only.
- `src/components/fund-tabs/statement-upload.tsx`: badge and sentence from `u.copyOf`; Apply hidden when `kind === "exact"`; `RemoveStatement` shown under its current conditions (`canEnter`, no applied lines). Add right padding to the Amount cell and header.
- QA sandbox: extend the existing fictional books data with one exact copy and one same-dates statement.
- No schema change, no migration.

## Optional ideas

- Warn at upload time, before the statement is saved, that the month is already applied.
- Show which months of the year have no statement yet.
