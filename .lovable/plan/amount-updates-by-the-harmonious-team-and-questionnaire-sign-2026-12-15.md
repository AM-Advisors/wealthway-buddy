# Amount updates by the Harmonious team, and questionnaire signing as a lasting option

## What you will get

1. Jenner and the rest of the Harmonious team can change an investor's investment and commitment amounts and save them straight away, even after the investor has signed or funded. No more "This information is locked" message for these fields.
2. Every commitment change is attached to that investor's Subscription Agreement, so the agreement record always shows the current commitment and how it got there.
3. Signing through the questionnaire and the final Submit step becomes a lasting choice for funds, and produces the same Subscription Agreement record tied to the fund as the signing window does.

## Part 1: Harmonious team updates amounts directly

What happens today (confirmed in the code): once an investor has signed or sent money, every change to the investor record is held as a locked edit and sent to Operations for approval. That includes amounts, and it applies to Harmonious staff as well. This is what Jenner saw on Bradford Ferguson.

Change:

- For Harmonious staff, the fields in the "Investment details" box save immediately: investment amount, commitment amount, investment date, shares or units, source, and both notes boxes.
- Accepted amount stays as it is today: editable until the investor is accepted, then it follows the acceptance step.
- When the investor has already signed or funded, the save asks for a short reason (for example "Capital call 2 raised commitment"). The reason is kept in the history.
- Everything else on the investor record keeps its current protection: name, contact details, tax ID, identity, bank details, owners and signers.
- Fund managers keep their current rules. Nothing changes for them.
- Money received is never changed by this. Funded amounts still come only from recorded receipts.
- The two changes already waiting on Bradford Ferguson stay in Locked edits for someone to approve or decline. I will not approve them for you.

## Part 2: Commitment changes follow the Subscription Agreement

- Investor has not signed yet: the Subscription Agreement is prepared with the new amount. If a copy was already prepared with the old amount, it is prepared again so the investor signs the right number.
- Investor has already signed: the signed copy is never rewritten. A "Commitment update" entry is added to that Subscription Agreement showing the amount before, the amount after, the date, the reason and that Harmonious made the change (no staff name on anything the investor or manager sees).
- The entry appears:
  - on the investor's Documents list, under the Subscription Agreement, for staff and the fund manager
  - on the investor's own signed-copies view, as "Commitment updated to $X on date"
  - as a one-page Harmonious-branded "Commitment update" PDF that can be downloaded with the agreement
- The existing follow-ons still run after an amount change: the minimum-investment side letter check, class or series fit, and readiness refresh.
- The fund's totals, capital calls and distributions keep using the same single amount rule (accepted, then commitment, then first-entered), so they pick up the new commitment automatically. The first-entered amount stays as history.

## Part 3: Questionnaire signing as a lasting option

What happens today (confirmed in the code): the questionnaire signature plus the final Submit confirmation only replaces the signing window when a fund's Subscription Agreement is set to "acknowledge" and nothing else needs a signature.

The two questions I asked were closed without an answer, so the plan uses these choices. Tell me if you want either one different.

- Which funds: a setting on each fund's Documents page, "How investors sign the Subscription Agreement", with two choices: "In the questionnaire and final step" or "In a separate signing window". New funds start on the questionnaire choice. Existing funds keep what they have until someone switches them, and Ontolo keeps working as it does now.
- The fund's side: the fund manager (or signatory) confirms on the investor's record by ticking to agree and typing their name. That counts as the countersignature and the approval, as it does today in the signing window.

How it works:

- The investor signs the questionnaire block, then confirms at Submit subscription. No signing window opens for the Subscription Agreement.
- The result is one executed Subscription Agreement record for that investment, tied to the fund and to the exact agreement version, the same as a signing-window signature. It holds the investor's typed name, dates, the statements they agreed to, their answers fingerprint and the amount.
- A signed copy is produced: the fund's Subscription Agreement with a signature page added showing the investor's signature details, and later the fund's. It is filed where signed copies already appear for the investor, manager and staff.
- Other documents that need their own signature (for example an operating agreement joinder) keep their signing window. Tax forms keep their own step.
- Investors who already signed in a signing window are not asked again. Investors part-way through continue with whichever method the fund is set to; a signature already completed always counts.
- Switching the setting is logged and only affects investors who have not signed yet.

## What stays the same

- Signed documents and earlier submissions are never rewritten.
- Identity, accreditation and funding checks are unchanged.
- No emails are sent by these changes, and nothing is published until you ask.

## Technical details

- `src/lib/record-locks.server.ts` (`lockedSave`, action `investor`): apply directly when the caller is Harmonious staff and the payload contains only the `investment` group; other groups in the same payload still queue. Server-side staff check via the existing `isStaff`. Require `reason` when the edit window is closed. Add a matching rule to `routine-approval-policy.ts` with a test.
- `src/lib/investor-record.server.ts` (`updateInvestorRecord`): after a `commitment_amount_cents` or `requested_amount_cents` change, call a new `recordCommitmentUpdate` helper. Keep `investor_record_changes` logging, `ensureMinimumSideLetter` and `reconcileAfter`.
- New append-only table `subscription_commitment_updates` (onboarding, offering, agreement document id and version, previous cents, new cents, reason, actor, source such as staff edit or capital call, created at); service-role writes only, mutation-blocking trigger, RLS on with reads through server functions. `executed_snapshot` is never modified.
- Unsigned path: clear the prepared-document marker so `prepareSubscriptionDocuments` runs again with `investmentAmountCents`; verify first how a pending provider envelope is handled before building, and void and re-prepare only through the existing path.
- Readers: investor Documents list, `investor-signed-copies`, manager and staff review views; PDF built with the existing branded PDF helpers. Filter through `sealed-records.server.ts`.
- Part 3: add `offerings.subscription_signing_method` (`questionnaire` or `signing_window`, nullable meaning current behavior). `questionnaireSubscriptionFlow` takes the fund setting; when `questionnaire`, the Subscription Agreement is excluded from provider signing obligations while other signature documents remain. Fund confirmation writes a `fundConfirmation` block beside the snapshot through the existing countersign-complete path (`fund-countersign-complete.server.ts`) so approval and `canInvestorFund` behave the same. Signed-copy PDF generated server-side and stored in the private bucket with a pinned version.
- Update `sign-step-tasks.ts`, QA sandbox fixture, `src/lib/AGENTS.md`, and the questionnaire-signature and commitment memories.
- Tests: staff amount edit applies without a locked request; non-amount investor edits still queue; manager edits unchanged; commitment update row written with before and after; snapshot untouched; fund setting switches the flow; other signature documents still required.

## Optional ideas

- Ask the investor to confirm a commitment change with one tick when it rises after signing.
- Let capital calls write the same "Commitment update" entry automatically when a call changes a commitment.
