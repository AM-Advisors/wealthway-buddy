# Membership transfers and subscription party amendments

## What changes for you

1. **Details come from the new holder.** In Transfer membership, "Use the details already provided" and "Edit them" will no longer copy the current investor's details. You will search for the new holder among people and investing parties you are already allowed to see, and their saved details fill the form. "Edit them" starts from those same details and lets you correct them. If the new holder has nothing on file, those two choices explain that and point you to "Enter them" or "Have them start from the beginning."
2. **Paperwork or our template.** The paperwork step becomes one clear choice:
   - **Upload their paperwork** (works as it does today), or
   - **Use the Harmonious template** when they have none.
3. **$1,500 template fee, shown before you choose.** Selecting the template shows "Using the Harmonious template costs $1,500" and asks **Who pays?** with three choices: the fund's client, the transferring investor, or the new holder. You must pick one and tick a confirmation before saving.
4. **The template is filled from the transfer.** Fund, both parties, full or partial amount, effective date and reason are placed into the template. Anything missing must be completed before saving for approval, the same as uploaded paperwork. The prepared document stays attached to the transfer and can be downloaded.
5. **The fee is recorded, never collected automatically.** The $1,500 and who pays are saved with the transfer and shown on it. When the transfer is approved, the fee appears for Harmonious billing to review and invoice through the existing invoice process. No card is charged and no money moves. If the transfer is cancelled before approval, the fee is marked not due.

## What stays the same

- The new holder still needs an approved identity check and screening before approval.
- One separate approval moves the recorded amounts; earlier signed documents and both histories are kept.
- Transfers to an investor already in the fund are unchanged.
- Existing saved transfers keep the details they were saved with.

## Order of work

1. Change the detail choices so saved details belong to the selected new holder, with access limited to people the preparer may already see.
2. Add the paperwork-or-template choice, the fee notice, the payer choice and the confirmation.
3. Build the template document from the transfer details and attach it.
4. Record the fee with the transfer and surface it to billing for review once approved.
5. Update the fictional test area and check the whole flow on desktop and phone.

## Technical details

- `src/lib/investor-changes-model.ts`: `detailsProblem`/`detailFields` for `purpose: "transfer"` take the chosen new holder's saved `PartyDetails` instead of the sender's; remove the "belongs to the current investor" branch; add `TRANSFER_TEMPLATE_FEE = 1500`, payer enum (`client | transferor | new_holder`) and a `templateProblem` rule.
- `src/lib/investor-changes.server.ts` / `.functions.ts`: an authorized, fund-scoped reader for candidate new holders and their saved details; save path accepts `paperworkSource: "upload" | "template"`, payer and confirmation, and re-validates server-side.
- New pure template renderer beside `transfer-paperwork.ts`, producing a PDF stored privately with the transfer.
- Migration (additive): nullable columns on the transfer request for paperwork source, template fee amount, fee payer and fee status; guard so the fee cannot change after approval. Fee is exposed to billing as an unposted review source; no invoice is issued by this change.
- Tests: one per rule (saved details are the new holder's; template requires payer and confirmation; fee is exactly $1,500; fee not due on cancel; no fee with uploaded paperwork). QA sandbox fixture and browser workflow updated.

## Subscription party amendments

Add **Prepare party amendment** beside the agreement date amendments in the investor's Documents section. This is a separate signed document, not an edit to an original agreement or a membership transfer.

1. Select the affected subscription agreement or agreements, then choose **Add a party**, **Remove a party**, or both. Show the original parties beside the proposed parties, with a reason and proposed effective date.
2. Use exact, authorized party records and verified signing authority. Complete missing details for added parties without copying the current investor's identity, verification or signatures.
3. Prepare a preview naming the affected agreements, parties added or removed, unchanged terms and required signers. Review and confirm before requesting signatures. Changes after sending require a new version and fresh signatures.
4. Require the continuing and added parties, and the fund's authorized signatory, to sign the amendment. A removed party must also sign **unless unable**. Staff may record an inability reason, such as death, and attach supporting evidence for an explicit authorized review. Show that exception in the signature record; never mark the person as having signed.
5. Added parties can sign while their checks are pending, subject to existing signing safeguards. Show **Signed, waiting for verification** until every added party's identity check and screening are approved. A failed check never counts as approved.
6. Make the amendment effective only once required signatures, any approved inability exception and added-party checks are complete, and its effective date has arrived. Apply the exact-investment party change atomically and keep an audit trail. Do not silently change a login, grant access, move money, change commitments or alter other investments.
7. Show who still needs to sign or finish verification. Offer cancellation before effectiveness and download of the amendment with its actual signatures and exception evidence references. Retain earlier agreements and signing timestamps unchanged.

### Additional implementation order

After the transfer work, implement the party-amendment model, scoped preparation and signing, evidence review, effective-change transaction and Documents screens. Reuse agreement-source selection and private document handling from date amendments, but keep multi-party signatures separate from the date amendment's single-investor signing rule.

### Additional technical details

- First verify the canonical party/relationship write paths, existing signatory permissions, evidence review permissions and billing-source readers before selecting integration points. Query live schema and access rules before a migration relies on them.
- Add a dedicated party-amendment record with pinned agreement versions, before/after parties, reason, effective date, state and exact text. Add signer/evidence records only where necessary for multiple independent signatures and inability review. Keep existing date amendments unchanged.
- Enforce exact-fund preparation, exact-amendment signer authority, immutable signed content, private evidence visibility, verification rechecks and one atomic effectiveness transition server-side and in database guards. A staff inability exception does not grant new review rights or signing authority.
- Use save/sign/verification events and authorized refreshes for reconciliation, not minute polling. A future effective date is never applied early.
- Tests: missing removed-party signature blocks effectiveness; unsupported inability exception blocks effectiveness; reviewed evidence substitutes only for that removed party's signature; added-party pending/failed checks block effectiveness even after signing; completed required signatures plus approved checks allow effectiveness; future dates wait; stale versions and duplicate transitions fail; originals, receipts, commitments, logins and other investments remain unchanged.
- Fictional desktop/phone workflows cover adding, removing, inability evidence review, pending verification, cancellation, signer isolation and downloading the retained amendment.

## Release boundaries

No production investor changes, automatic charges, money movement, access grants or publishing are included. Validate with focused tests and the isolated fictional test area; report real signed-in and production verification separately.

