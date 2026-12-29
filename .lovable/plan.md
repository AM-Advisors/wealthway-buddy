# Make company checks accurate, and make couples and trusts simple

## What is wrong today

- Imports save any investor whose name is not one person as "Other entity", unless the name contains "trust". 61 investing records are "Other entity"; 43 of them have no tax ID choice.
- At least 5 couples are filed as "Other entity", so they are asked for company owners and a company check. Only 5 records are marked Joint.
- 32 records are marked Trust, and 25 of them have never answered "trustee's SSN or the trust's own EIN". Until that is answered they are treated like a company. About 10 more trusts are filed as "Other entity" or "Individual".
- Most company investors have no formation state on file, so the automatic lookup cannot run. In 1836, 5 of 22 could be looked up.
- The first real lookups returned thin records (no formation date, status "Unknown", owners not included) and one mismatch (Kylasoan: told Texas, registry says Wyoming).

## 1. One short "Who is investing?" step

The investor (or the manager adding them) answers one plain question first, and everything after follows from it:

```text
Who is investing?
  Just me                      -> Individual
  Me and my spouse or partner  -> Couple (section 2)
  A trust                      -> Trust (section 3)
  A company, partnership or fund -> Company (section 4)
  A retirement account         -> IRA / retirement plan
```

- "Other entity" stops being a starting choice. It remains only for existing records until they are sorted (section 5).
- Each answer shows only the questions that apply. A couple never sees company owners; a trust under an SSN never sees a company check.
- Changing the answer later is allowed before signing, is logged, and keeps what was already entered where it still applies.

## 2. Couples

The couple picks one of two ways when they start:

- **Both of us (joint).** Both are named, both get their own access, both complete an identity check and both sign. This is how Joint works today.
- **One of us acts for both.** Still a joint investment in both names. One person is the responsible party: they are verified, answer the questions and sign. The other is named, gets view access, and signs a one-time consent naming the responsible party. No identity check is required of the second person unless a reviewer asks for one.
- **Only one of us is investing.** Recorded as an Individual in that person's name. The other is not on the investment.

Rules that stay: one tax form in the name and tax number of the person listed first; money, bank details and identity checks keep their current protections; the consent is kept with the signed papers; the couple may switch to "both of us" at any time before signing.

## 3. Trusts

One question decides the path, asked in plain words with a short "how do I know?" hint:

```text
Does the trust have its own tax number (EIN)?
  No, it uses a trustee's Social Security number
      -> no company check
      -> one trustee is verified and signs (existing rule)
      -> trust name, date, and the pages showing the trustees
  Yes, it has its own EIN
      -> EIN on file, trust pages showing trustees and signing authority
      -> trustee verified and signs
      -> Is the trust registered with a state (for example a business or statutory trust)?
            Yes -> state and registration number, then the automatic lookup
            No  -> no registry lookup; a reviewer confirms from the trust pages and the EIN
```

- A trust is never sent to the registry lookup unless it says it is registered. This removes the "no record found" noise for ordinary family trusts.
- Until the tax number question is answered, the trust shows one clear item, "Tell us how the trust is taxed", instead of company items.
- A reviewer can correct the answer from the documents, with a logged reason.

## 4. Company checks, built out

**Collect what the registry needs, once.** Legal name exactly as registered, state or country of formation, and registration number when known. State is required for US companies and chosen from a list, not typed, so entries like "Texas / USA" cannot happen.

**Check before trusting.**
- Told beside registry for name, state, registration number, address and status, with each difference flagged for the reviewer.
- A match in a different state than the one given (as with Kylasoan) is never pulled in automatically. The reviewer sees both and picks.
- Several matches, or a match only on a partial name, always go to the reviewer.
- A record with status inactive, dissolved or unknown is flagged, not treated as passing.

**Fill the gaps the lookup leaves.** When the registry record has no owners, no status or no formation date, the card says exactly what is still missing and offers the two existing ways to fill it: owners of 25% or more added by the investor (each verifies themselves, existing rule), or the full company check link sent to a listed contact.

**One "Company check" checklist per investor**, the same for managers and Harmonious: registry record, tax number matches, owners listed and verified, person who controls or signs verified, screening clear, documents on file. Each line is Done, Waiting on investor, or Needs a reviewer, with the one next action.

**Keep it light for the investor.** The investor is asked only for what the registry did not supply, in their own words, never to re-enter what was found.

**Decisions unchanged.** Results are evidence. A reviewer (Harmonious, or the fund's own manager where already allowed) still approves or sends back.

## 5. Sort out the existing records

A review list for Harmonious and each fund's managers: "Investors whose type needs confirming".

- Lists every "Other entity" record, every trust with no tax number answer, and names that look like a couple or a trust filed as something else, with a suggested type.
- Each one is confirmed individually by a person. Nothing is changed in bulk or automatically.
- Confirming a type updates the remaining steps for that investor, logs the change, and keeps signed papers and history as they are.
- Imports stop defaulting to "Other entity": they suggest couple, trust, company or individual from the name and papers, and add the record to this list when unsure.

## 6. Checks before release

- Rule tests for: the couple options, trust paths, when a lookup may run, when a match is pulled in versus sent to a reviewer, and the checklist lines.
- A walkthrough with fictional investors for each type, on desktop and phone.
- Then, with your go-ahead, the 1836 list in section 5 as the first real use.

## What does not change

Money movement, bank detail protections, identity checks for people, the 25% owner rule, one verified signer covering a trust, who may approve, signed documents and history, the 15-minute sign-out, and no naming of outside providers on screen.

## Technical details

- New pure model `investing-party-model.ts`: starting choice to profile type, couple mode (`both` | `one_acts` | `individual`), trust path (`ssn` | `ein_unregistered` | `ein_registered`), and required items per path; consumed by `identity-model.ts` required roles, `entity-investor-requirements.ts`, `investment-readiness.ts` and `document-signing.ts` signer sets.
- Additive columns on `investment_profiles`: couple mode, trust registered flag, type confirmed at/by. Registration number and formation state stay where they are (`details`, `entity_verifications`). No destructive changes.
- New consent document for "one acts for both", produced through the existing signing engine and stored with the investment's papers; readiness requires it in that mode.
- `entity-check-model.ts`: lookup eligibility (`trust` only when registered), jurisdiction-mismatch guard in `pickCandidate`, registry status flags, and a `companyChecklist` projection; `entity-check.server.ts` and `entity-check-card.tsx` render it.
- State picker reuses the existing state list; `usStateCode` remains for older free-text values.
- Import paths (`wix-investor-import-model.ts`, `migration-requests.server.ts`, `drive-migration.server.ts`) call a shared `suggestInvestingType` and flag `needs_type_confirmation` instead of forcing `other_entity`.
- Type confirmation goes through the existing investor-record save path so changes land in `investor_record_changes` and reconcile readiness.
- QA fixtures and Playwright walkthroughs per type; rule added to `src/lib/AGENTS.md`; memory updated for couples and trusts.

## Optional ideas

- Run the lookup automatically for the 1836 companies as soon as a manager confirms their state.
- A one-page "Which type am I?" help article for investors.
