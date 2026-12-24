# 1836: notify investors of the upcoming distribution and collect missing details

## Where 1836 stands today (checked just now)

- 68 current investments. 67 have money received and would be asked. KYLASOAN, LLC is left out because it is still the open membership transfer.
- 66 of the 67 have an email on file. Norm Rowe has none.
- Only 6 of the 67 have set up their account. The other 61 will set one up from their personal link.
- None of the 67 has a bank account for payment, a tax form (W-9 or W-8) or a completed identity check on file.
- No confirmation request has been sent yet, and no distribution has been drafted.
- Lyndsey Gibbons-Neff and Kyle Hoedebecke are both on the 1836 fund team with emails on file.

## What investors will receive

One email each, from Harmonious, using the existing "confirm your information" request:

- Subject and heading changed to say the fund is **preparing for an upcoming distribution** (today it says a distribution "is on its way", which is not accurate until one is drafted).
- A short list of what is still needed from that investor: set up your account, add the bank account you want paid, provide your tax form, complete your identity check.
- One button, **Confirm my information**. Investors without an account use their personal link to set one up first, then land on the page where they confirm their details and add anything missing.
- The existing line stays: bank and tax details are never requested by email.

## Steps

1. Update the email wording to "preparing for an upcoming distribution" in the subject, preview line, heading and first sentence. No amount or payment date is mentioned.
2. Add copies for Lyndsey and Kyle. They each get **one summary email** listing who was asked and what each investor is missing, instead of a copy of all 66 investor emails. This keeps investors' personal account links out of anyone else's inbox. Copies can only go to people already on that fund's team.
3. Walk through the investor path with fictional data on phone and desktop: open the email link, set up the account, confirm details, add a bank account, reach the tax form and the identity check. Fix anything that stops an investor part way.
4. Show you the final email exactly as an investor will see it, plus the list of 66 recipients and what each is missing.
5. On your go-ahead, send to the 66 investors and the summary to Lyndsey and Kyle, then report how many were sent and any that did not go out.
6. After sending, the fund's Capital calls & distributions section shows each investor as Asked or Confirmed with what is still missing, so you, Kyle and Lyndsey can follow up.

## What stays the same

- As you decided earlier, an investor who was asked and has not confirmed has their payment wait until they confirm, or Harmonious releases it with a reason.
- New bank details are still verified with the investor before any payment. Identity and tax checks are unchanged.
- No money moves, no distribution is created, and nothing is approved by this send.
- The seven prepared amendments and Dan Di Lella's updated-signature request stay held. They are not part of this send.
- Investors are emailed at most once a day.

## Left open

- **Norm Rowe** has no email, so he will not receive the notice until one is added.
- **KYLASOAN, LLC** is not included until the membership transfer is completed.
- A distribution cannot be calculated for 1836 yet because no investor has a recorded position in the fund. That is separate work and does not block this notice.

## Optional ideas

- An automatic reminder every 7 days to investors who have not confirmed.
- Sending the seven held amendments in the same week, so investors hear from the fund once.

## Technical details

- `src/lib/email-templates/investor-information-confirmation.tsx`: subject, preview, heading and opening copy.
- `src/lib/investor-info-confirmation.server.ts` and `.functions.ts`: optional `copyTo` list on `requestInfoConfirmations`, validated server-side against active `fund_team_members` emails for that exact fund; one summary email after the batch, with no personal links. New small summary template registered beside the existing one.
- `src/components/investor-info-confirmations.tsx`: team-member checkboxes for copies in the existing send confirmation.
- Tests in `src/lib/investor-info-confirmation.test.ts` for copy-recipient validation and summary content; fictional walkthrough extended in the QA sandbox fixture.
- No schema change. The send runs through the existing authorized action, never direct database writes.
