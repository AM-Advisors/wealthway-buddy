# Apply multiple matching suggestions together

## Goal
Show matching lines together, let the reviewer choose several, and apply the selected suggestions in one action. Include vendors, fund managers, investors, assets and categories.

## Bank activity
- Replace the previous/next matching-line review with a list of up to 20 matching lines at a time.
- Show each line’s description, date, amount, proposed changes and matching evidence.
- Add selection controls and a selected-line count. Offer Select all eligible matches and Clear selection; leave everything unselected initially.
- Allow one Related to choice plus a category on each selected line. When several names could fit, require a deliberate choice rather than picking one automatically.
- Use one Apply selected button for both matching-line follow-up and selected Bank activity rows.
- Show results per line: saved, already counted, not counted or needs another review. Keep unsuccessful lines available for review without replaying successful funding changes.

## Statement review
- Add a statement-level matching-suggestions review showing multiple eligible lines together.
- Allow selection of a proposed category and one Related to match per line, including investor and asset matches.
- Keep the individual line controls available, but let a reviewer save all selected suggestions with one Apply selected action.
- Explain that this saves reviewed associations; Apply statement remains the separate action that posts the statement and runs existing funding checks.
- Leave skipped, already applied and otherwise noneditable lines out of the selection.

## Safeguards
- Keep exact-fund access and existing staff/manager authorization; auditors remain read-only.
- Keep one Related to assignment per line, existing saved-assignment protections and conflict handling.
- Recheck selected lines and suggestions before saving. Changed or ineligible lines must not be silently overwritten.
- Preserve existing investor funding authorization, receipt reconciliation, duplicate prevention and earlier-receipt checks.
- Keep wire fees related to the source bank; do not treat principal wires as fees or guess a missing bank.
- Fund manager names remain labels only, with no access grants or money movement.
- One action may return partial results; do not imply all changes succeeded if a line fails.
- Do not correct real 1836 records, send emails or publish as part of this change.

## Technical details
- Reuse BankActivitySuggestions and the existing bank suggestion reader/approval engine; remove the explicit investor/asset batch prohibition without removing per-line validation or authorization.
- Update BankCompletionMatches to pass the matching set into the shared review instead of one target at a time.
- Reuse statementNameSuggestions and the existing statement line save engine, with a bounded batch handler that returns outcomes per line and validates selected proposals against current authorized data.
- Refresh the affected fund, statement and investor readers after saved changes; preserve selection for unresolved lines.
- No schema changes are planned.

## Verification
- Add focused tests for multiple investor/asset selections, one assignment per line, ambiguous choices, stale suggestions, unchanged saved assignments and mixed success/failure results.
- Exercise wire-fee handling and duplicate/earlier-receipt safeguards through existing tests.
- Walk through Bank activity and Statement review on fictional desktop and phone records: select several, clear selection, choose a conflicting match, apply once and inspect per-line outcomes.
- Check read-only views and the build checks. Report sandbox validation separately from unverified production behavior.
