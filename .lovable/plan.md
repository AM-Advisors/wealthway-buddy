# Wires, investor amounts and amendments

## What you will see

1. **Wires count from Bank activity and Statement review.** Every investor match on either screen shows one of three plain statuses: Counted toward funding, Waiting for the statement to be applied, or Needs review. Needs review explains why (for example, "This investor's money was already recorded during migration") and offers the two existing choices right there: link the wire to the earlier receipt, or count it as new money. Today that choice only exists on the investor's own page.
2. **Hand-entered bank lines count too.** A line typed in with an investor goes through the same counting step as an imported line, instead of only saving the label.
3. **Unapplied statement matches are visible.** Statement review shows how many matched investor deposits are waiting and their total, with one button to apply the statement. Nothing is applied automatically.
4. **Signed, committed and received on each investor.** The investor's record gets a short Amounts section: Signed for (from the signed subscription agreement), Committed (current commitment), Received (counted wires and earlier receipts), and Still to receive. Differences are flagged in words, such as "Committed is $50,000 more than signed".
5. **The same three amounts on the main Investors list**, as columns with fund totals at the top, sortable, and a filter for "Signed and committed differ" and "Not fully received". On a phone they appear under the investor's name.
6. **Amendments are emailed for signature.** Saving a date or party amendment emails each signer a link to the signing page, with Resend and a "Sent on" date. This works whether or not the investor has capital calls.
7. **New amount amendment.** When an investor's commitment differs from the amount they signed for, including after capital calls, you can prepare an amendment for the new amount. The investor signs it; the original signed agreement stays untouched.

## Build order

1. Bank activity and Statement review: status on each investor match, the review choice in place, hand-entered lines counting, and the waiting-to-apply summary.
2. Amounts section on the investor's record.
3. Amounts columns, totals, sorting and filters on the Investors list.
4. Email on saved date and party amendments, with resend.
5. Amount amendment: prepare, preview, sign, record.

## What stays the same

- One receipt process. Every wire still counts through the investment, and a wire is never counted twice.
- Only Harmonious or a manager listed on that exact fund may count a wire.
- No past records are corrected automatically. The 7 uncounted 1836 wires ($552,500) and the 16 waiting statement deposits ($1.6M) stay as they are until someone reviews each one on screen.
- Signed agreements are never rewritten. An amendment is a new signed document.
- An amount amendment changes paperwork only. It does not issue a capital call, move money or change the amount already called.
- No amendment email goes out until someone saves or resends an amendment. One email per signer, never a bulk send.

## Technical details

- Counting: reuse `tagTransaction`, `applyBankActivity`, `canCountFunding`, `receipt-gate.ts` and `receipt-sync.server.ts`. Route the manual bank-line save in `fund-books.server.ts` through the same path. Surface the refusal reason and the existing migrated-receipt choice (`migrated-receipt.server.ts`, `manual-receipt-match.ts`) in the Bank activity and Statement review rows.
- Status model: a pure function beside `bank-activity-funding.ts` returning counted / waiting-for-apply / needs-review plus reason, with tests for each of the three causes found on 1836.
- Amounts: a pure `investor-amounts` model (signed from the pinned signed agreement version, committed from the commitment that counts, received from canonical receipts), read once per fund inside `investorGrid` so the list does not run a per-investor loop. Extend `investor-list-sort.ts` with the three sort keys and missing values last.
- Amendment email: one new app email template (signature request, Harmonious as sender, no outside platform names), sent from the existing date and party amendment save functions with an idempotency key from amendment id plus signer, marked essential since it is a request to sign. Add sent-at fields via migration; resend is a separate authorized action.
- Amount amendment: `subscription-amount-amendment.ts` / `.server.ts` / `.functions.ts` following the date amendment pattern: pinned agreement fingerprint, exact-text signing, stale-version guard, investor signature required, staff or exact-fund manager prepares. Migration for the new table with row-level security matching the existing amendment tables. On completion the signed amount shown in Amounts comes from the amendment; commitment and call records are not edited by it.
- Tests: counting status, hand-entered line counting, no double count with an earlier receipt, amounts model, list sorting and filters, amendment email once per signer, amount amendment signing and stale-version refusal. Fictional desktop and phone walkthroughs only.

## Open point

The Action Center and capital-call payment notes in the project gotchas list are not touched by this plan.

Status after build: Sandbox validated; production verification pending. Nothing published and no real email sent.
