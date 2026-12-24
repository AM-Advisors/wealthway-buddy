# Bank activity suggestions and inline Statement review

## Goals
- Suggest vendor, investor, asset and category assignments from this fund’s previously saved matching lines, with explicit review before applying.
- Open a statement directly beneath its list row, keeping the reviewer’s place and making the review easier to scan.

## 1. Inline Statement review
The shared StatementList currently renders the open detail section after the list and pagination. Move that detail into the selected statement’s position.

- Desktop: expand a full-width detail row immediately beneath the selected statement.
- Phone: expand inside the selected statement card beneath its summary.
- Highlight the open statement subtly and change Open to Close. Keep only one statement open at a time.
- Show loading and retry messages directly beneath the selected statement, not elsewhere on the page.
- Preserve search, sorting, filters and pagination. Opening and closing must not jump to the page bottom.
- Keep keyboard focus on the Open/Close control; connect it to its detail section with accessible expanded-state labeling.
- Provide a Close control at the end of long reviews that returns focus to the originating statement.

## 2. Refine the review layout
- Use a clear header with the statement name, account, period and Open file action.
- Group status, balance checks and copy warnings together. Show warnings before editable transactions.
- Keep transaction sorting and Needs attention controls compact and separate from the statement summary.
- Make amounts easy to scan and clearly separate description, category, assignment and skip controls.
- Keep Apply to books clearly separated from individual transaction edits, retaining its current eligibility checks.
- Avoid nested vertical scrolling and layout shifts; the review remains part of the page.
- Apply the same presentation to staff, managers and authorized read-only viewers; hide mutation controls under existing permissions.

## 3. Bank activity matching suggestions
The current list already suggests a vendor from matching description text and supports category/vendor updates for selected lines. Extend that existing approach rather than introduce a separate matching engine.

- Start with exact descriptions after capitalization and whitespace normalization, and require the same money direction. Similar-description matching is deferred because the earlier question was not answered.
- Use saved lines from the same fund only. Show the source line and proposed values so the reviewer can verify them.
- Suggest only missing fields. Never silently replace existing vendor, investor, asset or category assignments.
- When matching source lines disagree on a field, show the conflict and require an explicit choice rather than selecting the first result.
- Show a review panel with proposed vendor, investor, asset and category values and a deliberate Approve suggestions action for the selected line.
- Allow approval of category/vendor suggestions across selected eligible lines with a preview of affected lines. Investor assignments remain individually reviewed under the existing rule against bulk investor matching.
- Recheck current saved values and same-fund scope when applying; stale suggestions must refresh rather than overwrite newer edits.
- Retain current receipt safeguards: only authorized Harmonious staff can count an investor deposit toward funding through the canonical receipt process. Manager assignments stay label-only. Report label saved versus funding counted separately.
- Refresh Statement review and Bank activity together after a saved change, preserving their shared record.

## Technical scope
- Reorganize src/components/fund-tabs/statement-list.tsx around its existing statementOpen URL state and shared StatementDetail; reuse the existing detail reader and mutations.
- Extend src/lib/bank-activity-model.ts with deterministic conflict-aware suggestion rules and tests.
- Integrate the proposal review into src/components/fund-tabs/bank-activity.tsx, reusing existing authorized save and receipt paths in fund-tabs functions/server helpers.
- Ensure suggestions cover the authorized matching history rather than depend accidentally on the visible filtered page; read bounded, targeted matching candidates with errors shown explicitly.
- No new database tables, automatic matching, automatic approval, payment movement or historical corrections.

## Validation
- Add tests for exact normalized matches, direction mismatch, cross-fund exclusion, conflicting assignments, blank-only proposals and stale values.
- Retain receipt and duplicate-counting tests for individual investor approvals.
- Use fictional statement and Bank activity fixtures for desktop and phone walkthroughs: open the first and middle statements, confirm detail immediately follows the correct row, close and reopen, change filters and pages, inspect warnings and read-only controls, and approve matching suggestions.
- Confirm no horizontal overflow, focus remains usable and opening a statement does not jump to the bottom.
- Check the latest build result and relevant tests. Do not publish or change live records.
