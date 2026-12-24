# Combined distribution notice and missing-information email

## What changes for people

When the fund manager approves a distribution, each investor who is still missing something receives one email that contains:

1. Their upcoming distribution notice: fund name, distribution type, gross amount, any withholding and fees, net amount, and the planned payment date or payout plan when one is set. It is clearly labeled "Upcoming distribution, payment pending". It never says money was sent.
2. A short list of exactly what they still need to complete, in plain language, for example:
   - Add or confirm the bank account to be paid
   - Confirm payout details for this distribution
   - Provide or renew a tax form (W-9 or W-8)
   - Complete the identity check
3. One button, "Complete my information", that opens their Payouts page with the same checklist at the top and a link to each item.

Investors with nothing missing do not receive this email. The existing paid-distribution notice, issued from posted records after payment, stays as it is.

## What the manager and Harmonious see

- On the distribution, each investor row shows "Information requested" with the date, what was asked for, and whether the email was sent, could not be sent, or the investor opted out of emails.
- A "Send again" button per investor, limited to once a day, for managers of that fund and Harmonious staff.
- A count at the top: "4 investors still need to provide information".
- As each item is completed, it drops off the list. No one has to mark it manually.

## Rules kept

- The email only asks. Completing items never skips bank-detail verification, the waiting period on changed bank details, tax review, identity review, final approval or payment controls.
- Compliance holds and screening concerns are never mentioned to the investor. Those stay with Harmonious.
- No bank numbers, tax IDs or other investors' details appear in the email. A bank account shows only its last digits, if at all.
- Nothing is paid, scheduled or filed by this email.
- The email is sent from Harmonious, never in an employee's name.
- Test investors and demo funds follow the existing test rules.
- Investors who have not created an account yet receive the email at their recorded address with their personal fund link, so they can set up their account and then complete the items.

## Technical details

Confirmed in the code today:
- `managerApproveDistribution` (src/lib/distributions.server.ts) records the approval and an event only. No email is sent.
- `publishDistributionNotice` issues notices from posted records only, so it is a post-payment record and stays untouched.
- `requestDistributionBankDetails` is staff-only, one investor at a time, bank details only, reuses the `signing-reminder` template and refuses investors without an account.
- Payment readiness already reads the destination status and verification, investor confirmation, tax documentation status and expiry, and identity and screening results (`executionFactsForLine`, `identityEvidenceForLine`).

Build steps:
1. Pure model `src/lib/distribution-info-request.ts`: turns a line's existing readiness facts into an investor-safe list of missing items (bank details, payout confirmation, tax form missing or expired, identity check), excluding holds and screening outcomes. Unit tests per item, including "nothing missing sends nothing" and "holds never appear".
2. New email template `distribution-information-request` in `src/lib/email-templates/` with the upcoming-notice summary and checklist, registered in `registry.ts`. Harmonious branding, white background, no outside platform names, no stand-alone dashes.
3. Server function `sendDistributionInfoRequests(batchId)` in `distributions.server.ts`, called after `managerApproveDistribution` succeeds. It sends one email per investor line with missing items through the existing `sendTemplateEmail`, with an idempotency key of line plus day. A failed or suppressed email never undoes the approval; the outcome is recorded.
4. Per-line resend server function, authorized through the existing `assertCan` for that exact fund (manager or staff), same once-a-day key.
5. Record each request as a distribution event (`distribution_information_requested`) with the items asked and the send outcome. No schema change is needed if the existing event detail holds this; otherwise one small table for request history with service-role-only access.
6. Investor Payouts page: checklist card at the top of the affected distribution, using the same model, linking to bank details, tax forms and the identity check.
7. Manager and Operations distribution views: status, count and "Send again" on each row.
8. Fictional QA walkthrough on desktop and phone, then the build check. Nothing published and no real emails sent during testing.

## Optional ideas

- Also send the upcoming notice by itself to investors who are missing nothing.
- An automatic follow-up reminder after a set number of days if items are still open.
