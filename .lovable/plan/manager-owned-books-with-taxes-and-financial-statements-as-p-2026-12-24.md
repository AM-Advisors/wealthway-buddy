# Manager-owned books, with Taxes and Financial statements as paid services

## What you asked for

- Fund managers always see Money: Overview & books, Bank activity, Statements, Accounts & wires and General ledger.
- Managers can load statements and confirm the information and line items on their own.
- Taxes and Financial statements open only when paid for.

## Your decisions

- Paid for means either one: the service is active on the fund's agreement, or its invoice is recorded as paid.
- Funds with nothing recorded are locked by default, including what is already on file. Harmonious can open a fund with a logged reason.
- A manager's confirmation of an investor wire counts toward that investor's funding, with the same double-count safeguards.

## What I found today

- Managers already reach every Money view, and can upload a statement, set category, vendor, investor and asset on lines, and apply a statement.
- Harmonious only today: typing a statement by hand, adding a line by hand, adding a bank line by hand, removing a statement, and counting an investor wire toward funding.
- Taxes and Reports (which holds Financial statements) are open to every fund. Nothing checks for a purchase.
- 38 of 130 funds have an active service recorded, and none has a recorded financial statement package. Most funds will show locked until Harmonious opens them or a service is recorded.

## What will change

### 1. Books always open to managers

- The Money views never depend on a purchased service. A test will keep that true.
- Overview & books keeps Summary, Bookkeeping, General ledger and Fund bills open.
- Auditors stay view-only. Harmonious fees stays Harmonious only.

### 2. Managers load and confirm on their own

- Managers can type a statement by hand, add and remove hand-typed lines before it is applied, and add a bank line by hand.
- Managers can remove their own statement only while none of its lines are in Bank activity. Applied records are never deleted.
- Applying a statement still requires the opening and closing balances to agree and every line to have a category.
- Each save records who did it. Copy that says "Harmonious enters" is reworded to match.

### 3. Manager-confirmed investor wires count

- When the fund's own listed manager picks the investor on an incoming wire, it counts toward funding through the existing single receipt process.
- Same safeguards as Harmonious: one confirmation step, never counted twice, cannot be moved once counted, outgoing payments never count, a closed or removed investment is refused with the reason shown.
- Only a manager listed on that exact fund can count. Other client members and team members save a label only.
- The line shows "Counted toward funding" and who confirmed it. The Funding mismatches report keeps working unchanged.
- No money moves. This only records a deposit already in the bank.

### 4. Taxes and Financial statements need the service

- One shared check answers, per fund: is Taxes open, is Financial statements open, and why.
- Open when the fund's agreement includes the service, an invoice line for it is paid, or Harmonious has opened it.
- Locked view: a short plain explanation and one button, Request this service, using the existing request flow. No documents, counts or figures are shown, including on the Summary tiles.
- Financial statements covers the statement packages, NAV, financial review and automated statement reports. The General ledger stays open because it is part of the books.
- Taxes covers K-1 reports and tax documents.
- The lock applies on the fund screen and on the manager's Financials, Financial reviews, Tax and Tax delivery pages, checked on the server for every read and save.
- Harmonious staff always see these areas, with a label showing whether the fund has paid, so they can keep preparing work.
- Investor-facing sharing of statements is unchanged.

### 5. Harmonious switch

- On the fund, under Money, Overview & books, Harmonious fees: "Open for this fund" for Taxes and for Financial statements, each requiring a reason.
- Turning it on or off is logged with who, when and why. History is kept, never overwritten.
- Managers cannot change it.

## What will not change

- No automatic payments, filings, wires or invoices. No pricing changes.
- Signed records, applied statements and funding history stay as they are.
- No existing fund is opened automatically. Each stays locked until a service is recorded or Harmonious opens it.

## Technical details

- New pure model `src/lib/fund-paid-services.ts` plus a server reader: maps Taxes to `tax_*` service keys and `TAX_COORDINATION` / `TAX_DOCUMENT_DELIVERY` features, Financial statements to `financial_statements` and `ANNUAL_FINANCIAL_PACKAGE`; reads `service_engagements` (not cancelled or expired) with entitlements via the existing `entitledFeatures`, paid `invoices` with matching `invoice_lines.service_key` for the fund, and the new override. The exact key mapping is confirmed against the service catalog as the first build step.
- One additive migration: `fund_service_access_overrides` (fund, area, open flag, reason, actor, time) as append-only rows with the standard block-mutation trigger; RLS on, no client policies, server-only access.
- Server guard `assertFundServicePaid(uid, fundId, area)` added to K-1 report, tax document, statement package, NAV and financial review readers and writers; staff bypass read-only with paid status returned.
- `investorPickAction` takes `canCount` (staff or exact-fund `manager` level from `fund-access`) instead of `staff`; `tagTransaction` passes it; `applyBankActivity` authorization widened to the same exact-fund manager rule and nothing else.
- `assertStaffFund` in `fund-books.server.ts` becomes manage-level for hand entry; statement removal allows the uploader's fund manager only when no line is applied.
- UI: `canEnter` and the manual forms follow manage access; `account-tab.tsx` and `accounting-workspace.tsx` render the locked card from the shared check.
- Memory updates already saved; AGENTS.md gets one rule for the shared paid-service check and one for who may count a wire.
- Tests: paid-service model (each of the three ways, locked default, override history), server guard (manager blocked, staff allowed, another fund's manager refused), funding pick (exact manager counts, client member label only, double-count refused), hand entry by manager. Fictional QA walkthrough on desktop and phone.
- Release status stays "Sandbox validated; production verification pending". Nothing published.
