# Membership transfer: new-holder details and the Harmonious template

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

## Still waiting

The amendment to add or remove a party on a subscription agreement is not in this plan yet. It will be added once the two open questions are answered.
