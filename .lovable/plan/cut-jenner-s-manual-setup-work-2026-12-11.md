# Cut Jenner's manual setup work

Jenner says the reader only fills Basic and Fund Details; bank details, document setup for signing, signatories, clients and bank statements are still by hand. Goal: one upload of a fund's papers fills all of these as drafts, and a person approves each once.

## What changes

1. **Bank details from wire letters and bank statements**
   - Add "Bank statement" as a document type. The reader pulls bank name, account holder, routing and account numbers (shown as last four only).
   - A single **Save wire details for verification** step pre-fills the existing bank form. It still needs the usual one verify-and-release approval.
   - Statements are filed under the fund's books for bookkeeping, listing statement period and ending balance for comparison only. No money is moved and nothing is posted automatically.

2. **Signatories from the agreements**
   - The signatory name, title and email (when printed) become suggestions, not just reference. Approving one adds the person as the fund's signatory, or links to an existing person with the same email. No access is granted until the normal invitation is accepted, and Harmonious staff emails are still blocked from manager roles.

3. **Client from the papers**
   - When the fund isn't linked to a client, the reader suggests the client (the managing company or GP) and its main contact. Approving creates the client using the existing creation path, or picks the matching existing client. No duplicate clients, and nothing is sent.

4. **Documents ready for signing in one step**
   - Filing an Operating Agreement, subscription agreement or side letter also prepares it for signing. It uses the signatory approved above and the signature spots the reader found, as a draft. The manager still approves it on Documents before investors see it.
   - First step: nobody recorded what broke during Jenner's demo to Apoorva, so I'll find it from recent errors and the signing setup records for the last few days. Then I'll fix each failure I find and list them for you. If I can't find one, I'll ask Jenner for a screenshot.

5. **One "Setup progress" summary** at the end of the reader: filled, waiting on approval, still missing, each with one next button.

## Not changing
Approvals stay single and explicit, signed history stays as it is, nothing is filed with outside agencies, no money moves, and personal SSNs, birthdays and ID numbers are never read.

## Technical details
- `fund-doc-extract-model.ts`: add `bank_statement` kind and statement fields, change `signatoryName`/`signatoryTitle` to suggestion targets, add `signatoryEmail`, `clientName`, `clientContactEmail` with new targets `signatory` and `client`.
- Server apply branches reuse the existing fund-person picker/team grant, client creation and `saveBankDetailsFn` paths, matching by exact email and refusing ambiguity.
- Filing step calls the existing template signing-prep engine. Find the failures first from caught errors, software issue reports and signing-prep records, and reproduce them in the QA sandbox.
- Tests for each new target, plus a check that `@harmonious.co` signatory emails are blocked.
