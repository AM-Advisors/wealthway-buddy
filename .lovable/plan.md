# One shared set of names across the money screens

## What I found

The three money screens each build their own lists today, so a name added in one place can be missing in another.

| List | Bank activity | Statement review | Overview & books |
|---|---|---|---|
| Vendors | Names used on bank lines, plus fund bills | Fund bills, plus names used on that one statement only | Fund bills are typed freely; the ledger and reports hold no vendor at all |
| Fund managers | Recorded manager, team, plus a typed name saved on that line | Same recorded names, but a name typed in Bank activity does not appear | Reports always show the one manager from Documents, even when another name was chosen on the line |
| Assets | Current and proposed assets, by name only | Current assets only, shown as "issuer · name" | Assets tab has its own list |
| Investors | Fund investor list | Same list, passed in | Same list |
| Categories | Shared list | Shared list | Shared list |

Investors and categories already match. Vendors, fund managers and assets do not. In the saved records today, one vendor name used on a statement is not offered in Bank activity for the same fund.

## What I will build

1. **One list of names per fund.** A single source gives every money screen the same vendors, fund managers, assets and investors for that fund. It gathers names from bank lines, every statement in the fund, fund bills, the Documents manager, the fund team and any fee names already entered.
2. **Same picker everywhere.** Bank activity, Statement review, the hand-entered bank line form, the hand-entered statement line form and Fund bills all use the same "Related to" choices, in the same order, with the same wording.
3. **Add once, see everywhere.** A vendor or fund manager name added on any of these screens appears on the others right away, without a reload.
4. **Fund manager names carry through.** A name chosen on a Management fee line shows in the General ledger and Reports for that line, instead of always showing the Documents manager. Lines with no choice keep showing the Documents manager, as now.
5. **Vendors visible in the books.** The General ledger and Reports show the vendor for each line that has one, and can be searched by it.
6. **Assets match.** Statement review offers the same current and proposed assets as Bank activity, with the same display name.
7. **Same spelling.** A name typed with different capitals or spacing reuses the existing name rather than creating a second one, on every screen.

## What stays the same

- A fund never sees another fund's names. Shared suggestions for large organizations stay as they are.
- One "Related to" choice per line: vendor, investor or asset.
- Fund manager names remain fee labels only. They give no access and move no money.
- Wires already counted toward funding keep their investor. Counting rules are untouched.
- Nothing already saved is renamed, merged or reassigned automatically.
- Auditor and shared views stay read-only.

## Other separations I found, for later rounds

These are the same kind of gap elsewhere in money and investors. I will not touch them in this round; tell me which to take next.

1. **Capital call balances.** Staff see amounts with fees, the saved status uses principal only, and the investor view pools payments oldest first, so the three can disagree.
2. **Investor next step.** Home and the investment page agree, but Action Center uses its own list and can ask someone to sign again.
3. **Capital call preview and save.** Each checks its inputs separately, so saved amounts can differ from the preview.
4. **Fund bills and bank lines.** A bill and the bank line that paid it are separate records with separately typed vendors.
5. **Filing state from investor location.** Close Request estimates and filing packets read the state differently.
6. **Form D due dates.** The calendar and the filing status can show different dates.
7. **Approvals inbox and Slack alerts.** Each decides separately what counts as an approval.
8. **Harmonious invoices and paid services.** AM Advisors and Harmonious payments on Bank activity are not connected to the fund's Harmonious fees area. This is your earlier request; it is still waiting on how you want those paid items shown.

## Technical details

- New `src/lib/fund-money-names.ts` (pure: dedupe, case-insensitive resolve via existing `resolveVendorName`, manager detection from Management fee lines) and `fund-money-names.server.ts` with `fundMoneyNames(fundId)` reading `fund_transaction_tags`, all `bank_statement_lines.matched_vendor` for the fund, `fund_expense_records.vendor`, `portfolio_assets`, `fund_proposed_assets` and `fundFeeManagers`. Called only after the existing exact-fund banking authorization.
- `books()` in `fund-tabs.server.ts` and `statementDetail()` in `fund-books.server.ts` return lists from that reader instead of their own queries; vendor save paths on both sides resolve against the same list.
- Entered fund manager names: derived from vendor names on lines whose category is Management fee (tag joined to live ledger entry, or statement `confirmed_category`), so no new table.
- `fund-ledger-model.ts`: `attributedTo` uses the line's chosen name when the bank tag holds one for a Management fee entry, else the document manager; add a `vendor` field from the tag for ledger and report rows and include it in search and export.
- `BankRelatedPicker` reused in `manual-books-entry.tsx`; Fund bills vendor field uses the shared vendor suggestions.
- Saves invalidate one shared query key so Bank activity, Statement review and Overview & books refresh together.
- QA sandbox fixtures share one names state; tests for the pure model, the ledger attribution and a fictional walkthrough adding a vendor in one screen and finding it in the other two.
- No schema change.

## Optional ideas

- A small "Vendors and names" manager per fund to rename or merge duplicates, with history kept. This would need a saved list table.
