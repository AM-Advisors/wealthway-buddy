# 1836 double check: where it stands, what disagrees, and the cleanup

## What I checked (read only, nothing was changed)

Every 1836 investment, its investor type, identity and screening status, signed papers, tax forms, money received, bank lines, the current distribution, and each investor's remaining steps.

## Where 1836 stands today

- 69 investments on the fund (2 more were removed or merged earlier). 67 show money received, totalling $7,186,000.
- 67 of 69 have a signed subscription paper on file. 2 do not (the two with no money).
- 21 investors show nothing left to do. 5 are blocked. 21 have no login yet. 2 have no email (Norm Rowe, Peter Goldich).
- The Recuro distribution (version 2, $1,973,580 across 68 investors) is approved by the fund manager. Final approval, withholding review and payment have not started.

## What is misaligned

1. **The step shown does not match the money.** All 67 funded investments are sitting on an earlier step: 15 on "choosing who is investing" or "verification", 22 on "Harmonious review", 1 on "awaiting funds" ($1,000,000, BlackGreyGold), 29 on "funded". None is recorded as accepted or closed, and no investor position or capital account exists for the fund.
2. **One distribution line has no money behind it.** Peter Goldich is in the distribution for $10,245 on a $37,500 basis, but his investment shows $0 received. This is the whole gap between the distribution basis ($7,223,500) and money received ($7,186,000).
3. **Five "received more than expected" blocks.** Craig Phillips, Douglas C Rose Revocable Trust, Clinton Cockerell, Chris Buchanan, The Jon Staenberg Trust. In four of them the commitment already equals the money received; only the first-entered amount is lower. Seven more investors have the same first-amount mismatch without a block.
4. **Bank proof is uneven.** 50 investments have a bank line that agrees with the amount received. 4 have a bank line with a different amount. 13 (about $1,575,000) show money received with no bank line attached.
5. **Completed identity checks are not counting.** 8 investors have an approved identity check under their login that is not reflected on their investor record (Colonial Lane Ventures, Jeffrey Fine, Joel Kirsh, Jon L. Stern Trust, Kylasoan, Matthew White, Tawnya Anderson, and Audrey Echt on the joint account). 9 approved checks are not linked to a person at all.
6. **Investor types are still inconsistent.** 8 companies are still "Other entity". 6 trusts have no answer on SSN versus EIN or registered versus not. Jason Tananbaum and Kyle Tananbaum are recorded as joint accounts although each invests alone. 3 couples have no second person added. Only 6 company lookups exist for 19 companies and trusts.
7. **Investor to-do lists are out of date for 33 investments** (some last refreshed December 17), so the screens can show steps that are already done or hide ones that are open.

## What is still not verified

- Tax form: 45 open (22 signed). Tax classification: 41 open.
- Identity: 28 open. Screening: 37 waiting (9 of them on Harmonious).
- Owners and signers: 24 open. Company verification: 18 open.
- Distribution: 67 of 68 investors have no bank details, none has confirmed their information, 16 have chosen a payment date, withholding review is open on all 68, and the basis is flagged as needing a refresh.

## Cleanup plan

Each step below is prepared as a list first. Nothing is changed on a live investor until you approve that step's list.

1. **1836 check screen for Harmonious.** One read-only screen on the fund that shows every finding above by investor, with a count per group and a download. It re-runs on demand so progress is visible as items clear.
2. **Refresh every investor's to-do list** for 1836 so all screens agree. No emails.
3. **Link completed identity checks** for the 8 investors, the same way Bradley Hammer's was linked, each one logged. Screening results are carried over, never invented.
4. **Peter Goldich.** Hold his distribution line until money is shown, or record his receipt if you have the wire. Your decision; nothing is paid either way.
5. **First-amount mismatches (12).** Record the commitment as the amount that counts, keep the first amount as history, and clear the 5 blocks where the commitment already equals money received. Craig Phillips ($20,000 expected, $30,000 received) stays for individual review.
6. **Bank proof.** A list of the 13 with no bank line and the 4 with a different amount, with the likely matching deposit beside each for a person to confirm. No automatic matching.
7. **Investor types.** Confirm the 8 "Other entity" records, correct the two Tananbaum records to individual, and list the trusts and couples that still need an answer from the investor. Run company lookups and screening on the remaining companies only on your go-ahead (about $3 each, as before).
8. **Step alignment.** Show one consistent status for 1836 investors whose papers were signed and money received before the platform ("Money received, finishing details"), instead of early step names. Admission still happens only through the fund's countersignature.
9. **Distribution readiness.** After steps 3 to 6, refresh the distribution basis as a new version for manager re-approval. No notices or payments are sent.

## Not included

No emails to investors, no payments, no approvals made on anyone's behalf, no publishing. Signed papers and history are kept as they are.

## Technical details

- New read-only server reader (staff-only, server-side authorization) that computes the findings from `investor_onboardings`, `investment_profiles`, `persons`, `account_identity_checks`, `onboarding_readiness_summaries`, `bank_statement_lines`, `prior_signed_documents`, `investor_tax_forms`, `distribution_lines`; pure model with unit tests; QA sandbox fixture with fictional investors.
- Step 2 uses `reconcileInvestmentReadiness` in small batches. Step 3 uses `fanOutPersonIdentity` with `person_onboarding_events` audit rows. Step 5 uses the existing staff amount update path (commitment beats first-entered amount). Step 7 uses `confirmInvestingType`. Step 9 uses the existing supersede flow.
- Step 8 is display only (stage label derived from signed paper plus funded amount); stored stages, `canCloseInvestment` and countersign rules are unchanged.
- Bank matching in step 6 goes through the one receipt process; amounts already counted are never counted twice.
