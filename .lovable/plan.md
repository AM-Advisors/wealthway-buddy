# Fill in the missing company points and screen every company

## What you asked for

Pull the three open points on a company's registry record (active or not, formation date, owners) from the registry or another source, apply them to the investor's company check, and make sure screening runs on every company.

## What I confirmed first

- The five 1836 lookups all saved with status "Unknown", no formation date and no owners. Only our short summary of each answer was kept, so it is not yet known whether the registry left status and date out or whether we read the wrong part of the answer.
- All five already have a formation date the investor gave us.
- The basic registry record never includes owners. You chose **Investor lists only**, so owner records are never bought.
- Screening on a company runs today only when the investor submits company details or a staff member presses the business check. In 1836, 2 of 19 companies and trusts have a screening on file; 17 do not.

## What will change

### 1. Active or not, and formation date

1. Keep the full registry answer privately with each lookup (staff-only, never shown to managers or investors), so nothing the registry sent is lost.
2. Read the status and date from every place the registry may put them, including the search result the company was picked from. If that fixes it, the five existing records are re-read from what is kept from then on; the five already saved would need one fresh lookup each (about $2 to $3 each) only if you approve it.
3. When the registry truly gives nothing:
   - **Formation date:** use the date the investor gave, shown as "From investor details", and mark it "Matches formation papers" once a reviewer confirms it against the uploaded formation document. The warning goes away once a date is on file.
   - **Active or not:** the reviewer confirms it once, choosing how (state registry website, certificate of good standing, formation papers) with the date checked. A certificate of good standing upload is offered to the investor only when the reviewer asks for it, not by default.
4. When the registry and the investor disagree on the date, show both side by side and ask a reviewer to pick, with the choice logged. Nothing is overwritten silently.

### 2. Owners

- Owners always come from the investor (the existing 25%+ owners step, each owner emailed their own identity check) or from the full company check by link.
- The line "The registry did not include owners" stops reading as a warning. It becomes a checklist line: "Owners: listed by investor" (done), "Waiting on investor", or "No one owns 25% or more".
- No button or automatic step buys owner records.

### 3. Screening on every company

- Every automatic company lookup also runs the company screening (about $0.20 each), using the registered name when it differs from the name we were told, and saves the result on the company check.
- Registered trusts and companies added by a manager, by import or by Harmonious get the same screening when their lookup runs, not only when the investor submits.
- A clear screening marks the Screening line done. Any possible match goes to a reviewer, as today. Screening never approves the company check by itself, and an approved screening is never re-run or reopened.
- Trusts on a personal SSN keep their current path: the person is screened, not a company.
- The fund's investor list shows which companies have no screening yet, with one "Run screening" action per company for staff and that fund's managers.

### 4. The 1836 companies already on file

Nothing runs until you say so. After publishing, I would bring you the list of the 17 without a screening (about $3.40 in total) and run them only on your go-ahead, the same way the five lookups were run.

## What stays the same

- Who may approve a company check, and that approval is a separate human step.
- Earlier unconnected checks stay Harmonious-only.
- No investor emails are sent by any of this except the existing owner identity-check emails.
- Not live until you publish.

## Technical details

- Migration: `entity_check_results` gains `raw_response jsonb` (service-role only, excluded from every card reader), `status_confirmation jsonb` (how, date, by whom), `formation_source text`, and `screening jsonb`; no changes to existing rows.
- `entity-check-model.ts`: widen `projectRegistry` to read alternate status/date fields and the picked search candidate; `registryFlags` takes investor-provided formation date, status confirmation and owners state so the three flags resolve; `companyChecklist` gets `formed`, `status` and reworded `owners` lines; new `formationCompare`.
- `entity-check.server.ts`: `retrieve` stores the raw answer and candidate status; after a resolved lookup call the existing `screenEntityName` (prior-verification.server.ts) once, guarded by `entity_aml_status` not already approved/review, writing `entity_verifications.entity_aml_status`/`screened_at` and the result row; new `confirmCompanyStatus` and `confirmFormationDate` (staff or exact-fund manager, never own company, logged through `logEvent`).
- `entity-check.functions.ts` + `entity-check-card.tsx`: confirm controls, source badges, reworded owners line; manager investor list gets the "no screening yet" marker using existing readers.
- QA fixture and tests: status-unknown record resolved by confirmation, date mismatch, screening run once and never re-run when approved, managers never receive raw answers; Playwright walkthrough on the fictional company at desktop and phone widths.
- Memory: record "Investor lists only" for owners and automatic company screening in `features/company-check-method.md`.
