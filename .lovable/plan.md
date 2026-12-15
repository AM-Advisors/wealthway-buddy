# Multi-year franchise and annual fees

## Current state
The fund Regulatory tab's "Other state fees" area already supports multiple rows, but each record has no filing or service year and no fee category. The calendar and work queue therefore call every entry a franchise fee, including a registered agent charge. The existing state-filing calculator already treats franchise tax as covering the year before its due date.

## What changes
- Rename the section to "Annual state and service fees" and keep it on the fund's Regulatory tab.
- Add separate choices for Franchise tax, Registered agent, Annual report and Other. Other keeps a required custom description.
- Add a Year to every new entry. Franchise tax defaults to the year before its due date; registered agent and annual report entries default to their due year. The year remains editable before saving.
- Let an authorized user add several year rows in one window and save them together. A "Copy to next year" action carries forward the category, state, description and amount, but never the due date, filing or payment date, confirmation number or receipt link.
- Show Year and Type in the fee list, with each row's own amount, due date, completion details, receipt link and edit action. Sort by year and due date so several years remain easy to distinguish.
- Use the correct completion wording: filing date for state filings and payment date for registered agent or other service charges.
- Carry the year and category into the regulatory calendar, fund work list and Operations deadline labels instead of calling every charge a franchise fee.

## Existing records and authority
- Keep every existing fee row and its current values. Existing rows will show "Year not recorded" and the Other category until an authorized user edits them; no year or category will be guessed from the description.
- Reuse the existing fund fee records, exact-fund authorization, editing and soft-removal behavior. Do not create a second annual-fee register.
- Recording a fee remains informational only. Nothing files a report, pays a charge, posts to the books or moves money automatically.

## Technical details
- Add nullable `fee_year` and `paid_on` fields to `fund_franchise_fees`, plus a defaulted `fee_type` field constrained to the supported categories. Existing rows remain readable with a null year.
- Extend the authorized save path with validated multi-row input and an atomic database write, so one invalid year row cannot leave only part of a batch saved. Keep single-row editing and removal on the same records.
- Treat either the recorded filing date or payment date as completion in existing calendar and work readers, while preserving the original `filed_on` history.
- Share category labels, year defaults and copy-forward rules through a small pure model used by the editor, saver and downstream labels.

## Verification
- Test several franchise years, the prior-year default, editable years, registered agent and annual-report behavior, and custom Other charges.
- Test that copying a year never copies completion or receipt details, mixed valid and invalid batches save nothing, and existing rows without years still render and edit safely.
- Test calendar and work labels for each category, completion by filing or payment date, exact-fund permissions and removal behavior.
- Run the focused tests and preview build checks. Do not change live fee records or publish without a separate request.
