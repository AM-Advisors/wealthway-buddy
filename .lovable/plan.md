# Let fund managers admit funded investors when the automatic admission can't run

## Problem (confirmed)
The investor record no longer has an admit button. The only way an investor gets admitted is the automatic step that runs after the fund countersigns. That step does nothing in three cases:
- the fund signatory signed from an email link without a login
- the signatory isn't one of the fund's managers
- the fund's documents don't need a countersignature

In those cases a fully funded investor stays on "Admission is pending" with no button to finish.

## Change
- Bring back one **Admit investor** button on the investor record. Only the fund's manager or Harmonious staff see it, and only when the investment is funded, every required check is done, and the automatic admission didn't happen. It asks once to confirm.
- When the countersignature came from an email-only signer or a signatory who isn't a manager, don't admit automatically. Show the manager the Admit investor button with the note "The fund signed. Confirm admission."
- The checklist item "Accepted and admitted" goes back to "Needs fund manager" with that button whenever it is waiting on someone.
- Nobody can admit their own investment. Funding, identity and signature checks don't change.

## Technical details
- accept-close-card.tsx: restore closeInvestmentFn behind `canAdmit && funded && readinessBlockers empty && !closed`.
- investment-readiness.ts: funded and countersigned (or no countersign required) and not closed gives `needs_fund_manager` with the "Admit investor" action.
- fund-countersign-complete.server.ts: keep the automatic path for logged-in manager signers. Otherwise return `{ accepted: false, reason }` and don't throw.
- Tests: email-only signer, non-manager signatory, no-countersign fund, self-admit refused.
