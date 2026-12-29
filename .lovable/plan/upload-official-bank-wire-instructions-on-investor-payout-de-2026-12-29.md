# Upload Official Bank Wire Instructions on Investor Payout Details

## What this adds

Whenever payout bank details are entered for a distribution — by the investor, a fund manager, or Harmonious — the person entering them can attach a copy of the official wire instructions letter from the bank (PDF or image). Reviewers can then open that file right inside the confirmation step before approving the bank details.

## User experience

1. **Investor portal ("Where your money is sent"):**
   - Add a file upload field labeled **Official bank wire instructions (PDF or image)** inside the payout bank details form.
   - Show the attached file name next to pending and confirmed bank details on file, with a link for the investor to open their own uploaded copy.
2. **Fund manager and Harmonious entry:**
   - Add the same file upload field to **Bank details for payment** on the distribution entry panel and on the investor record page, so a copy received from the investor can be saved alongside the typed routing and account numbers.
3. **Confirming bank details:**
   - In **Confirm these bank details**, show a **View bank instructions** button whenever a file is attached (or a clear note that no bank letter was attached), so the reviewer can compare the official bank document against the submitted details before confirming.
4. **Optional vs. required:**
   - The upload is **optional (recommended)** by default so investors without a bank letter on hand are not blocked from submitting; if you want it required before submitting wire details, say so and we will enforce it.

## What stays unchanged

- Confirming bank details remains a separate human step; uploading a file never auto-confirms bank details or moves money.
- Replaced bank details still observe the waiting period, and earlier versions and their uploaded files are kept for the audit trail (never overwritten or deleted).
- Full account and routing numbers remain masked on screen; uploaded files stay private and are only readable by the investor who owns them, that exact fund's managers, and authorized Harmonious staff.
- Fund-side wire instructions (where funds receive investor wires) and Close Request wire attachments already support file uploads and stay unchanged.

## Technical details

- **Database:** Additive migration adding `instruction_document_path text`, `instruction_document_name text`, and `instruction_document_uploaded_at timestamptz` to `public.investor_payment_instructions`.
- **Private storage:** Upload files server-side into the existing private `payment-documents` bucket under `payout-instructions/<owner_or_profile_id>/<uuid>/<safe_name>`, validating file type (PDF, PNG, JPEG, WEBP, HEIC) and size (up to 15 MB).
- **Server functions & authority:**
  - Extend `requestPaymentInstruction` / `requestPaymentInstructionFn` (`src/lib/distributions.server.ts`, `src/lib/distributions.functions.ts`) and `addDistributionDestination` / `addDistributionDestinationFn` (`src/lib/investor-record.server.ts`, `src/lib/investor-record.functions.ts`) to accept an optional `instructionDocument` (`fileName`, `contentType`, `base64`), store it in `payment-documents`, and record its metadata on the newly inserted `investor_payment_instructions` version.
  - Surface `documentName` and `hasDocument` in `maskedInstruction` (`src/lib/distributions.server.ts`) and `payoutDetailsStatus` (`src/lib/payout-details-confirm.server.ts`).
  - Add `payoutInstructionDocumentUrlFn` returning a short-lived signed URL after verifying either the owning investor (`investor_user_id === userId`) or exact-fund `distributionAuthority` (staff or that fund's manager).
- **UI:** Update `src/components/investor-distributions.tsx`, `src/components/distribution-investor-entry.tsx`, `src/components/investor-record-extras.tsx`, and `src/components/confirm-payout-details.tsx`.
- **Tests & QA:** Add unit tests covering attachment persistence, size/type validation, and exact-fund/owner access control on the download URL; update the fictional QA sandbox fixture (`capital-activity-fixture.ts`) and verify in Playwright.