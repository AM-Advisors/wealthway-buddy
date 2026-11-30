# Simplify investor onboarding: one checklist, one source of truth

## What the investor sees
Four steps, always in this order, each a plain checklist of the items still left. Once an item is done it shows as checked.

```text
1. Answer        details and questions (person, trust/company, amount, tax, eligibility)
2. Provide       the specific documents this investment needs (ID, trust or formation papers, accreditation)
3. Sign          the forms, after a "Ready to sign?" check
4. Fund          wire instructions, then a receipt confirmation
```

- One "Next" button always goes to the first unfinished item.
- If something changes (a new fund term, a corrected name, a new trustee), only the affected items reopen, with a plain reason ("The fund updated its terms, please re-sign"). Nothing else resets.
- Each person on a trust or company gets their own short list ("Kim: add SSN, verify ID"), filled in from their own login.
- A wire that arrives early never skips paperwork; it shows as "Money received, paperwork still needed".

## What managers and Harmonious see
The same four steps and the same items, read from the same place, plus who it's waiting on (investor, a specific person, the fund manager, Harmonious). The stalled-investor list, Home to-dos, the fund's Investors tab and Operations Investor 360 all show identical wording and counts.

## What's wrong today (confirmed in the code)
- At least three separate engines decide progress, using different rules:
  - the investor journey, built from the requirement results;
  - a separate step-status model, which reads raw ID-check and screening status words directly;
  - the stalled-investor labels, which read the stored stage field.
  These can disagree, and that disagreement is why an investor can look "done" on one screen and stuck on another.
- Documents for the same thing live in two places. Trust papers uploaded under the investor's Documents are separate from the documents attached to the business verification record, which is why Frank's certificate didn't count until today's patch.
- The stored "stage" field moves independently of what is actually complete, so it goes stale when things change out of order. For example, a wire that arrives before signing.

## Build order
1. **One requirement engine.** Make the existing canonical requirement results (`investor-onboarding-model` plus `investment-readiness`) the only thing that decides whether an item is done. Each item carries its step (Answer, Provide, Sign, Fund), its owner person, who it is waiting on, and a plain reason when it reopens.
2. **Retire the duplicates.** Rebuild the step-status model, the stalled labels, the manager attention list and the "What's left" list as thin views over step 1. Delete their own rules. The stored stage becomes a cached label written only by readiness reconciliation, never read to decide anything.
3. **One document registry.** All investor and entity uploads are recorded as investor documents, each with a type, the person or profile it belongs to, and its review status. The business verification record references those documents instead of keeping its own copies. Existing files are linked once and nothing is deleted.
4. **Change handling.** When a term version, legal name, person or tax ID changes, reconciliation reopens only the dependent items and logs why. Signed copies stay retained history.
5. **Investor screen.** Replace the current journey with the four-step checklist, the single Next button, per-person lists and the "Ready to sign?" check.
6. **Back-office screens.** Point the stalled list, Home, the fund Investors tab and Investor 360 at the same view, adding a "waiting on" column.
7. **Verify.** Test each rule. Check Erebor, ROAS (Frank, Larry/Karner) and Corps LaaSy in the fictional QA sandbox: every screen should show the same item list.

## Unchanged
Approvals, signatures, money movement, identity decisions and their authorized approvers. Signed history and earlier versions are kept. Production stays "Sandbox validated; production verification pending".

## Technical details
- Canonical item shape: `{ key, step: "answer"|"provide"|"sign"|"fund", subject: { kind: "investment"|"profile"|"person", id }, state: "done"|"todo"|"waiting"|"blocked", waitingOn: "investor"|"person"|"manager"|"harmonious", reason, reopenedBy? }`, produced by one pure function from existing tables.
- `investor-step-status.ts`, `stalled-investors-model.ts` (stage labels), `manager-onboarding-attention.ts` and the readiness "what's left" helpers all call this function. The rules inside them are removed, with tests kept or moved.
- `entity_verifications.formation_documents` becomes a list of investor document ids, migrated additively. Readers fall back to the old paths until the backfill is checked.
- `onboarding_readiness_summaries` stores the item list, so Operations lists stay fast. Only `reconcileInvestmentReadiness` writes it.
- No new approval tables, no changes to sign-in, and no automatic filings or money movement.
