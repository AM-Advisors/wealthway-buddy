import { describe, expect, it } from "vitest";
import { assetChoices, enteredFeeManagers, feeLabelName, fundMoneyNamesModel, moneyInvestorChoices, resolveMoneyName, uniqueNames } from "./fund-money-names";
import { buildLedger, ledgerCsv, type LedgerEntry } from "./fund-ledger-model";
import { filterLedgerLines } from "./fund-statements-model";
import { createQaBankActivity, handleQaBankActivityCall } from "./qa-sandbox/bank-activity-fixture";
import { createQaStatements, qaStatementDetail } from "./qa-sandbox/statements-fixture";

describe("one shared list of names per fund", () => {
  it("shows entities and trusts as the investing party while retaining their contact and exact investment id", () => {
    expect(moneyInvestorChoices([
      { id: "entity", name: "Casey Example", profileName: "Example Holdings LLC" },
      { id: "trust", name: "Casey Example", profileName: "Example Family Trust" },
      { id: "label", name: "Jordan Example", profileDisplayLabel: "Recorded Trust" },
      { id: "individual", name: "Taylor Example", profileName: " " },
    ])).toEqual([
      { id: "entity", name: "Example Holdings LLC", contactName: "Casey Example" },
      { id: "trust", name: "Example Family Trust", contactName: "Casey Example" },
      { id: "label", name: "Recorded Trust", contactName: "Jordan Example" },
      { id: "individual", name: "Taylor Example" },
    ]);
  });
  it("offers a vendor from any money screen once, in one spelling", () => {
    const names = fundMoneyNamesModel({
      documentManager: "Example GP LLC", recordedManagers: ["Example GP LLC", "Casey Example"], feeLines: [],
      vendorSources: ["Example Legal", "example  legal", null, "Fictional Bank", " Bill Vendor "],
    });
    expect(names.vendors).toEqual(["Bill Vendor", "Example Legal", "Fictional Bank"]);
    expect(resolveMoneyName("EXAMPLE LEGAL", names)).toBe("Example Legal");
    expect(resolveMoneyName("casey example", names)).toBe("Casey Example");
    expect(resolveMoneyName("New Vendor", names)).toBe("New Vendor");
    expect(resolveMoneyName("  ", names)).toBeNull();
  });

  it("carries a fund manager name entered on a Management fee line to every screen, and no other line's vendor", () => {
    const feeLines = [{ category: "Management fee", vendor: "Jordan Sample" }, { category: "Legal fees", vendor: "Example Legal" }, { category: "Management fee", vendor: "casey example" }];
    expect(enteredFeeManagers(feeLines)).toEqual(["Jordan Sample", "casey example"]);
    const names = fundMoneyNamesModel({ documentManager: "Example GP LLC", recordedManagers: ["Example GP LLC", "Casey Example"], feeLines, vendorSources: [] });
    expect(names.managers).toEqual(["Example GP LLC", "Casey Example", "Jordan Sample"]);
  });

  it("labels a fee with the name chosen on the line, else the recorded manager", () => {
    expect(feeLabelName("jordan sample", ["Example GP LLC", "Jordan Sample"], "Example GP LLC")).toBe("Jordan Sample");
    expect(feeLabelName("Some Vendor", ["Example GP LLC"], "Example GP LLC")).toBe("Example GP LLC");
    expect(feeLabelName(null, [], null)).toBeNull();
  });

  it("names an asset the same way everywhere, adding the issuer only for a shared name", () => {
    expect(assetChoices([{ id: "1", issuer_name: "Issuer A", asset_name: "Series A" }, { id: "2", issuer_name: "Issuer B", asset_name: "Series A" }, { id: "3", issuer_name: "Issuer C", asset_name: "Note" }]))
      .toEqual([{ id: "1", name: "Issuer A · Series A" }, { id: "2", name: "Issuer B · Series A" }, { id: "3", name: "Note" }]);
    expect(uniqueNames(["b", "A", "a"])).toEqual(["A", "b"]);
  });
});

describe("names carry into the general ledger", () => {
  const entry = (id: string, category: string, vendor: string | null): LedgerEntry => ({ id, entry_date: "2026-03-01", description: `Line ${id}`, category, direction: "out", amount_cents: 1000, bank_transaction_id: `tx-${id}`, voided: false, void_reason: null, vendor });
  const ledger = buildLedger([entry("1", "Management fee", "Jordan Sample"), entry("2", "Management fee", null), entry("3", "Legal fees", "Example Legal")], "2026-01-01", "2026-12-31", "Example GP LLC", ["Example GP LLC", "Jordan Sample"]);
  const cash = ledger.accounts.find((a) => a.key === "cash")!;

  it("shows the chosen fee name on that line and the recorded manager on lines with no choice", () => {
    expect(cash.lines.map((l) => l.attributedTo)).toEqual(["Fund manager: Jordan Sample", "Fund manager: Example GP LLC", null]);
  });

  it("shows and finds the vendor, without repeating a fee name as a vendor", () => {
    expect(cash.lines.map((l) => l.vendor)).toEqual([null, null, "Example Legal"]);
    expect(filterLedgerLines(cash.lines, "example legal", false).map((l) => l.id)).toEqual(["3"]);
    expect(filterLedgerLines(cash.lines, "jordan", false).map((l) => l.id)).toEqual(["1"]);
    expect(ledgerCsv(ledger.accounts)).toContain("Example Legal");
  });
});

describe("fictional screens share one list", () => {
  it("a vendor saved in Bank activity is offered in Statement review", () => {
    const bank = createQaBankActivity();
    handleQaBankActivityCall("setTransactionVendorFn", { bankTransactionIds: ["qa-bank-1"], vendor: "Shared Vendor Co" }, "staff", bank);
    const statements = createQaStatements();
    expect(qaStatementDetail(statements, statements[0]!.id, bank).vendors).toContain("Shared Vendor Co");
  });

  it("a vendor saved in Statement review is offered in Bank activity", () => {
    const bank = createQaBankActivity();
    bank.statementVendors.push("Statement Vendor Co");
    const books = handleQaBankActivityCall("fundBooksFn", {}, "staff", bank) as { vendors: string[] };
    expect(books.vendors).toContain("Statement Vendor Co");
  });
});
