# One "Bank account" section

## What the fund's Money → Accounts & wires page will show

```text
Bank account                                  [Edit]
  Bank            Choice Financial Group
  Account name    AM SPV Fund Management LLC
  Account         ••••3219
  Routing         ••••1229
  Accepts         [x] Wire   [x] ACH
```

- One card. Saving it is the whole job: once saved by Harmonious or the fund's manager, the details are active and investors see them on capital calls and letters.
- Form fields: bank name, bank address, account name, account number, routing number, SWIFT (optional), reference/memo, and two checkboxes: **Accepts wire** and **Accepts ACH** (at least one required). An optional "Attach bank letter" link stays inside the same form.
- Removed from this page: the separate "Wire instructions" card, the "Bank review / Verify and release" card, the "How will this fund's bank account be handled?" chooser, "Banking not required", the "Needs Harmonious / Next: verify" status, and the "Connect bank / upload" choice.
- Approvals tab no longer lists bank details as something to approve. Capital calls only check that the fund has saved bank details.
- Editing later just saves a new version; the old version is kept as history, never shown to investors again.

## Flagger

Its saved details (Choice Financial Group, ending 3219) become active right away with Wire and ACH both marked accepted, so call 9 can be approved and opened.

## Technical details

- Save path (`saveBankDetails` / `save_wire_instructions`) gains `accepts_wire`, `accepts_ach` in the details; after saving it immediately records the version as verified (logged as self-approved via `selfApprove`) and releases it (`releaseBankingInstructions`), and marks `fund_banking_setups` active. No schema change beyond the two keys in the existing details JSON.
- Database data fix for Flagger: verify + release version 1 and set accepts_wire/accepts_ach true.
- UI: merge `WireFromBankForm` into a single `FundBankAccountCard`; stop mounting `FundBankingReview`, the banking-path chooser and the connect/upload toggle on the banking tab; remove the bank item from the Approvals Money section.
- Investor wire display and the capital call letter show ACH or wire wording based on the two flags.
- Existing history tables are left in place; nothing is deleted.
